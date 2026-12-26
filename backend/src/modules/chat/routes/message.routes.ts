import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { AppError } from '../../../shared/errors';
import { requireAuthPlugin } from '../../auth/session';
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
    .use(requireAuthPlugin)
    .get(
        '/api/rooms/:roomId/messages',
        async ({ params: { roomId }, query: { beforeId, limit }, user }) => {
            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                logger.warn('Percobaan akses riwayat pesan tanpa otorisasi', {
                    module: 'chat',
                    userId: user.id,
                    roomId,
                });
                throw new AppError('Akses ditolak', 403);
            }

            return messageService.getChatMessagesPage(roomId, {
                limit,
                beforeId,
            });
        },
        {
            params: roomParamsSchema,
            query: messagesQuerySchema,
        }
    )
    .get(
        '/api/messages/:messageId',
        async ({ params: { messageId }, user }) => {
            const message = await messageService.getMessageForMember(messageId, user.id);
            return { message };
        },
        { params: messageParamsSchema }
    )
    .patch(
        '/api/messages/:messageId',
        async ({ params: { messageId }, body, user }) => {
            const updated = await messageService.editMessage(messageId, user.id, body.content);
            broadcastMessageUpdated(updated);
            return { message: updated };
        },
        {
            params: messageParamsSchema,
            body: editMessageBodySchema,
        }
    )
    .delete(
        '/api/messages/:messageId',
        async ({ params: { messageId }, user }) => {
            const deleted = await messageService.deleteMessage(messageId, user.id);
            broadcastMessageUpdated(deleted);
            return { message: deleted };
        },
        { params: messageParamsSchema }
    )
    .post(
        '/api/messages/:messageId/react',
        async ({ params: { messageId }, body, user }) => {
            const updated = await messageService.toggleReaction(messageId, user.id, body.emoji);
            broadcastMessageUpdated(updated);
            return { message: updated };
        },
        {
            params: messageParamsSchema,
            body: reactionBodySchema,
        }
    );
