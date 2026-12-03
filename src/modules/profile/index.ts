import { basename } from 'node:path';
import { Elysia } from 'elysia';
import { logger } from '../../infra/logger';
import { storage } from '../../infra/storage';
import { ModalAlert } from '../../shared/components/modal-alert';
import { sessionPlugin } from '../auth/session';
import { avatarFilenameParamsSchema } from './model';
import { profileService } from './service';
import { ProfilePage } from './views';

const MAX_AVATAR_BYTES = 2 * 1024 * 1024;
const ALLOWED_AVATAR_MIME: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/gif': 'gif',
    'image/webp': 'webp',
};

async function removeOldAvatarFile(avatarUrl?: string | null) {
    if (!avatarUrl || !avatarUrl.startsWith('/avatars/')) return;
    const oldFilename = basename(avatarUrl);
    if (!oldFilename) return;
    await storage.remove(`avatars/${oldFilename}`);
}

export const profileModule = new Elysia()
    .use(sessionPlugin)
    .get('/profile', ({ redirect, user }) => {
        if (!user) return redirect('/auth/login');
        return ProfilePage({ user });
    })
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
