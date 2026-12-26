import { and, count, eq, gt, inArray, isNull, max, ne, sql } from 'drizzle-orm';
import {
    db,
    messagesTable,
    roomKeysTable,
    roomMembersTable,
    roomsTable,
    usersTable,
} from '../../../infra/db';
import { logger } from '../../../infra/logger';
import { contactService } from '../../contacts/service';
import { ChatServiceError } from '../errors';
import type { RoomLastMessage, RoomWithDetails } from '../model';

export interface MemberReadState {
    userId: string;
    lastReadAt: Date;
}

/**
 * Batas waktu "sudah dibaca" untuk pesan milik `viewerId`: waktu baca paling awal
 * dari seluruh anggota lain (DM = lawan bicara, grup = semua anggota sudah membaca).
 */
export function computeReadUpTo(states: MemberReadState[], viewerId: string): Date | null {
    let earliest: Date | null = null;
    for (const state of states) {
        if (state.userId === viewerId) continue;
        if (!earliest || state.lastReadAt.getTime() < earliest.getTime()) {
            earliest = state.lastReadAt;
        }
    }
    return earliest;
}

export class RoomService {
    async isUserInRoom(userId: string, roomId: string): Promise<boolean> {
        const members = await db
            .select({ userId: roomMembersTable.userId })
            .from(roomMembersTable)
            .where(and(eq(roomMembersTable.roomId, roomId), eq(roomMembersTable.userId, userId)))
            .limit(1);
        return members.length > 0;
    }

    async getOrCreateDirectRoom(
        userAId: string,
        userBId: string
    ): Promise<{ roomId: string; created: boolean }> {
        if (userAId === userBId) {
            throw new ChatServiceError('Tidak dapat membuat obrolan dengan diri sendiri', 400);
        }

        const [target] = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(and(eq(usersTable.id, userBId), isNull(usersTable.deletedAt)))
            .limit(1);

        if (!target) {
            throw new ChatServiceError('Pengguna tujuan tidak ditemukan', 404);
        }

        if (await contactService.isBlockedBetween(userAId, userBId)) {
            throw new ChatServiceError('Tidak dapat memulai obrolan karena pengguna diblokir', 403);
        }

        const newRoomId = crypto.randomUUID();
        return db.transaction((tx) => {
            const userARooms = tx
                .select({ roomId: roomMembersTable.roomId })
                .from(roomMembersTable)
                .innerJoin(roomsTable, eq(roomMembersTable.roomId, roomsTable.id))
                .where(and(eq(roomMembersTable.userId, userAId), eq(roomsTable.type, 'direct')))
                .all();

            const roomIds = userARooms.map((r) => r.roomId);
            if (roomIds.length > 0) {
                const sharedRooms = tx
                    .select({ roomId: roomMembersTable.roomId })
                    .from(roomMembersTable)
                    .where(
                        and(
                            inArray(roomMembersTable.roomId, roomIds),
                            eq(roomMembersTable.userId, userBId)
                        )
                    )
                    .limit(1)
                    .all();

                if (sharedRooms.length > 0) {
                    return { roomId: sharedRooms[0].roomId, created: false };
                }
            }

            tx.insert(roomsTable)
                .values({
                    id: newRoomId,
                    type: 'direct',
                    createdBy: userAId,
                })
                .run();

            tx.insert(roomMembersTable)
                .values([
                    { roomId: newRoomId, userId: userAId, role: 'member' },
                    { roomId: newRoomId, userId: userBId, role: 'member' },
                ])
                .run();

            return { roomId: newRoomId, created: true };
        });
    }

    async createGroupRoom(
        creatorId: string,
        name: string,
        memberIds: string[] = []
    ): Promise<{ roomId: string; memberIds: string[] }> {
        const uniqueMemberIds = Array.from(
            new Set(memberIds.filter((id) => id && id !== creatorId))
        );

        const validMemberIds: string[] = [];
        if (uniqueMemberIds.length > 0) {
            const existingUsers = await db
                .select({ id: usersTable.id })
                .from(usersTable)
                .where(and(inArray(usersTable.id, uniqueMemberIds), isNull(usersTable.deletedAt)));
            const existingSet = new Set(existingUsers.map((u) => u.id));

            for (const memberId of uniqueMemberIds) {
                if (!existingSet.has(memberId)) continue;
                if (await contactService.isBlockedBetween(creatorId, memberId)) continue;
                validMemberIds.push(memberId);
            }
        }

        const newRoomId = crypto.randomUUID();
        db.transaction((tx) => {
            tx.insert(roomsTable)
                .values({
                    id: newRoomId,
                    name: name.trim(),
                    type: 'group',
                    createdBy: creatorId,
                })
                .run();

            tx.insert(roomMembersTable)
                .values([
                    { roomId: newRoomId, userId: creatorId, role: 'owner' },
                    ...validMemberIds.map((userId) => ({
                        roomId: newRoomId,
                        userId,
                        role: 'member' as const,
                    })),
                ])
                .run();
        });

        const allMemberIds = [creatorId, ...validMemberIds];
        logger.info('Grup baru dibuat', {
            module: 'chat',
            userId: creatorId,
            roomId: newRoomId,
            memberCount: allMemberIds.length,
        });

        return { roomId: newRoomId, memberIds: allMemberIds };
    }

    async getGroupDetails(roomId: string, userId: string) {
        const [room] = await db
            .select()
            .from(roomsTable)
            .where(and(eq(roomsTable.id, roomId), eq(roomsTable.type, 'group')))
            .limit(1);

        if (!room) {
            throw new ChatServiceError('Grup tidak ditemukan', 404);
        }

        const members = await db
            .select({
                userId: usersTable.id,
                username: usersTable.username,
                displayName: usersTable.displayName,
                avatarUrl: usersTable.avatarUrl,
                role: roomMembersTable.role,
            })
            .from(roomMembersTable)
            .innerJoin(usersTable, eq(roomMembersTable.userId, usersTable.id))
            .where(eq(roomMembersTable.roomId, roomId));

        const self = members.find((m) => m.userId === userId);
        if (!self) {
            throw new ChatServiceError('Anda bukan anggota grup ini', 403);
        }

        return {
            room,
            members,
            currentUserRole: self.role,
        };
    }

    async addGroupMember(roomId: string, actorId: string, targetUserId: string): Promise<void> {
        const details = await this.getGroupDetails(roomId, actorId);
        if (details.currentUserRole !== 'owner' && details.currentUserRole !== 'admin') {
            throw new ChatServiceError(
                'Hanya pemilik atau admin grup yang dapat menambah anggota',
                403
            );
        }

        if (await contactService.isBlockedBetween(actorId, targetUserId)) {
            throw new ChatServiceError('Tidak dapat menambahkan pengguna yang diblokir', 403);
        }

        const [target] = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(and(eq(usersTable.id, targetUserId), isNull(usersTable.deletedAt)))
            .limit(1);
        if (!target) {
            throw new ChatServiceError('Pengguna tidak ditemukan', 404);
        }

        if (details.members.some((m) => m.userId === targetUserId)) {
            throw new ChatServiceError('Pengguna sudah menjadi anggota grup', 409);
        }

        await db.insert(roomMembersTable).values({
            roomId,
            userId: targetUserId,
            role: 'member',
        });
    }

    async removeGroupMember(roomId: string, actorId: string, targetUserId: string): Promise<void> {
        const details = await this.getGroupDetails(roomId, actorId);
        const target = details.members.find((m) => m.userId === targetUserId);
        if (!target) {
            throw new ChatServiceError('Pengguna bukan anggota grup ini', 404);
        }

        const isSelfLeave = actorId === targetUserId;
        const canManage =
            details.currentUserRole === 'owner' || details.currentUserRole === 'admin';

        if (!isSelfLeave && !canManage) {
            throw new ChatServiceError('Anda tidak memiliki izin mengeluarkan anggota', 403);
        }
        if (!isSelfLeave && target.role === 'owner') {
            throw new ChatServiceError('Pemilik grup tidak dapat dikeluarkan', 403);
        }

        db.transaction((tx) => {
            tx.delete(roomMembersTable)
                .where(
                    and(
                        eq(roomMembersTable.roomId, roomId),
                        eq(roomMembersTable.userId, targetUserId)
                    )
                )
                .run();
            tx.delete(roomKeysTable)
                .where(
                    and(eq(roomKeysTable.roomId, roomId), eq(roomKeysTable.userId, targetUserId))
                )
                .run();
            tx.update(roomsTable)
                .set({
                    currentKeyVersion: sql`${roomsTable.currentKeyVersion} + 1`,
                })
                .where(eq(roomsTable.id, roomId))
                .run();
        });

        logger.info('Anggota grup keluar dan versi kunci E2EE ruang dirotasi', {
            module: 'chat',
            actorId,
            targetUserId,
            roomId,
        });
    }

    async getMemberRole(
        roomId: string,
        userId: string
    ): Promise<'owner' | 'admin' | 'member' | null> {
        const [member] = await db
            .select({ role: roomMembersTable.role })
            .from(roomMembersTable)
            .where(and(eq(roomMembersTable.roomId, roomId), eq(roomMembersTable.userId, userId)))
            .limit(1);
        return member?.role ?? null;
    }

    async getRoomType(roomId: string): Promise<'direct' | 'group' | null> {
        const [room] = await db
            .select({ type: roomsTable.type })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId))
            .limit(1);
        return room?.type ?? null;
    }

    async getMemberReadStates(roomId: string): Promise<MemberReadState[]> {
        return db
            .select({ userId: roomMembersTable.userId, lastReadAt: roomMembersTable.lastReadAt })
            .from(roomMembersTable)
            .where(eq(roomMembersTable.roomId, roomId));
    }

    async markRoomAsRead(roomId: string, userId: string): Promise<Date> {
        const now = new Date();
        await db
            .update(roomMembersTable)
            .set({ lastReadAt: now })
            .where(and(eq(roomMembersTable.roomId, roomId), eq(roomMembersTable.userId, userId)));
        return now;
    }

    async setRoomMuted(roomId: string, userId: string, muted: boolean): Promise<void> {
        const updated = await db
            .update(roomMembersTable)
            .set({ isMuted: muted })
            .where(and(eq(roomMembersTable.roomId, roomId), eq(roomMembersTable.userId, userId)))
            .returning({ roomId: roomMembersTable.roomId });
        if (updated.length === 0) {
            throw new ChatServiceError('Anda bukan anggota ruang obrolan ini', 403);
        }
    }

    async isRoomMuted(roomId: string, userId: string): Promise<boolean> {
        const [member] = await db
            .select({ isMuted: roomMembersTable.isMuted })
            .from(roomMembersTable)
            .where(and(eq(roomMembersTable.roomId, roomId), eq(roomMembersTable.userId, userId)))
            .limit(1);
        return member?.isMuted ?? false;
    }

    async getUserRooms(
        userId: string,
        onlineUserIds: Set<string> = new Set()
    ): Promise<RoomWithDetails[]> {
        const userRooms = await db
            .select({
                id: roomsTable.id,
                name: roomsTable.name,
                type: roomsTable.type,
                createdAt: roomsTable.createdAt,
                lastReadAt: roomMembersTable.lastReadAt,
                isMuted: roomMembersTable.isMuted,
            })
            .from(roomMembersTable)
            .innerJoin(roomsTable, eq(roomMembersTable.roomId, roomsTable.id))
            .where(eq(roomMembersTable.userId, userId));

        if (userRooms.length === 0) return [];

        const roomIds = userRooms.map((r) => r.id);

        const members = await db
            .select({
                roomId: roomMembersTable.roomId,
                userId: usersTable.id,
                username: usersTable.username,
                displayName: usersTable.displayName,
                avatarUrl: usersTable.avatarUrl,
                lastSeenAt: usersTable.lastSeenAt,
            })
            .from(roomMembersTable)
            .innerJoin(usersTable, eq(roomMembersTable.userId, usersTable.id))
            .where(inArray(roomMembersTable.roomId, roomIds));

        const memberCountMap = new Map<string, number>();
        const opponentMap = new Map<
            string,
            {
                id: string;
                username: string;
                displayName: string | null;
                avatarUrl: string | null;
                lastSeenAt: Date | null;
            }
        >();
        for (const member of members) {
            memberCountMap.set(member.roomId, (memberCountMap.get(member.roomId) ?? 0) + 1);
            if (member.userId !== userId && !opponentMap.has(member.roomId)) {
                opponentMap.set(member.roomId, {
                    id: member.userId,
                    username: member.username,
                    displayName: member.displayName ?? null,
                    avatarUrl: member.avatarUrl ?? null,
                    lastSeenAt: member.lastSeenAt ?? null,
                });
            }
        }

        const unreadRows = await db
            .select({ roomId: messagesTable.roomId, total: count() })
            .from(messagesTable)
            .innerJoin(
                roomMembersTable,
                and(
                    eq(roomMembersTable.roomId, messagesTable.roomId),
                    eq(roomMembersTable.userId, userId)
                )
            )
            .where(
                and(
                    ne(messagesTable.userId, userId),
                    gt(messagesTable.createdAt, roomMembersTable.lastReadAt),
                    isNull(messagesTable.deletedAt)
                )
            )
            .groupBy(messagesTable.roomId);
        const unreadCountMap = new Map(unreadRows.map((r) => [r.roomId, r.total]));

        const latestIdRows = await db
            .select({ id: max(messagesTable.id) })
            .from(messagesTable)
            .where(inArray(messagesTable.roomId, roomIds))
            .groupBy(messagesTable.roomId);
        const latestIds = latestIdRows
            .map((r) => r.id)
            .filter((id): id is number => typeof id === 'number');

        const latestMessages =
            latestIds.length > 0
                ? await db
                      .select({
                          id: messagesTable.id,
                          roomId: messagesTable.roomId,
                          userId: messagesTable.userId,
                          username: usersTable.username,
                          displayName: usersTable.displayName,
                          type: messagesTable.type,
                          content: messagesTable.content,
                          isEncrypted: messagesTable.isEncrypted,
                          deletedAt: messagesTable.deletedAt,
                          createdAt: messagesTable.createdAt,
                      })
                      .from(messagesTable)
                      .innerJoin(usersTable, eq(messagesTable.userId, usersTable.id))
                      .where(inArray(messagesTable.id, latestIds))
                : [];

        const latestMessageMap = new Map<string, RoomLastMessage>();
        for (const msg of latestMessages) {
            latestMessageMap.set(msg.roomId, {
                id: msg.id,
                senderId: msg.userId,
                senderName: msg.displayName || msg.username,
                type: msg.type,
                content: msg.deletedAt ? '' : msg.content,
                isEncrypted: msg.isEncrypted,
                isDeleted: msg.deletedAt !== null,
                createdAt: msg.createdAt,
            });
        }

        const result: RoomWithDetails[] = userRooms.map((room) => {
            const opponent = room.type === 'direct' ? opponentMap.get(room.id) : undefined;
            return {
                id: room.id,
                name: room.name,
                type: room.type,
                opponentId: opponent?.id ?? null,
                opponentName: opponent?.username ?? null,
                opponentDisplayName: opponent?.displayName ?? null,
                opponentAvatarUrl: opponent?.avatarUrl ?? null,
                opponentLastSeenAt: opponent?.lastSeenAt ?? null,
                isOpponentOnline: opponent ? onlineUserIds.has(opponent.id) : false,
                memberCount: memberCountMap.get(room.id) ?? 1,
                unreadCount: unreadCountMap.get(room.id) ?? 0,
                isMuted: room.isMuted,
                lastMessage: latestMessageMap.get(room.id) ?? null,
            };
        });

        result.sort((a, b) => {
            const timeA = a.lastMessage ? a.lastMessage.createdAt.getTime() : 0;
            const timeB = b.lastMessage ? b.lastMessage.createdAt.getTime() : 0;
            return timeB - timeA;
        });

        return result;
    }

    async getRoomAndOpponent(
        roomId: string,
        userId: string,
        onlineUserIds: Set<string> = new Set()
    ) {
        const [room] = await db
            .select({
                id: roomsTable.id,
                name: roomsTable.name,
                type: roomsTable.type,
                currentKeyVersion: roomsTable.currentKeyVersion,
            })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId))
            .limit(1);

        if (!room) return null;

        const members = await db
            .select({
                userId: usersTable.id,
                username: usersTable.username,
                displayName: usersTable.displayName,
                bio: usersTable.bio,
                customStatus: usersTable.customStatus,
                avatarUrl: usersTable.avatarUrl,
                lastSeenAt: usersTable.lastSeenAt,
                lastReadAt: roomMembersTable.lastReadAt,
                isMuted: roomMembersTable.isMuted,
                role: roomMembersTable.role,
            })
            .from(roomMembersTable)
            .innerJoin(usersTable, eq(roomMembersTable.userId, usersTable.id))
            .where(eq(roomMembersTable.roomId, roomId));

        const opponent =
            room.type === 'direct' ? members.find((m) => m.userId !== userId) : undefined;
        const self = members.find((m) => m.userId === userId);
        if (!self) return null;

        return {
            id: room.id,
            name: room.name || '',
            type: room.type,
            currentKeyVersion: room.currentKeyVersion,
            opponentId: opponent?.userId ?? null,
            opponentName: opponent?.username ?? null,
            opponentDisplayName: opponent?.displayName ?? null,
            opponentBio: opponent?.bio ?? null,
            opponentCustomStatus: opponent?.customStatus ?? null,
            opponentAvatarUrl: opponent?.avatarUrl ?? null,
            opponentLastSeenAt: opponent?.lastSeenAt ?? null,
            isOpponentOnline: opponent ? onlineUserIds.has(opponent.userId) : false,
            memberCount: members.length,
            isMuted: self.isMuted,
            currentUserRole: self.role,
            canModerate: room.type === 'group' && (self.role === 'owner' || self.role === 'admin'),
            readUpTo: computeReadUpTo(members, userId),
        };
    }
}

export const roomService = new RoomService();
