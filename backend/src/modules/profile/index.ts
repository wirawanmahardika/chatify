import { basename } from 'node:path';
import { Elysia } from 'elysia';
import { profileSensitiveRateLimiter } from '../../infra/rateLimit';
import { socketBus } from '../../infra/socketBus';
import { storage } from '../../infra/storage';
import { AppError } from '../../shared/errors';
import { matchesFileMagicBytes } from '../../shared/http';
import { type Session, toAuthUser } from '../auth/model';
import { matchesPublicSessionId, requireAuthPlugin, toPublicSessionId } from '../auth/session';
import {
    avatarFilenameParamsSchema,
    changePasswordBodySchema,
    deleteAccountBodySchema,
    sessionIdParamsSchema,
    updateProfileBodySchema,
} from './model';
import { profileService } from './service';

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

function serializeSession(session: Session, currentSessionId: string) {
    return {
        id: toPublicSessionId(session.id),
        userAgent: session.userAgent ?? null,
        ipAddress: session.ipAddress ?? null,
        lastActiveAt: session.lastActiveAt,
        createdAt: session.createdAt,
        expiresAt: session.expiresAt,
        isCurrent: session.id === currentSessionId,
    };
}

const publicAvatarRoutes = new Elysia().get(
    '/avatars/:filename',
    async ({ params: { filename } }) => {
        const safeName = basename(filename);
        const response = await storage.getResponse(`avatars/${safeName}`, {
            cacheControl: 'public, max-age=86400',
        });
        if (!response) {
            throw new AppError('Avatar tidak ditemukan', 404);
        }
        return response;
    },
    { params: avatarFilenameParamsSchema }
);

const protectedProfileRoutes = new Elysia({ prefix: '/api/profile' })
    .use(requireAuthPlugin)
    .get('/sessions', async ({ user, sessionId }) => {
        const sessions = await profileService.listSessions(user.id);
        return {
            sessions: sessions.map((s) => serializeSession(s, sessionId)),
        };
    })
    .patch(
        '/',
        async ({ body, user }) => {
            const updated = await profileService.updateProfile(user.id, body);
            return {
                user: toAuthUser(updated),
                message: 'Profil berhasil diperbarui',
            };
        },
        { body: updateProfileBodySchema }
    )
    .patch(
        '/password',
        async ({ body, set, user, sessionId }) => {
            const limit = profileSensitiveRateLimiter.check(`password:${user.id}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak percobaan ubah kata sandi. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }

            await profileService.changePassword(user.id, sessionId, body);
            socketBus.disconnectUser(user.id, {
                exceptSessionId: sessionId,
                reason: 'Kata sandi akun telah diubah dari perangkat lain',
            });
            return {
                ok: true,
                message: 'Kata sandi berhasil diubah. Sesi perangkat lain telah dikeluarkan.',
            };
        },
        { body: changePasswordBodySchema }
    )
    .delete(
        '/sessions/:sessionId',
        async ({ params, user, sessionId: currentSessionId }) => {
            if (matchesPublicSessionId(currentSessionId, params.sessionId)) {
                throw new AppError('Gunakan tombol Keluar untuk mengakhiri sesi saat ini', 400);
            }

            const revokedSessionId = await profileService.revokeSessionByPublicId(
                user.id,
                params.sessionId
            );
            if (revokedSessionId) {
                socketBus.disconnectSession(revokedSessionId, 'Sesi ini dicabut oleh pemilik akun');
            }
            const sessions = await profileService.listSessions(user.id);
            return {
                ok: true,
                sessions: sessions.map((s) => serializeSession(s, currentSessionId)),
            };
        },
        { params: sessionIdParamsSchema }
    )
    .post('/sessions/revoke-others', async ({ user, sessionId: currentSessionId }) => {
        const revokedCount = await profileService.revokeOtherSessions(user.id, currentSessionId);
        socketBus.disconnectUser(user.id, {
            exceptSessionId: currentSessionId,
            reason: 'Semua sesi perangkat lain dicabut oleh pemilik akun',
        });
        const sessions = await profileService.listSessions(user.id);
        return {
            ok: true,
            revokedCount,
            sessions: sessions.map((s) => serializeSession(s, currentSessionId)),
        };
    })
    .post(
        '/delete-account',
        async ({ body, cookie: { session }, set, user }) => {
            const limit = profileSensitiveRateLimiter.check(`delete:${user.id}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak percobaan. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }

            await profileService.softDeleteAccount(user.id, body.password);
            socketBus.disconnectUser(user.id, {
                reason: 'Akun telah dinonaktifkan',
            });
            session.remove();
            return { ok: true, message: 'Akun berhasil dinonaktifkan' };
        },
        { body: deleteAccountBodySchema }
    )
    .post('/avatar', async ({ request, user }) => {
        const formData = await request.formData();
        const file = formData.get('avatar');
        if (!(file instanceof File)) {
            throw new AppError('Pilih file foto terlebih dahulu', 400);
        }

        if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
            throw new AppError('Ukuran foto profil maksimal 2 MB', 400);
        }

        const normalizedMime = file.type.split(';')[0]?.trim().toLowerCase() || '';
        const ext = ALLOWED_AVATAR_MIME[normalizedMime];
        if (!ext) {
            throw new AppError(
                'Format foto tidak didukung (gunakan JPG, PNG, GIF, atau WEBP)',
                400
            );
        }

        const validMagic = await matchesFileMagicBytes(file, normalizedMime);
        if (!validMagic) {
            throw new AppError('Isi file gambar tidak valid atau tidak sesuai format', 400);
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
    })
    .delete('/avatar', async ({ user }) => {
        const previousAvatarUrl = user.avatarUrl;
        const updated = await profileService.updateAvatar(user.id, null);
        await removeOldAvatarFile(previousAvatarUrl);

        return {
            avatarUrl: null,
            user: toAuthUser(updated),
            message: 'Foto profil dihapus',
        };
    })
    .post('/friend-code/regenerate', async ({ user }) => {
        const friendCode = await profileService.regenerateFriendCode(user.id);
        return {
            friendCode,
            message: 'Kode pertemanan baru berhasil dibuat',
        };
    });

export const profileModule = new Elysia().use(publicAvatarRoutes).use(protectedProfileRoutes);

export default profileModule;
