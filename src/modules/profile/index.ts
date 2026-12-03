import { basename } from 'node:path';
import { Elysia } from 'elysia';
import { logger } from '../../infra/logger';
import { storage } from '../../infra/storage';
import { ModalAlert } from '../../shared/components/modal-alert';
import { sessionPlugin } from '../auth/session';
import {
    avatarFilenameParamsSchema,
    changePasswordBodySchema,
    deleteAccountBodySchema,
    sessionIdParamsSchema,
    updateProfileBodySchema,
} from './model';
import { ProfileError, profileService } from './service';
import { ActiveSessionsList, ProfilePage } from './views';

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

export const profileModule = new Elysia()
    .use(sessionPlugin)
    .get('/profile', async ({ redirect, user, sessionId }) => {
        if (!user) return redirect('/auth/login');
        const sessions = await profileService.listSessions(user.id);
        return ProfilePage({ user, sessions, currentSessionId: sessionId });
    })
    .post(
        '/profile/info',
        async ({ body, set, user }) => {
            if (!user) {
                set.status = 401;
                return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
            }

            try {
                await profileService.updateProfile(user.id, body);
                set.headers['HX-Refresh'] = 'true';
                return ModalAlert({ status: 'success', msg: 'Profil berhasil diperbarui' });
            } catch (error) {
                if (error instanceof ProfileError) {
                    set.status = 400;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal memperbarui profil', {
                    module: 'profile',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return ModalAlert({ status: 'error', msg: 'Gagal memperbarui profil' });
            }
        },
        {
            body: updateProfileBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return ModalAlert({
                        status: 'error',
                        msg: error.message || 'Data profil tidak valid',
                    });
                }
            },
        }
    )
    .post(
        '/profile/password',
        async ({ body, set, user, sessionId }) => {
            if (!user) {
                set.status = 401;
                return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
            }

            try {
                await profileService.changePassword(user.id, sessionId, body);
                return ModalAlert({
                    status: 'success',
                    msg: 'Kata sandi berhasil diubah. Sesi perangkat lain telah dikeluarkan.',
                });
            } catch (error) {
                if (error instanceof ProfileError) {
                    set.status = 400;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal mengubah kata sandi', {
                    module: 'profile',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return ModalAlert({ status: 'error', msg: 'Gagal mengubah kata sandi' });
            }
        },
        {
            body: changePasswordBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return ModalAlert({
                        status: 'error',
                        msg: error.message || 'Data kata sandi tidak valid',
                    });
                }
            },
        }
    )
    .delete(
        '/profile/sessions/:sessionId',
        async ({ params, set, user, sessionId: currentSessionId }) => {
            if (!user) {
                set.status = 401;
                return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
            }

            if (params.sessionId === currentSessionId) {
                set.status = 400;
                return ModalAlert({
                    status: 'error',
                    msg: 'Gunakan tombol Keluar untuk mengakhiri sesi saat ini',
                });
            }

            await profileService.revokeSession(user.id, params.sessionId);
            const sessions = await profileService.listSessions(user.id);
            return ActiveSessionsList({ sessions, currentSessionId });
        },
        { params: sessionIdParamsSchema }
    )
    .post('/profile/sessions/revoke-others', async ({ set, user, sessionId: currentSessionId }) => {
        if (!user || !currentSessionId) {
            set.status = 401;
            return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
        }

        await profileService.revokeOtherSessions(user.id, currentSessionId);
        const sessions = await profileService.listSessions(user.id);
        return ActiveSessionsList({ sessions, currentSessionId });
    })
    .post(
        '/profile/delete-account',
        async ({ body, cookie: { session }, set, user }) => {
            if (!user) {
                set.status = 401;
                return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
            }

            try {
                await profileService.softDeleteAccount(user.id, body.password);
                session.remove();
                set.headers['HX-Redirect'] = '/auth/login';
                return '';
            } catch (error) {
                if (error instanceof ProfileError) {
                    set.status = 400;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal menghapus akun', {
                    module: 'profile',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return ModalAlert({ status: 'error', msg: 'Gagal menonaktifkan akun' });
            }
        },
        {
            body: deleteAccountBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return ModalAlert({
                        status: 'error',
                        msg: error.message || 'Kata sandi wajib diisi',
                    });
                }
            },
        }
    )
    .post('/profile/avatar', async ({ request, set, user }) => {
        if (!user) {
            set.status = 401;
            return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
        }

        try {
            const formData = await request.formData();
            const file = formData.get('avatar');
            if (!(file instanceof File)) {
                set.status = 400;
                return ModalAlert({ status: 'error', msg: 'Pilih file foto terlebih dahulu' });
            }

            if (file.size <= 0 || file.size > MAX_AVATAR_BYTES) {
                set.status = 400;
                return ModalAlert({
                    status: 'error',
                    msg: 'Ukuran foto profil maksimal 2 MB',
                });
            }

            const normalizedMime = file.type.split(';')[0]?.trim().toLowerCase() || '';
            const ext = ALLOWED_AVATAR_MIME[normalizedMime];
            if (!ext) {
                set.status = 400;
                return ModalAlert({
                    status: 'error',
                    msg: 'Format foto tidak didukung (gunakan JPG, PNG, GIF, atau WEBP)',
                });
            }

            const storedFilename = `${user.id}-${crypto.randomUUID()}.${ext}`;
            await storage.upload(`avatars/${storedFilename}`, file);

            const previousAvatarUrl = user.avatarUrl;
            const avatarUrl = `/avatars/${storedFilename}`;
            await profileService.updateAvatar(user.id, avatarUrl);
            await removeOldAvatarFile(previousAvatarUrl);

            set.headers['HX-Refresh'] = 'true';
            return ModalAlert({ status: 'success', msg: 'Foto profil berhasil diperbarui' });
        } catch (error) {
            logger.error('Gagal mengunggah foto profil', {
                module: 'profile',
                userId: user.id,
                error,
            });
            set.status = 500;
            return ModalAlert({ status: 'error', msg: 'Gagal mengunggah foto profil' });
        }
    })
    .delete('/profile/avatar', async ({ set, user }) => {
        if (!user) {
            set.status = 401;
            return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
        }

        try {
            const previousAvatarUrl = user.avatarUrl;
            await profileService.updateAvatar(user.id, null);
            await removeOldAvatarFile(previousAvatarUrl);

            set.headers['HX-Refresh'] = 'true';
            return ModalAlert({ status: 'success', msg: 'Foto profil dihapus' });
        } catch (error) {
            logger.error('Gagal menghapus foto profil', {
                module: 'profile',
                userId: user.id,
                error,
            });
            set.status = 500;
            return ModalAlert({ status: 'error', msg: 'Gagal menghapus foto profil' });
        }
    })
    .post('/profile/friend-code/regenerate', async ({ set, user }) => {
        if (!user) {
            set.status = 401;
            return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
        }

        try {
            await profileService.regenerateFriendCode(user.id);
            set.headers['HX-Refresh'] = 'true';
            return ModalAlert({ status: 'success', msg: 'Kode pertemanan baru berhasil dibuat' });
        } catch (error) {
            logger.error('Gagal memperbarui kode pertemanan', {
                module: 'profile',
                userId: user.id,
                error,
            });
            set.status = 500;
            return ModalAlert({ status: 'error', msg: 'Gagal memperbarui kode pertemanan' });
        }
    })
    .get(
        '/avatars/:filename',
        async ({ params: { filename }, set }) => {
            const safeName = basename(filename);
            const response = await storage.getResponse(`avatars/${safeName}`, {
                cacheControl: 'public, max-age=86400',
            });
            if (!response) {
                set.status = 404;
                return 'Avatar tidak ditemukan';
            }
            return response;
        },
        { params: avatarFilenameParamsSchema }
    );

export default profileModule;
