import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { sessionPlugin } from '../../auth/session';
import { ChatServiceError } from '../errors';
import {
    editMessageBodySchema,
    messageParamsSchema,
    messagesQuerySchema,
    reactionBodySchema,
    roomParamsSchema,
} from '../model';
import { broadcastMessageUpdated } from '../presence';
import { messageService } from '../services/message.service';
import { computeReadUpTo, roomService } from '../services/room.service';
import { Chats, EditMessageForm, MessageItem } from '../views';

async function getViewerMessageContext(roomId: string, userId: string, messageCreatedAt: Date) {
    const [roomType, role, readStates] = await Promise.all([
        roomService.getRoomType(roomId),
        roomService.getMemberRole(roomId, userId),
        roomService.getMemberReadStates(roomId),
    ]);
    const canModerate = roomType === 'group' && (role === 'owner' || role === 'admin');
    const readUpTo = computeReadUpTo(readStates, userId);
    const isRead = readUpTo !== null && messageCreatedAt.getTime() <= readUpTo.getTime();
    return { canModerate, isRead };
}

export const messageRoutes = new Elysia()
    .use(sessionPlugin)
    .get(
        '/messages/:roomId',
        async ({ params: { roomId }, query: { beforeId }, set, user }) => {
            try {
                if (!user) {
                    set.headers['HX-Redirect'] = '/auth/login';
                    return '';
                }

                const isMember = await roomService.isUserInRoom(user.id, roomId);
                if (!isMember) {
                    logger.warn('Percobaan akses riwayat pesan tanpa otorisasi', {
                        module: 'chat',
                        userId: user.id,
                        roomId,
                    });
                    set.status = 403;
                    return 'Akses ditolak';
                }

                if (!beforeId) {
                    set.headers['HX-Retarget'] = '#message-loader-btn';
                    set.headers['HX-Reswap'] = 'innerHTML';
                    return 'Tidak ada lagi pesan';
                }

                const [msgs, roomType, role, readStates] = await Promise.all([
                    messageService.getChatMessages(roomId, { limit: 20, beforeId }),
                    roomService.getRoomType(roomId),
                    roomService.getMemberRole(roomId, user.id),
                    roomService.getMemberReadStates(roomId),
                ]);

                if (msgs.length <= 0) {
                    set.headers['HX-Retarget'] = '#message-loader-btn';
                    set.headers['HX-Reswap'] = 'innerHTML';
                    return 'Tidak ada lagi pesan';
                }

                const canModerate = roomType === 'group' && (role === 'owner' || role === 'admin');
                const readUpTo = computeReadUpTo(readStates, user.id);
                return Chats(user.id, msgs, { canModerate, readUpTo });
            } catch (error) {
                logger.error('Gagal memuat pesan sebelumnya', { module: 'chat', roomId, error });
                return new Response('Terjadi kesalahan pada server', { status: 500 });
            }
        },
        {
            params: roomParamsSchema,
            query: messagesQuerySchema,
        }
    )
    .get(
        '/message/:messageId',
        async ({ params: { messageId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const message = await messageService.getMessageForMember(messageId, user.id);
                const ctx = await getViewerMessageContext(
                    message.roomId,
                    user.id,
                    message.createdAt
                );
                return MessageItem({
                    message,
                    currentUserId: user.id,
                    canModerate: ctx.canModerate,
                    isRead: message.userId === user.id && ctx.isRead,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal memuat pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema }
    )
    .get(
        '/message/:messageId/edit',
        async ({ params: { messageId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const message = await messageService.getMessageForMember(messageId, user.id);
                if (message.userId !== user.id || message.deletedAt || message.type !== 'text') {
                    set.status = 403;
                    return 'Anda tidak memiliki izin mengedit pesan ini';
                }
                return EditMessageForm({ message });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal memuat form edit pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema }
    )
    .patch(
        '/message/:messageId',
        async ({ params: { messageId }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const updated = await messageService.editMessage(messageId, user.id, body.content);
                await broadcastMessageUpdated(updated, user.id);

                const ctx = await getViewerMessageContext(
                    updated.roomId,
                    user.id,
                    updated.createdAt
                );
                return MessageItem({
                    message: updated,
                    currentUserId: user.id,
                    canModerate: ctx.canModerate,
                    isRead: ctx.isRead,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal mengedit pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema, body: editMessageBodySchema }
    )
    .delete(
        '/message/:messageId',
        async ({ params: { messageId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const deleted = await messageService.deleteMessage(messageId, user.id);
                await broadcastMessageUpdated(deleted, user.id);

                const ctx = await getViewerMessageContext(
                    deleted.roomId,
                    user.id,
                    deleted.createdAt
                );
                return MessageItem({
                    message: deleted,
                    currentUserId: user.id,
                    canModerate: ctx.canModerate,
                    isRead: false,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal menghapus pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema }
    )
    .post(
        '/message/:messageId/react',
        async ({ params: { messageId }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const updated = await messageService.toggleReaction(
                    messageId,
                    user.id,
                    body.emoji
                );
                await broadcastMessageUpdated(updated, user.id);

                const ctx = await getViewerMessageContext(
                    updated.roomId,
                    user.id,
                    updated.createdAt
                );
                return MessageItem({
                    message: updated,
                    currentUserId: user.id,
                    canModerate: ctx.canModerate,
                    isRead: updated.userId === user.id && ctx.isRead,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal memberi reaksi pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema, body: reactionBodySchema }
    );
