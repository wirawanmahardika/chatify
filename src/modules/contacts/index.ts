import { Elysia } from 'elysia';
import { logger } from '../../infra/logger';
import { ModalAlert } from '../../shared/components/modal-alert';
import { normalizeFriendCode } from '../../shared/idGenerator';
import { sessionPlugin } from '../auth/session';
import {
    addFriendshipBodySchema,
    blockUserBodySchema,
    inviteCodeParamsSchema,
    searchUserQuerySchema,
    updateStatusFriendshipSchema,
    userIdParamsSchema,
} from './model';
import { ContactError, contactService } from './service';
import { ContactList, ContactsPage, InvitePage, SearchUserResults } from './views';

export const contactsModule = new Elysia()
    .use(sessionPlugin)
    .get('/contact', async ({ user, redirect }) => {
        try {
            if (!user) return redirect('/auth/login');
            const [friendships, blockedUsers] = await Promise.all([
                contactService.getFriendship(user.id),
                contactService.getBlockedUsers(user.id),
            ]);

            return ContactsPage({
                user,
                contacts: friendships.filter((f) => f.status === 'accepted'),
                incomingRequests: friendships.filter(
                    (f) => f.status === 'pending' && f.direction === 'incoming'
                ),
                outgoingRequests: friendships.filter(
                    (f) => f.status === 'pending' && f.direction === 'outgoing'
                ),
                blockedUsers,
            });
        } catch (error) {
            logger.error('Gagal memuat halaman kontak', { module: 'contacts', error });
            return new Response('Terjadi kesalahan pada server', { status: 500 });
        }
    })
    .get(
        '/contact/search',
        async ({ query: { q }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            if (!q) {
                return SearchUserResults({
                    results: [],
                    hint: 'Ketik minimal 3 karakter username atau Kode Pertemanan (contoh: K7M9-P4X2).',
                });
            }

            try {
                const results = await contactService.searchUsers(user.id, q);
                return SearchUserResults({ results });
            } catch (error) {
                if (error instanceof ContactError) {
                    return SearchUserResults({ results: [], hint: error.message });
                }
                logger.error('Gagal mencari pengguna', {
                    module: 'contacts',
                    userId: user.id,
                    error,
                });
                return SearchUserResults({
                    results: [],
                    hint: 'Terjadi kesalahan saat mencari pengguna',
                });
            }
        },
        { query: searchUserQuerySchema }
    )
    .get(
        '/contact/invite/:code',
        async ({ params: { code }, user, redirect }) => {
            if (!user) return redirect('/auth/login');
            const normalized = normalizeFriendCode(code);
            const isSelf = normalized !== null && normalized === user.friendCode;
            const preview = isSelf ? null : await contactService.getInvitePreview(user.id, code);
            return InvitePage({ user, target: preview, isSelf });
        },
        { params: inviteCodeParamsSchema }
    )
    .get('/contacts', async ({ user }) => {
        if (!user) return new Response('Tidak memiliki akses', { status: 403 });
        const friendships = await contactService.getFriendship(user.id);
        return ContactList({ contacts: friendships.filter((c) => c.status === 'accepted') });
    })
    .post(
        '/contact',
        async ({ body, user, redirect }) => {
            try {
                if (!user) return redirect('/auth/login');
                await contactService.addFriendship(user.id, body.id);
                return ModalAlert({
                    status: 'success',
                    msg: 'Berhasil mengirim permintaan pertemanan, mohon tunggu konfirmasi penerima',
                });
            } catch (error) {
                if (error instanceof ContactError) {
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal mengirim permintaan pertemanan', {
                    module: 'contacts',
                    userId: user?.id,
                    error,
                });
                return ModalAlert({ status: 'error', msg: 'Terjadi kesalahan pada server' });
            }
        },
        {
            body: addFriendshipBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return ModalAlert({
                        status: 'error',
                        msg: error.message || 'ID pengguna tidak valid',
                    });
                }
            },
        }
    )
    .patch(
        '/contact',
        async ({ body, user, set, redirect }) => {
            try {
                if (!user) return redirect('/auth/login');
                await contactService.updateStatusFriendship(user.id, body.id, body.status);
                set.headers['HX-Refresh'] = 'true';
                return new Response(null, { status: 200 });
            } catch (error) {
                if (error instanceof ContactError) {
                    set.status = 404;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal memperbarui status pertemanan', {
                    module: 'contacts',
                    userId: user?.id,
                    error,
                });
                return new Response('Terjadi kesalahan pada server', { status: 500 });
            }
        },
        { body: updateStatusFriendshipSchema }
    )
    .delete(
        '/contact/:id',
        async ({ params: { id }, user, set, redirect }) => {
            try {
                if (!user) return redirect('/auth/login');
                await contactService.cancelFriendRequest(user.id, id);
                set.headers['HX-Refresh'] = 'true';
                return new Response(null, { status: 200 });
            } catch (error) {
                if (error instanceof ContactError) {
                    set.status = 404;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal membatalkan permintaan pertemanan', {
                    module: 'contacts',
                    userId: user?.id,
                    error,
                });
                return new Response('Terjadi kesalahan pada server', { status: 500 });
            }
        },
        { params: userIdParamsSchema }
    )
    .post(
        '/contact/block',
        async ({ body, user, set, redirect }) => {
            try {
                if (!user) return redirect('/auth/login');
                await contactService.blockUser(user.id, body.id);
                set.headers['HX-Refresh'] = 'true';
                return new Response(null, { status: 200 });
            } catch (error) {
                if (error instanceof ContactError) {
                    set.status = 400;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal memblokir pengguna', {
                    module: 'contacts',
                    userId: user?.id,
                    error,
                });
                return new Response('Terjadi kesalahan pada server', { status: 500 });
            }
        },
        { body: blockUserBodySchema }
    )
    .delete(
        '/contact/block/:id',
        async ({ params: { id }, user, set, redirect }) => {
            try {
                if (!user) return redirect('/auth/login');
                await contactService.unblockUser(user.id, id);
                set.headers['HX-Refresh'] = 'true';
                return new Response(null, { status: 200 });
            } catch (error) {
                if (error instanceof ContactError) {
                    set.status = 403;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal membuka blokir pengguna', {
                    module: 'contacts',
                    userId: user?.id,
                    error,
                });
                return new Response('Terjadi kesalahan pada server', { status: 500 });
            }
        },
        { params: userIdParamsSchema }
    );

export default contactsModule;
