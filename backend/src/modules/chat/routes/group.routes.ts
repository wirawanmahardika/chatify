import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { ModalAlert } from '../../../shared/components/modal-alert';
import { sessionPlugin } from '../../auth/session';
import { contactService } from '../../contacts/service';
import { ChatServiceError } from '../errors';
import {
    createGroupBodySchema,
    groupMemberBodySchema,
    groupMemberParamsSchema,
    roomParamsSchema,
} from '../model';
import { roomService } from '../services/room.service';
import { GroupMembersModalContent } from '../views';

export const groupRoutes = new Elysia()
    .use(sessionPlugin)
    .post(
        '/group',
        async ({ body, redirect, user, set }) => {
            if (!user) return redirect('/auth/login');

            try {
                const rawMembers = body.memberIds;
                const memberIds = Array.isArray(rawMembers)
                    ? rawMembers
                    : rawMembers
                      ? [rawMembers]
                      : [];
                await roomService.createGroupRoom(user.id, body.name, memberIds);
                return redirect('/');
            } catch (error) {
                logger.error('Gagal membuat grup baru', { module: 'chat', userId: user.id, error });
                set.status = 500;
                return 'Terjadi kesalahan saat membuat grup';
            }
        },
        { body: createGroupBodySchema }
    )
    .get(
        '/group/:roomId/members',
        async ({ params: { roomId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const [details, contacts] = await Promise.all([
                    roomService.getGroupDetails(roomId, user.id),
                    contactService.getContacts(user.id),
                ]);
                const existingIds = new Set(details.members.map((m) => m.userId));
                const addableContacts = contacts.filter((c) => !existingIds.has(c.id));

                return GroupMembersModalContent({
                    roomId,
                    roomName: details.room.name || 'Grup',
                    members: details.members,
                    currentUserId: user.id,
                    currentUserRole: details.currentUserRole,
                    addableContacts,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal memuat anggota grup', { module: 'chat', roomId, error });
                set.status = 500;
                return ModalAlert({ status: 'error', msg: 'Terjadi kesalahan pada server' });
            }
        },
        { params: roomParamsSchema }
    )
    .post(
        '/group/:roomId/members',
        async ({ params: { roomId }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                await roomService.addGroupMember(roomId, user.id, body.userId);
                set.headers['HX-Refresh'] = 'true';
                return ModalAlert({ status: 'success', msg: 'Anggota berhasil ditambahkan' });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal menambah anggota grup', { module: 'chat', roomId, error });
                set.status = 500;
                return ModalAlert({ status: 'error', msg: 'Terjadi kesalahan pada server' });
            }
        },
        { params: roomParamsSchema, body: groupMemberBodySchema }
    )
    .delete(
        '/group/:roomId/members/:userId',
        async ({ params: { roomId, userId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                await roomService.removeGroupMember(roomId, user.id, userId);
                set.headers['HX-Refresh'] = 'true';
                return new Response(null, { status: 200 });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal mengeluarkan anggota grup', { module: 'chat', roomId, error });
                set.status = 500;
                return new Response('Terjadi kesalahan pada server', { status: 500 });
            }
        },
        { params: groupMemberParamsSchema }
    );
