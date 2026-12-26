import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { AppError } from '../../../shared/errors';
import { requireAuthPlugin } from '../../auth/session';
import { directRoomBodySchema, roomParamsSchema } from '../model';
import { broadcastReadReceipts, getOnlineUserIds, subscribeUsersToRoom } from '../presence';
import { roomService } from '../services/room.service';

export const roomRoutes = new Elysia({ prefix: '/api/rooms' })
    .use(requireAuthPlugin)
    .get('/', async ({ user }) => {
        const rooms = await roomService.getUserRooms(user.id, getOnlineUserIds());
        return { rooms };
    })
    .post(
        '/direct',
        async ({ body, user, set }) => {
            const { roomId, created } = await roomService.getOrCreateDirectRoom(
                user.id,
                body.targetUserId
            );
            if (created) {
                subscribeUsersToRoom([user.id, body.targetUserId], roomId, 'room:created');
            }
            const room = await roomService.getRoomAndOpponent(roomId, user.id, getOnlineUserIds());
            if (created) set.status = 201;
            return { roomId, created, room };
        },
        { body: directRoomBodySchema }
    )
    .get(
        '/:roomId',
        async ({ params: { roomId }, user }) => {
            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                logger.warn('Akses ditolak ke ruang obrolan', {
                    module: 'chat',
                    userId: user.id,
                    roomId,
                });
                throw new AppError('Anda tidak memiliki akses ke ruang obrolan ini', 403);
            }

            const room = await roomService.getRoomAndOpponent(roomId, user.id, getOnlineUserIds());
            if (!room) {
                throw new AppError('Ruang obrolan tidak ditemukan', 404);
            }

            return { room };
        },
        { params: roomParamsSchema }
    )
    .post(
        '/:roomId/read',
        async ({ params: { roomId }, user }) => {
            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                throw new AppError('Akses ditolak', 403);
            }
            const previousStates = await roomService.getMemberReadStates(roomId);
            const readAt = await roomService.markRoomAsRead(roomId, user.id);
            await broadcastReadReceipts(roomId, user.id, previousStates, readAt);
            return { ok: true, readAt };
        },
        { params: roomParamsSchema }
    )
    .post(
        '/:roomId/mute',
        async ({ params: { roomId }, user }) => {
            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                throw new AppError('Akses ditolak', 403);
            }
            const currentlyMuted = await roomService.isRoomMuted(roomId, user.id);
            const nextMuted = !currentlyMuted;
            await roomService.setRoomMuted(roomId, user.id, nextMuted);
            return { ok: true, isMuted: nextMuted };
        },
        { params: roomParamsSchema }
    );
