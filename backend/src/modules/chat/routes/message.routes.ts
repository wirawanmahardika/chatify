import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { formatValidationError } from '../../../shared/http';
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
import { roomService } from '../services/room.service';

export const messageRoutes = new Elysia()
    .use(sessionPlugin)
    .get(
        '/api/rooms/:roomId/messages',
        async ({ params: { roomId }, query: { beforeId, limit }, set, user }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }

            try {
                const isMember = await roomService.isUserInRoom(user.id, roomId);
                if (!isMember) {
                    logger.warn('Percobaan akses riwayat pesan tanpa otorisasi', {
                        module: 'chat',
                        userId: user.id,
                        roomId,
                    });
                    set.status = 403;
                    return { error: 'Akses ditolak' };
                }

                return await messageService.getChatMessagesPage(roomId, {
                    limit,
                    beforeId,
                });
            } catch (error) {
                logger.error('Gagal memuat riwayat pesan', { module: 'chat', roomId, error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        {
            params: roomParamsSchema,
            query: messagesQuerySchema,
        }
    )
    .get(
        '/api/messages/:messageId',
        async ({ params: { messageId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                const message = await messageService.getMessageForMember(messageId, user.id);
                return { message };
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal memuat pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        { params: messageParamsSchema }
    )
    .patch(
        '/api/messages/:messageId',
        async ({ params: { messageId }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                const updated = await messageService.editMessage(messageId, user.id, body.content);
                broadcastMessageUpdated(updated);
                return { message: updated };
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal mengedit pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        {
            params: messageParamsSchema,
            body: editMessageBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Isi pesan tidak valid');
                }
            },
        }
    )
    .delete(
        '/api/messages/:messageId',
        async ({ params: { messageId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                const deleted = await messageService.deleteMessage(messageId, user.id);
                broadcastMessageUpdated(deleted);
                return { message: deleted };
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal menghapus pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        { params: messageParamsSchema }
    )
    .post(
        '/api/messages/:messageId/react',
        async ({ params: { messageId }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                const updated = await messageService.toggleReaction(messageId, user.id, body.emoji);
                broadcastMessageUpdated(updated);
                return { message: updated };
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal memberi reaksi pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        {
            params: messageParamsSchema,
            body: reactionBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Emoji reaksi tidak didukung');
                }
            },
        }
    );
