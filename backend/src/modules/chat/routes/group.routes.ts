import { Elysia } from 'elysia';
import { requireAuthPlugin } from '../../auth/session';
import { contactService } from '../../contacts/service';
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
    .use(requireAuthPlugin)
    .post(
        '/group',
        async ({ body, user, set }) => {
            const { roomId, memberIds } = await roomService.createGroupRoom(
                user.id,
                body.name,
                body.memberIds ?? []
            );
            subscribeUsersToRoom(memberIds, roomId, 'room:created');
            const room = await roomService.getRoomAndOpponent(roomId, user.id, getOnlineUserIds());
            set.status = 201;
            return { roomId, room };
        },
        { body: createGroupBodySchema }
    )
    .get(
        '/:roomId/members',
        async ({ params: { roomId }, user }) => {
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
        },
        { params: roomParamsSchema }
    )
    .post(
        '/:roomId/members',
        async ({ params: { roomId }, body, user, set }) => {
            await roomService.addGroupMember(roomId, user.id, body.userId);
            subscribeUsersToRoom([body.userId], roomId, 'room:created');
            broadcastRoomEvent(roomId, { type: 'room:updated', roomId });
            set.status = 201;
            return { ok: true, message: 'Anggota berhasil ditambahkan' };
        },
        {
            params: roomParamsSchema,
            body: groupMemberBodySchema,
        }
    )
    .delete(
        '/:roomId/members/:userId',
        async ({ params: { roomId, userId }, user }) => {
            await roomService.removeGroupMember(roomId, user.id, userId);
            unsubscribeUserFromRoom(userId, roomId);
            broadcastRoomEvent(roomId, { type: 'room:updated', roomId });
            return { ok: true };
        },
        { params: groupMemberParamsSchema }
    );
