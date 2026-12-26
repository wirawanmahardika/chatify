import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { formatValidationError } from '../../../shared/http';
import { sessionPlugin } from '../../auth/session';
import { contactService } from '../../contacts/service';
import { ChatServiceError } from '../errors';
import {
    createGroupBodySchema,
    groupMemberBodySchema,
    groupMemberParamsSchema,
    roomParamsSchema,
} from '../model';
import {
    broadcastRoomEvent,
    getOnlineUserIds,
    subscribeUsersToRoom,
    unsubscribeUserFromRoom,
} from '../presence';
import { roomService } from '../services/room.service';

export const groupRoutes = new Elysia({ prefix: '/api/rooms' })
    .use(sessionPlugin)
    .post(
        '/group',
        async ({ body, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }

            try {
                const { roomId, memberIds } = await roomService.createGroupRoom(
                    user.id,
                    body.name,
                    body.memberIds ?? []
                );
                subscribeUsersToRoom(memberIds, roomId, 'room:created');
                const room = await roomService.getRoomAndOpponent(
                    roomId,
                    user.id,
                    getOnlineUserIds()
                );
                set.status = 201;
                return { roomId, room };
            } catch (error) {
                logger.error('Gagal membuat grup baru', {
                    module: 'chat',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Terjadi kesalahan saat membuat grup' };
            }
        },
        {
            body: createGroupBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Data grup tidak valid');
                }
            },
        }
    )
    .get(
        '/:roomId/members',
        async ({ params: { roomId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                const [details, contacts] = await Promise.all([
                    roomService.getGroupDetails(roomId, user.id),
                    contactService.getContacts(user.id),
                ]);
                const existingIds = new Set(details.members.map((m) => m.userId));
                const addableContacts = contacts.filter((c) => !existingIds.has(c.id));

                return {
                    room: {
                        id: details.room.id,
                        name: details.room.name || 'Grup',
                        currentKeyVersion: details.room.currentKeyVersion,
                    },
                    members: details.members,
                    currentUserRole: details.currentUserRole,
                    addableContacts,
                };
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal memuat anggota grup', { module: 'chat', roomId, error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        { params: roomParamsSchema }
    )
    .post(
        '/:roomId/members',
        async ({ params: { roomId }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                await roomService.addGroupMember(roomId, user.id, body.userId);
                subscribeUsersToRoom([body.userId], roomId, 'room:created');
                broadcastRoomEvent(roomId, { type: 'room:updated', roomId });
                set.status = 201;
                return { ok: true, message: 'Anggota berhasil ditambahkan' };
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal menambah anggota grup', { module: 'chat', roomId, error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        {
            params: roomParamsSchema,
            body: groupMemberBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Data anggota tidak valid');
                }
            },
        }
    )
    .delete(
        '/:roomId/members/:userId',
        async ({ params: { roomId, userId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                await roomService.removeGroupMember(roomId, user.id, userId);
                unsubscribeUserFromRoom(userId, roomId);
                broadcastRoomEvent(roomId, { type: 'room:updated', roomId });
                return { ok: true };
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal mengeluarkan anggota grup', { module: 'chat', roomId, error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        { params: groupMemberParamsSchema }
    );
