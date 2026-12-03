import { describe, it, expect, beforeEach } from 'bun:test';
import { db, sessionsTable, usersTable } from '../../infra/db';
import { createApp } from '../../app';
import { authService } from '../auth/service';
import { avatarFilenameParamsSchema } from './model';
import { profileService } from './service';

describe('Profile Module', () => {
    beforeEach(async () => {
        await db.delete(sessionsTable);
        await db.delete(usersTable);
    });

    it('memvalidasi parameter nama file avatar', () => {
        expect(avatarFilenameParamsSchema.safeParse({ filename: '123456-abc.png' }).success).toBe(
            true
        );
        expect(avatarFilenameParamsSchema.safeParse({ filename: '../secret.png' }).success).toBe(
            false
        );
    });

    it('memperbarui lastSeenAt, meregenerasi kode pertemanan, dan mengambil profil pengguna', async () => {
        const user = await authService.register({
            username: 'seen_user',
            password: 'password123',
        });

        const lastSeen = await profileService.updateLastSeen(user.id);
        const newCode = await profileService.regenerateFriendCode(user.id);
        const refreshed = await profileService.getUserById(user.id);
        expect(refreshed?.lastSeenAt?.getTime()).toBe(lastSeen.getTime());
        expect(newCode).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
        expect(refreshed?.friendCode).toBe(newCode);
    });

    it('POST /profile/avatar, GET /avatars/:filename, dan DELETE /profile/avatar mengelola foto profil dengan aman', async () => {
        await authService.register({
            username: 'avatar_user',
            password: 'password123',
        });

        const app = createApp();
        const loginRes = await app.handle(
            new Request('http://localhost/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: 'avatar_user', password: 'password123' }),
            })
        );
        const sessionCookie = loginRes.headers.get('set-cookie')!;

        // Tolak file bukan gambar
        const badForm = new FormData();
        badForm.append('avatar', new File(['hello'], 'note.txt', { type: 'text/plain' }));
        const badRes = await app.handle(
            new Request('http://localhost/profile/avatar', {
                method: 'POST',
                headers: { Cookie: sessionCookie },
                body: badForm,
            })
        );
        expect(badRes.status).toBe(400);
        expect(await badRes.text()).toContain('Format foto tidak didukung');

        // Unggah gambar PNG valid
        const goodForm = new FormData();
        goodForm.append('avatar', new File(['fake-png-bytes'], 'me.png', { type: 'image/png' }));
        const uploadRes = await app.handle(
            new Request('http://localhost/profile/avatar', {
                method: 'POST',
                headers: { Cookie: sessionCookie },
                body: goodForm,
            })
        );
        expect(uploadRes.status).toBe(200);
        expect(uploadRes.headers.get('HX-Refresh')).toBe('true');

        // Profil menampilkan <img src="/avatars/...">
        const profileRes = await app.handle(
            new Request('http://localhost/profile', {
                headers: { Cookie: sessionCookie },
            })
        );
        const profileHtml = await profileRes.text();
        const match = profileHtml.match(/\/avatars\/[a-zA-Z0-9_-]+\.png/);
        expect(match).not.toBeNull();

        // Endpoint /avatars/:filename dapat diakses
        const avatarRes = await app.handle(new Request(`http://localhost${match![0]}`));
        expect(avatarRes.status).toBe(200);

        // Hapus foto profil
        const deleteRes = await app.handle(
            new Request('http://localhost/profile/avatar', {
                method: 'DELETE',
                headers: { Cookie: sessionCookie },
            })
        );
        expect(deleteRes.status).toBe(200);
        expect(deleteRes.headers.get('HX-Refresh')).toBe('true');
    });
});
