import { and, desc, eq, gt, inArray, isNull, lt, lte, ne, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import {
    db,
    messageReactionsTable,
    messagesTable,
    roomMembersTable,
    roomsTable,
    usersTable,
} from '../../../infra/db';
import { storage } from '../../../infra/storage';
import { contactService } from '../../contacts/service';
import { ChatServiceError } from '../errors';
import {
    type ChatMessage,
    isE2ECiphertext,
    MESSAGE_EDIT_WINDOW_MS,
    type Message,
    type MessageType,
    type MessageWithUser,
    type ReactionEmoji,
    type ReactionSummary,
} from '../model';
import { roomService } from './room.service';

const replyMessages = alias(messagesTable, 'reply_messages');
const replyUsers = alias(usersTable, 'reply_users');

export interface MessageSearchResult {
    id: number;
    username: string;
    content: string;
    createdAt: Date;
}

function escapeLikePattern(value: string): string {
    return value.replace(/[\\%_]/g, (char) => `\\${char}`);
}

export class MessageService {
    async canSendMessageInRoom(userId: string, roomId: string): Promise<boolean> {
        const isMember = await roomService.isUserInRoom(userId, roomId);
        if (!isMember) return false;

        const [room] = await db
            .select({ type: roomsTable.type })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId))
            .limit(1);

        if (!room) return false;
        if (room.type !== 'direct') return true;

        const [opponent] = await db
            .select({ userId: roomMembersTable.userId })
            .from(roomMembersTable)
            .where(and(eq(roomMembersTable.roomId, roomId), ne(roomMembersTable.userId, userId)))
            .limit(1);

        if (!opponent) return true;
        return !(await contactService.isBlockedBetween(userId, opponent.userId));
    }

    async canAccessUpload(userId: string, attachmentUrl: string): Promise<boolean> {
        const [msg] = await db
            .select({ roomId: messagesTable.roomId })
            .from(messagesTable)
            .where(
                and(eq(messagesTable.attachmentUrl, attachmentUrl), isNull(messagesTable.deletedAt))
            )
            .limit(1);

        if (!msg) return false;
        return roomService.isUserInRoom(userId, msg.roomId);
    }

    async getRoomHistory(
        roomId: string,
        limit: number = 50,
        cursorId?: number
    ): Promise<MessageWithUser[]> {
        const condition =
            cursorId !== undefined
                ? and(eq(messagesTable.roomId, roomId), lt(messagesTable.id, cursorId))
                : eq(messagesTable.roomId, roomId);

        return db
            .select({
                id: messagesTable.id,
                roomId: messagesTable.roomId,
                userId: messagesTable.userId,
                type: messagesTable.type,
                content: messagesTable.content,
                isEncrypted: messagesTable.isEncrypted,
                attachmentUrl: messagesTable.attachmentUrl,
                attachmentName: messagesTable.attachmentName,
                createdAt: messagesTable.createdAt,
                username: usersTable.username,
            })
            .from(messagesTable)
            .innerJoin(usersTable, eq(messagesTable.userId, usersTable.id))
            .where(condition)
            .orderBy(desc(messagesTable.id))
            .limit(limit);
    }

    /**
     * Mengambil pesan lengkap (balasan + reaksi) secara kronologis (lama → baru).
     * `beforeId` dipakai sebagai cursor pagination berbasis ID (monoton & presisi).
     */
    async getChatMessages(
        roomId: string,
        options: { limit?: number; beforeId?: number } = {}
    ): Promise<ChatMessage[]> {
        const limit = options.limit ?? 20;
        const condition =
            options.beforeId !== undefined
                ? and(eq(messagesTable.roomId, roomId), lt(messagesTable.id, options.beforeId))
                : eq(messagesTable.roomId, roomId);

        const rows = await this.selectChatMessages()
            .where(condition)
            .orderBy(desc(messagesTable.id))
            .limit(limit);

        return (await this.hydrate(rows)).reverse();
    }

    async getChatMessageById(messageId: number): Promise<ChatMessage | null> {
        const rows = await this.selectChatMessages()
            .where(eq(messagesTable.id, messageId))
            .limit(1);
        const [message] = await this.hydrate(rows);
        return message ?? null;
    }

    async createMessage(data: {
        roomId: string;
        userId: string;
        content: string;
        type?: MessageType;
        attachmentUrl?: string | null;
        attachmentName?: string | null;
        replyToId?: number | null;
    }): Promise<Message> {
        let replyToId: number | null = null;
        if (data.replyToId) {
            const [target] = await db
                .select({ id: messagesTable.id })
                .from(messagesTable)
                .where(
                    and(eq(messagesTable.id, data.replyToId), eq(messagesTable.roomId, data.roomId))
                )
                .limit(1);
            if (!target) {
                throw new ChatServiceError('Pesan yang dibalas tidak ditemukan', 404);
            }
            replyToId = target.id;
        }

        const [created] = await db
            .insert(messagesTable)
            .values({
                roomId: data.roomId,
                userId: data.userId,
                type: data.type ?? 'text',
                content: data.content,
                isEncrypted: isE2ECiphertext(data.content),
                attachmentUrl: data.attachmentUrl ?? null,
                attachmentName: data.attachmentName ?? null,
                replyToId,
            })
            .returning({
                id: messagesTable.id,
                roomId: messagesTable.roomId,
                userId: messagesTable.userId,
                type: messagesTable.type,
                content: messagesTable.content,
                isEncrypted: messagesTable.isEncrypted,
                attachmentUrl: messagesTable.attachmentUrl,
                attachmentName: messagesTable.attachmentName,
                createdAt: messagesTable.createdAt,
            });

        return created;
    }

    async editMessage(messageId: number, actorId: string, content: string): Promise<ChatMessage> {
        const message = await this.requireMessage(messageId);

        if (message.userId !== actorId) {
            throw new ChatServiceError('Anda hanya dapat mengedit pesan milik sendiri');
        }
        if (message.deletedAt) {
            throw new ChatServiceError('Pesan yang sudah dihapus tidak dapat diedit');
        }
        if (message.type !== 'text') {
            throw new ChatServiceError('Hanya pesan teks yang dapat diedit');
        }
        if (Date.now() - message.createdAt.getTime() > MESSAGE_EDIT_WINDOW_MS) {
            throw new ChatServiceError('Batas waktu mengedit pesan (15 menit) sudah lewat');
        }
        if (!(await this.canSendMessageInRoom(actorId, message.roomId))) {
            throw new ChatServiceError('Anda tidak memiliki izin di ruang obrolan ini');
        }

        if (content !== message.content) {
            await db
                .update(messagesTable)
                .set({
                    content,
                    isEncrypted: isE2ECiphertext(content),
                    editedAt: new Date(),
                })
                .where(eq(messagesTable.id, messageId));
        }

        return (await this.getChatMessageById(messageId))!;
    }

    /**
     * "Hapus untuk semua orang": pengirim, atau owner/admin grup (moderasi).
     * Isi & lampiran dibersihkan, baris pesan tetap ada agar urutan/balasan konsisten.
     */
    async deleteMessage(messageId: number, actorId: string): Promise<ChatMessage> {
        const message = await this.requireMessage(messageId);

        const role = await roomService.getMemberRole(message.roomId, actorId);
        if (!role) {
            throw new ChatServiceError('Anda bukan anggota ruang obrolan ini');
        }

        const isOwnMessage = message.userId === actorId;
        if (!isOwnMessage) {
            const roomType = await roomService.getRoomType(message.roomId);
            const isModerator = roomType === 'group' && (role === 'owner' || role === 'admin');
            if (!isModerator) {
                throw new ChatServiceError('Anda tidak memiliki izin menghapus pesan ini');
            }
        }

        if (!message.deletedAt) {
            db.transaction((tx) => {
                tx.update(messagesTable)
                    .set({
                        content: '',
                        attachmentUrl: null,
                        attachmentName: null,
                        deletedAt: new Date(),
                    })
                    .where(eq(messagesTable.id, messageId))
                    .run();
                tx.delete(messageReactionsTable)
                    .where(eq(messageReactionsTable.messageId, messageId))
                    .run();
            });

            if (message.attachmentUrl) {
                const key = message.attachmentUrl.replace(/^\//, '');
                await storage.remove(key);
            }
        }

        return (await this.getChatMessageById(messageId))!;
    }

    /**
     * Satu reaksi per pengguna per pesan: emoji sama → dibatalkan, emoji berbeda → diganti.
     */
    async toggleReaction(
        messageId: number,
        actorId: string,
        emoji: ReactionEmoji
    ): Promise<ChatMessage> {
        const message = await this.requireMessage(messageId);
        if (message.deletedAt) {
            throw new ChatServiceError('Tidak dapat memberi reaksi pada pesan yang dihapus');
        }
        if (!(await this.canSendMessageInRoom(actorId, message.roomId))) {
            throw new ChatServiceError('Anda tidak memiliki izin di ruang obrolan ini');
        }

        const [existing] = await db
            .select({ emoji: messageReactionsTable.emoji })
            .from(messageReactionsTable)
            .where(
                and(
                    eq(messageReactionsTable.messageId, messageId),
                    eq(messageReactionsTable.userId, actorId)
                )
            )
            .limit(1);

        if (existing?.emoji === emoji) {
            await db
                .delete(messageReactionsTable)
                .where(
                    and(
                        eq(messageReactionsTable.messageId, messageId),
                        eq(messageReactionsTable.userId, actorId)
                    )
                );
        } else {
            await db
                .insert(messageReactionsTable)
                .values({ messageId, userId: actorId, emoji })
                .onConflictDoUpdate({
                    target: [messageReactionsTable.messageId, messageReactionsTable.userId],
                    set: { emoji, createdAt: new Date() },
                });
        }

        return (await this.getChatMessageById(messageId))!;
    }

    /** Mengambil pesan + memastikan aktor adalah anggota room (anti-IDOR). */
    async getMessageForMember(messageId: number, userId: string): Promise<ChatMessage> {
        const message = await this.getChatMessageById(messageId);
        if (!message) {
            throw new ChatServiceError('Pesan tidak ditemukan', 404);
        }
        if (!(await roomService.isUserInRoom(userId, message.roomId))) {
            throw new ChatServiceError('Anda bukan anggota ruang obrolan ini');
        }
        return message;
    }

    async searchMessages(
        roomId: string,
        rawQuery: string,
        limit: number = 20
    ): Promise<MessageSearchResult[]> {
        const query = rawQuery.trim();
        if (query.length < 2) return [];

        const pattern = `%${escapeLikePattern(query)}%`;
        return db
            .select({
                id: messagesTable.id,
                username: usersTable.username,
                content: messagesTable.content,
                createdAt: messagesTable.createdAt,
            })
            .from(messagesTable)
            .innerJoin(usersTable, eq(messagesTable.userId, usersTable.id))
            .where(
                and(
                    eq(messagesTable.roomId, roomId),
                    eq(messagesTable.type, 'text'),
                    eq(messagesTable.isEncrypted, false),
                    isNull(messagesTable.deletedAt),
                    sql`${messagesTable.content} LIKE ${pattern} ESCAPE '\\'`
                )
            )
            .orderBy(desc(messagesTable.id))
            .limit(limit);
    }

    /** ID pesan milik `senderId` yang berubah status menjadi "dibaca" pada rentang (from, to]. */
    async getMessageIdsReadInRange(
        roomId: string,
        senderId: string,
        from: Date,
        to: Date,
        limit: number = 100
    ): Promise<number[]> {
        const rows = await db
            .select({ id: messagesTable.id })
            .from(messagesTable)
            .where(
                and(
                    eq(messagesTable.roomId, roomId),
                    eq(messagesTable.userId, senderId),
                    gt(messagesTable.createdAt, from),
                    lte(messagesTable.createdAt, to),
                    isNull(messagesTable.deletedAt)
                )
            )
            .orderBy(desc(messagesTable.id))
            .limit(limit);
        return rows.map((r) => r.id);
    }

    private async requireMessage(messageId: number) {
        const [message] = await db
            .select()
            .from(messagesTable)
            .where(eq(messagesTable.id, messageId))
            .limit(1);
        if (!message) {
            throw new ChatServiceError('Pesan tidak ditemukan', 404);
        }
        return message;
    }

    private selectChatMessages() {
        return db
            .select({
                id: messagesTable.id,
                roomId: messagesTable.roomId,
                userId: messagesTable.userId,
                username: usersTable.username,
                type: messagesTable.type,
                content: messagesTable.content,
                isEncrypted: messagesTable.isEncrypted,
                attachmentUrl: messagesTable.attachmentUrl,
                attachmentName: messagesTable.attachmentName,
                createdAt: messagesTable.createdAt,
                editedAt: messagesTable.editedAt,
                deletedAt: messagesTable.deletedAt,
                replyId: replyMessages.id,
                replyType: replyMessages.type,
                replyContent: replyMessages.content,
                replyDeletedAt: replyMessages.deletedAt,
                replyUsername: replyUsers.username,
            })
            .from(messagesTable)
            .innerJoin(usersTable, eq(messagesTable.userId, usersTable.id))
            .leftJoin(replyMessages, eq(messagesTable.replyToId, replyMessages.id))
            .leftJoin(replyUsers, eq(replyMessages.userId, replyUsers.id))
            .$dynamic();
    }

    private async hydrate(
        rows: Awaited<ReturnType<ReturnType<MessageService['selectChatMessages']>['execute']>>
    ): Promise<ChatMessage[]> {
        if (rows.length === 0) return [];

        const reactionRows = await db
            .select({
                messageId: messageReactionsTable.messageId,
                userId: messageReactionsTable.userId,
                emoji: messageReactionsTable.emoji,
            })
            .from(messageReactionsTable)
            .where(
                inArray(
                    messageReactionsTable.messageId,
                    rows.map((r) => r.id)
                )
            )
            .orderBy(messageReactionsTable.createdAt);

        const reactionMap = new Map<number, ReactionSummary[]>();
        for (const reaction of reactionRows) {
            const list = reactionMap.get(reaction.messageId) ?? [];
            const existing = list.find((r) => r.emoji === reaction.emoji);
            if (existing) {
                existing.userIds.push(reaction.userId);
            } else {
                list.push({ emoji: reaction.emoji, userIds: [reaction.userId] });
            }
            reactionMap.set(reaction.messageId, list);
        }

        return rows.map((row) => ({
            id: row.id,
            roomId: row.roomId,
            userId: row.userId,
            username: row.username,
            type: row.type,
            content: row.content,
            isEncrypted: row.isEncrypted,
            attachmentUrl: row.attachmentUrl,
            attachmentName: row.attachmentName,
            createdAt: row.createdAt,
            editedAt: row.editedAt,
            deletedAt: row.deletedAt,
            replyTo:
                row.replyId !== null && row.replyType !== null
                    ? {
                          id: row.replyId,
                          username: row.replyUsername ?? 'Pengguna',
                          type: row.replyType,
                          content: row.replyContent ?? '',
                          isDeleted: row.replyDeletedAt !== null,
                      }
                    : null,
            reactions: reactionMap.get(row.id) ?? [],
        }));
    }
}

export const messageService = new MessageService();
