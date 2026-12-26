import { Elysia } from 'elysia';
import { logger } from '../../infra/logger';
import { formatValidationError } from '../../shared/http';
import { normalizeFriendCode } from '../../shared/idGenerator';
import { sessionPlugin } from '../auth/session';
import {
    addFriendshipBodySchema,
    blockUserBodySchema,
    inviteCodeParamsSchema,
    searchUserQuerySchema,
    updateRequestStatusBodySchema,
    userIdParamsSchema,
} from './model';
import { ContactError, contactService } from './service';

export const contactsModule = new Elysia({ prefix: '/api/contacts' })
    .use(sessionPlugin)
    .get('/', async ({ user, set }) => {
        if (!user) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }
        try {
            const [friendships, blockedUsers] = await Promise.all([
                contactService.getFriendship(user.id),
                contactService.getBlockedUsers(user.id),
            ]);

            return {
                contacts: friendships.filter((f) => f.status === 'accepted'),
                incomingRequests: friendships.filter(
                    (f) => f.status === 'pending' && f.direction === 'incoming'
                ),
                outgoingRequests: friendships.filter(
                    (f) => f.status === 'pending' && f.direction === 'outgoing'
                ),
                blockedUsers,
            };
        } catch (error) {
            logger.error('Gagal memuat daftar kontak', { module: 'contacts', error });
            set.status = 500;
            return { error: 'Terjadi kesalahan pada server' };
        }
    })
    .get(
        '/search',
        async ({ query: { q }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            if (!q) {
                return {
                    results: [],
                    hint: 'Ketik minimal 3 karakter username, alamat email, atau Kode Pertemanan (contoh: K7M9-P4X2).',
                };
            }

            try {
                const results = await contactService.searchUsers(user.id, q);
                return { results };
            } catch (error) {
                if (error instanceof ContactError) {
                    return { results: [], hint: error.message };
                }
                logger.error('Gagal mencari pengguna', {
                    module: 'contacts',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Terjadi kesalahan saat mencari pengguna' };
            }
        },
        { query: searchUserQuerySchema }
    )
    .get(
        '/invite/:code',
        async ({ params: { code }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            const normalized = normalizeFriendCode(code);
            const isSelf = normalized !== null && normalized === user.friendCode;
            const target = isSelf ? null : await contactService.getInvitePreview(user.id, code);
            return { target, isSelf };
        },
        { params: inviteCodeParamsSchema }
    )
    .post(
        '/requests',
        async ({ body, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                await contactService.addFriendship(user.id, body.id);
                set.status = 201;
                return {
                    ok: true,
                    message:
                        'Berhasil mengirim permintaan pertemanan, mohon tunggu konfirmasi penerima',
                };
            } catch (error) {
                if (error instanceof ContactError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal mengirim permintaan pertemanan', {
                    module: 'contacts',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        {
            body: addFriendshipBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'ID pengguna tidak valid');
                }
            },
        }
    )
    .patch(
        '/requests/:id',
        async ({ params: { id }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                await contactService.updateStatusFriendship(user.id, id, body.status);
                return { ok: true };
            } catch (error) {
                if (error instanceof ContactError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal memperbarui status pertemanan', {
                    module: 'contacts',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        {
            params: userIdParamsSchema,
            body: updateRequestStatusBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Status pertemanan tidak valid');
                }
            },
        }
    )
    .delete(
        '/requests/:id',
        async ({ params: { id }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                await contactService.cancelFriendRequest(user.id, id);
                return { ok: true };
            } catch (error) {
                if (error instanceof ContactError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal membatalkan permintaan pertemanan', {
                    module: 'contacts',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        { params: userIdParamsSchema }
    )
    .post(
        '/block',
        async ({ body, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                await contactService.blockUser(user.id, body.id);
                return { ok: true };
            } catch (error) {
                if (error instanceof ContactError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal memblokir pengguna', {
                    module: 'contacts',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        {
            body: blockUserBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'ID pengguna tidak valid');
                }
            },
        }
    )
    .delete(
        '/block/:id',
        async ({ params: { id }, user, set }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                await contactService.unblockUser(user.id, id);
                return { ok: true };
            } catch (error) {
                if (error instanceof ContactError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal membuka blokir pengguna', {
                    module: 'contacts',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server' };
            }
        },
        { params: userIdParamsSchema }
    );

export default contactsModule;
