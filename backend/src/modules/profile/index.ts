import { basename } from 'node:path';
import { Elysia } from 'elysia';
import { logger } from '../../infra/logger';
import { profileSensitiveRateLimiter } from '../../infra/rateLimit';
import { socketBus } from '../../infra/socketBus';
import { storage } from '../../infra/storage';
import { formatValidationError, matchesFileMagicBytes } from '../../shared/http';
import { toAuthUser } from '../auth/model';
import { sessionPlugin } from '../auth/session';
import {
    avatarFilenameParamsSchema,
    changePasswordBodySchema,
    deleteAccountBodySchema,
    sessionIdParamsSchema,
    updateProfileBodySchema,
} from './model';
import { ProfileError, profileService } from './service';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_AVATAR_MIME: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
};

async function removeOldAvatarFile(avatarUrl?: string | null) {
    if (!avatarUrl?.startsWith('/avatars/')) return;
    const oldFilename = basename(avatarUrl);
    if (!oldFilename) return;
    await storage.remove(`avatars/${oldFilename}`);
}

const publicAvatarRoutes = new Elysia().get(
    '/avatars/:filename',
    async ({ params: { filename }, set }) => {
        const safeName = basename(filename);
        const response = await storage.getResponse(`avatars/${safeName}`, {
            cacheControl: 'public, max-age=86400',
        });
        if (!response) {
            set.status = 404;
            return { error: 'Avatar tidak ditemukan' };
        }
        return response;
    },
    { params: avatarFilenameParamsSchema }
);

const protectedProfileRoutes = new Elysia({ prefix: '/api/profile' })
    .use(sessionPlugin)
    .get('/sessions', async ({ set, user, sessionId }) => {
        if (!user || !sessionId) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }
        const sessions = await profileService.listSessions(user.id);
        return {
            sessions: sessions.map((s) => ({
                id: s.id,
                userAgent: s.userAgent ?? null,
                ipAddress: s.ipAddress ?? null,
                lastActiveAt: s.lastActiveAt,
                createdAt: s.createdAt,
                expiresAt: s.expiresAt,
                isCurrent: s.id === sessionId,
            })),
            currentSessionId: sessionId,
        };
    })
    .patch(
        '/',
        async ({ body, set, user }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }

            try {
                const updated = await profileService.updateProfile(user.id, body);
                return {
                    user: toAuthUser(updated),
                    message: 'Profil berhasil diperbarui',
                };
            } catch (error) {
                if (error instanceof ProfileError) {
                    set.status = 400;
                    return { error: error.message };
                }
                logger.error('Gagal memperbarui profil', {
                    module: 'profile',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Gagal memperbarui profil' };
            }
        },
        {
            body: updateProfileBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Data profil tidak valid');
                }
            },
        }
    )
    .patch(
        '/password',
        async ({ body, set, user, sessionId }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }

            const limit = profileSensitiveRateLimiter.check(`password:${user.id}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak percobaan ubah kata sandi. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }

            try {
                await profileService.changePassword(user.id, sessionId, body);
                socketBus.disconnectUser(user.id, {
                    exceptSessionId: sessionId,
                    reason: 'Kata sandi akun telah diubah dari perangkat lain',
                });
                return {
                    ok: true,
                    message: 'Kata sandi berhasil diubah. Sesi perangkat lain telah dikeluarkan.',
                };
            } catch (error) {
                if (error instanceof ProfileError) {
                    set.status = 400;
                    return { error: error.message };
                }
                logger.error('Gagal mengubah kata sandi', {
                    module: 'profile',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Gagal mengubah kata sandi' };
            }
        },
        {
            body: changePasswordBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Data kata sandi tidak valid');
                }
            },
        }
    )
    .delete(
        '/sessions/:sessionId',
        async ({ params, set, user, sessionId: currentSessionId }) => {
            if (!user || !currentSessionId) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }

            if (params.sessionId === currentSessionId) {
                set.status = 400;
                return { error: 'Gunakan tombol Keluar untuk mengakhiri sesi saat ini' };
            }

            await profileService.revokeSession(user.id, params.sessionId);
            socketBus.disconnectSession(params.sessionId, 'Sesi ini dicabut oleh pemilik akun');
            const sessions = await profileService.listSessions(user.id);
            return {
                ok: true,
                sessions: sessions.map((s) => ({
                    id: s.id,
                    userAgent: s.userAgent ?? null,
                    ipAddress: s.ipAddress ?? null,
                    lastActiveAt: s.lastActiveAt,
                    createdAt: s.createdAt,
                    expiresAt: s.expiresAt,
                    isCurrent: s.id === currentSessionId,
                })),
            };
        },
        { params: sessionIdParamsSchema }
    )
    .post('/sessions/revoke-others', async ({ set, user, sessionId: currentSessionId }) => {
        if (!user || !currentSessionId) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }

        const revokedCount = await profileService.revokeOtherSessions(user.id, currentSessionId);
        socketBus.disconnectUser(user.id, {
            exceptSessionId: currentSessionId,
            reason: 'Semua sesi perangkat lain dicabut oleh pemilik akun',
        });
        const sessions = await profileService.listSessions(user.id);
        return {
            ok: true,
            revokedCount,
            sessions: sessions.map((s) => ({
                id: s.id,
                userAgent: s.userAgent ?? null,
                ipAddress: s.ipAddress ?? null,
                lastActiveAt: s.lastActiveAt,
                createdAt: s.createdAt,
                expiresAt: s.expiresAt,
                isCurrent: s.id === currentSessionId,
            })),
        };
    })
    .post(
        '/delete-account',
        async ({ body, cookie: { session }, set, user }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }

            const limit = profileSensitiveRateLimiter.check(`delete:${user.id}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak percobaan. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }

            try {
                await profileService.softDeleteAccount(user.id, body.password);
                socketBus.disconnectUser(user.id, {
                    reason: 'Akun telah dinonaktifkan',
                });
                session.remove();
                return { ok: true, message: 'Akun berhasil dinonaktifkan' };
            } catch (error) {
                if (error instanceof ProfileError) {
                    set.status = 400;
                    return { error: error.message };
                }
                logger.error('Gagal menghapus akun', {
                    module: 'profile',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Gagal menonaktifkan akun' };
            }
        },
        {
            body: deleteAccountBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Kata sandi wajib diisi');
                }
            },
        }
    )
    .post('/avatar', async ({ request, set, user }) => {
        if (!user) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }

        try {
            const formData = await request.formData();
            const file = formData.get('avatar');
            if (!(file instanceof File)) {
                set.status = 400;
                return { error: 'Pilih file foto terlebih dahulu' };
            }

            if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
                set.status = 400;
                return { error: 'Ukuran foto profil maksimal 2 MB' };
            }

            const normalizedMime = file.type.split(';')[0]?.trim().toLowerCase() || '';
            const ext = ALLOWED_AVATAR_MIME[normalizedMime];
            if (!ext) {
                set.status = 400;
                return {
                    error: 'Format foto tidak didukung (gunakan JPG, PNG, GIF, atau WEBP)',
                };
            }

            const validMagic = await matchesFileMagicBytes(file, normalizedMime);
            if (!validMagic) {
                set.status = 400;
                return { error: 'Isi file gambar tidak valid atau tidak sesuai format' };
            }

            const storedFilename = `${user.id}-${crypto.randomUUID()}.${ext}`;
            await storage.upload(`avatars/${storedFilename}`, file);

            const previousAvatarUrl = user.avatarUrl;
            const avatarUrl = `/avatars/${storedFilename}`;
            const updated = await profileService.updateAvatar(user.id, avatarUrl);
            await removeOldAvatarFile(previousAvatarUrl);

            return {
                avatarUrl,
                user: toAuthUser(updated),
                message: 'Foto profil berhasil diperbarui',
            };
        } catch (error) {
            logger.error('Gagal mengunggah foto profil', {
                module: 'profile',
                userId: user.id,
                error,
            });
            set.status = 500;
            return { error: 'Gagal mengunggah foto profil' };
        }
    })
    .delete('/avatar', async ({ set, user }) => {
        if (!user) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }

        try {
            const previousAvatarUrl = user.avatarUrl;
            const updated = await profileService.updateAvatar(user.id, null);
            await removeOldAvatarFile(previousAvatarUrl);

            return {
                avatarUrl: null,
                user: toAuthUser(updated),
                message: 'Foto profil dihapus',
            };
        } catch (error) {
            logger.error('Gagal menghapus foto profil', {
                module: 'profile',
                userId: user.id,
                error,
            });
            set.status = 500;
            return { error: 'Gagal menghapus foto profil' };
        }
    })
    .post('/friend-code/regenerate', async ({ set, user }) => {
        if (!user) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }

        try {
            const friendCode = await profileService.regenerateFriendCode(user.id);
            return {
                friendCode,
                message: 'Kode pertemanan baru berhasil dibuat',
            };
        } catch (error) {
            logger.error('Gagal memperbarui kode pertemanan', {
                module: 'profile',
                userId: user.id,
                error,
            });
            set.status = 500;
            return { error: 'Gagal memperbarui kode pertemanan' };
        }
    });

export const profileModule = new Elysia().use(publicAvatarRoutes).use(protectedProfileRoutes);

export default profileModule;
