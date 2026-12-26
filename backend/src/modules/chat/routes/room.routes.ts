import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { formatValidationError } from '../../../shared/http';
import { sessionPlugin } from '../../auth/session';
import { ChatServiceError } from '../errors';
import { directRoomBodySchema, roomParamsSchema } from '../model';
import { broadcastReadReceipts, getOnlineUserIds, subscribeUsersToRoom } from '../presence';
import { roomService } from '../services/room.service';

export const roomRoutes = new Elysia({ prefix: '/api/rooms' })
    .use(sessionPlugin)
    .get('/', async ({ user, set }) => {
        if (!user) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }
        try {
            const rooms = await roomService.getUserRooms(user.id, getOnlineUserIds());
            return { rooms };
        } catch (error) {
            logger.error('Gagal memuat daftar ruang obrolan', {
                module: 'chat',
                userId: user.id,
                error,
            });
            set.status = 500;
            return { error: 'Terjadi kesalahan pada server' };
        }
    })
    .post(
        '/direct',
        async ({ body, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }

            try {
                const { roomId, created } = await roomService.getOrCreateDirectRoom(
                    user.id,
                    body.targetUserId
                );
                if (created) {
                    subscribeUsersToRoom([user.id, body.targetUserId], roomId, 'room:created');
                }
                const room = await roomService.getRoomAndOpponent(
                    roomId,
                    user.id,
                    getOnlineUserIds()
                );
                if (created) set.status = 201;
                return { roomId, created, room };
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal membuka ruang obrolan langsung', {
                    module: 'chat',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        {
            body: directRoomBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Data obrolan langsung tidak valid');
                }
            },
        }
    )
    .get(
        '/:roomId',
        async ({ params: { roomId }, set, user }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }

            try {
                const isMember = await roomService.isUserInRoom(user.id, roomId);
                if (!isMember) {
                    logger.warn('Akses ditolak ke ruang obrolan', {
                        module: 'chat',
                        userId: user.id,
                        roomId,
                    });
                    set.status = 403;
                    return { error: 'Anda tidak memiliki akses ke ruang obrolan ini' };
                }

                const room = await roomService.getRoomAndOpponent(
                    roomId,
                    user.id,
                    getOnlineUserIds()
                );
                if (!room) {
                    set.status = 404;
                    return { error: 'Ruang obrolan tidak ditemukan' };
                }

                return { room };
            } catch (error) {
                logger.error('Gagal memuat detail ruang obrolan', {
                    module: 'chat',
                    roomId,
                    error,
                });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        { params: roomParamsSchema }
    )
    .post(
        '/:roomId/read',
        async ({ params: { roomId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                set.status = 403;
                return { error: 'Akses ditolak' };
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
        async ({ params: { roomId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                set.status = 403;
                return { error: 'Akses ditolak' };
            }
            const currentlyMuted = await roomService.isRoomMuted(roomId, user.id);
            const nextMuted = !currentlyMuted;
            await roomService.setRoomMuted(roomId, user.id, nextMuted);
            return { ok: true, isMuted: nextMuted };
        },
        { params: roomParamsSchema }
    );
