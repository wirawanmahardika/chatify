import { beforeEach, describe, expect, it } from 'bun:test';
import { createApp } from '../../app';
import { db, sessionsTable, usersTable } from '../../infra/db';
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

    it('POST /profile/info memperbarui identitas, status, dan menolak email duplikat', async () => {
        const user1 = await authService.register({
            username: 'profil_satu',
            password: 'password123',
        });
        await authService.register({
            username: 'profil_dua',
            password: 'password123',
        });

        const app = createApp();
        const login1 = await app.handle(
            new Request('http://localhost/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: 'profil_satu', password: 'password123' }),
            })
        );
        const cookie1 = login1.headers.get('set-cookie')!;

        const updateRes = await app.handle(
            new Request('http://localhost/profile/info', {
                method: 'POST',
                headers: {
                    Cookie: cookie1,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    displayName: 'Budi Santoso',
                    bio: 'Halo dari Chatify',
                    email: 'Budi@Example.com',
                    presenceStatus: 'dnd',
                    customStatus: 'Fokus kerja',
                }),
            })
        );
        expect(updateRes.status).toBe(200);
        expect(updateRes.headers.get('HX-Refresh')).toBe('true');

        const updatedUser = await profileService.getUserById(user1.id);
        expect(updatedUser?.displayName).toBe('Budi Santoso');
        expect(updatedUser?.bio).toBe('Halo dari Chatify');
        expect(updatedUser?.email).toBe('budi@example.com');
        expect(updatedUser?.presenceStatus).toBe('dnd');
        expect(updatedUser?.customStatus).toBe('Fokus kerja');

        // User kedua tidak boleh memakai email yang sama
        const login2 = await app.handle(
            new Request('http://localhost/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: 'profil_dua', password: 'password123' }),
            })
        );
        const cookie2 = login2.headers.get('set-cookie')!;

        const dupRes = await app.handle(
            new Request('http://localhost/profile/info', {
                method: 'POST',
                headers: {
                    Cookie: cookie2,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    email: 'budi@example.com',
                    presenceStatus: 'online',
                }),
            })
        );
        expect(dupRes.status).toBe(400);
        expect(await dupRes.text()).toContain('Email sudah digunakan');
    });

    it('mengelola sesi aktif, ubah kata sandi, dan soft delete akun', async () => {
        const user = await authService.register({
            username: 'aman_user',
            password: 'password123',
        });

        const app = createApp();
        const loginA = await app.handle(
            new Request('http://localhost/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'DesktopBrowser/1.0',
                },
                body: JSON.stringify({ username: 'aman_user', password: 'password123' }),
            })
        );
        const cookieA = loginA.headers.get('set-cookie')!;

        const loginB = await app.handle(
            new Request('http://localhost/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'MobileApp/2.0',
                },
                body: JSON.stringify({ username: 'aman_user', password: 'password123' }),
            })
        );
        const cookieB = loginB.headers.get('set-cookie')!;

        const sessionsBefore = await profileService.listSessions(user.id);
        expect(sessionsBefore.length).toBe(2);

        // Ubah kata sandi dari sesi A -> sesi B harus otomatis keluar, sesi A tetap aktif
        const passRes = await app.handle(
            new Request('http://localhost/profile/password', {
                method: 'POST',
                headers: {
                    Cookie: cookieA,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({
                    currentPassword: 'password123',
                    newPassword: 'passwordBaru456',
                    confirmPassword: 'passwordBaru456',
                }),
            })
        );
        expect(passRes.status).toBe(200);
        expect(await passRes.text()).toContain('Kata sandi berhasil diubah');

        const sessionsAfter = await profileService.listSessions(user.id);
        expect(sessionsAfter.length).toBe(1);

        // Sesi B sudah tidak valid
        const profileWithB = await app.handle(
            new Request('http://localhost/profile', {
                headers: { Cookie: cookieB },
            })
        );
        expect(profileWithB.status).toBe(302);

        // Sesi A masih valid
        const profileWithA = await app.handle(
            new Request('http://localhost/profile', {
                headers: { Cookie: cookieA },
            })
        );
        expect(profileWithA.status).toBe(200);

        // Soft delete akun
        const deleteRes = await app.handle(
            new Request('http://localhost/profile/delete-account', {
                method: 'POST',
                headers: {
                    Cookie: cookieA,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ password: 'passwordBaru456' }),
            })
        );
        expect(deleteRes.status).toBe(200);
        expect(deleteRes.headers.get('HX-Redirect')).toBe('/auth/login');

        // Login ulang setelah soft delete harus ditolak
        const loginAfterDelete = await app.handle(
            new Request('http://localhost/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: 'aman_user', password: 'passwordBaru456' }),
            })
        );
        expect(await loginAfterDelete.text()).toContain('Username atau kata sandi salah');
    });
});
