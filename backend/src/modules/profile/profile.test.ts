import { beforeEach, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import { createApp } from '../../app';
import { db, sessionsTable, usersTable } from '../../infra/db';
import { authService } from '../auth/service';
import { toPublicSessionId } from '../auth/session';
import { onlineUsers, states } from '../chat/presence';
import { avatarFilenameParamsSchema } from './model';
import { profileService } from './service';

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

describe('Profile Module', () => {
    beforeEach(async () => {
        states.clear();
        onlineUsers.clear();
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
            email: 'seen@example.com',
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

    it('POST /api/profile/avatar memvalidasi magic bytes, GET /avatars/:filename publik, dan DELETE menghapus avatar', async () => {
        await authService.register({
            email: 'avatar@example.com',
            username: 'avatar_user',
            password: 'password123',
        });

        const app = createApp();
        const loginRes = await app.handle(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ identifier: 'avatar_user', password: 'password123' }),
            })
        );
        const sessionCookie = loginRes.headers.get('set-cookie')!;

        // Tolak file teks
        const badForm = new FormData();
        badForm.append('avatar', new File(['hello'], 'note.txt', { type: 'text/plain' }));
        const badRes = await app.handle(
            new Request('http://localhost/api/profile/avatar', {
                method: 'POST',
                headers: { Cookie: sessionCookie },
                body: badForm,
            })
        );
        expect(badRes.status).toBe(400);
        expect((await badRes.json()).error).toContain('Format foto tidak didukung');

        // Tolak file palsu dengan MIME image/png tapi bukan magic bytes PNG
        const spoofForm = new FormData();
        spoofForm.append(
            'avatar',
            new File(['<html>not-a-png</html>'], 'fake.png', { type: 'image/png' })
        );
        const spoofRes = await app.handle(
            new Request('http://localhost/api/profile/avatar', {
                method: 'POST',
                headers: { Cookie: sessionCookie },
                body: spoofForm,
            })
        );
        expect(spoofRes.status).toBe(400);
        expect((await spoofRes.json()).error).toContain('Isi file gambar tidak valid');

        // Unggah gambar PNG dengan magic bytes valid
        const goodForm = new FormData();
        goodForm.append('avatar', new File([VALID_PNG_BYTES], 'me.png', { type: 'image/png' }));
        const uploadRes = await app.handle(
            new Request('http://localhost/api/profile/avatar', {
                method: 'POST',
                headers: { Cookie: sessionCookie },
                body: goodForm,
            })
        );
        expect(uploadRes.status).toBe(200);
        const uploadJson = await uploadRes.json();
        expect(uploadJson.avatarUrl).toMatch(/^\/avatars\/[a-zA-Z0-9_-]+\.png$/);

        // Endpoint /avatars/:filename publik dapat diakses tanpa cookie & memiliki cache-control
        const avatarRes = await app.handle(new Request(`http://localhost${uploadJson.avatarUrl}`));
        expect(avatarRes.status).toBe(200);
        expect(avatarRes.headers.get('Cache-Control')).toContain('max-age=86400');

        // Hapus foto profil
        const deleteRes = await app.handle(
            new Request('http://localhost/api/profile/avatar', {
                method: 'DELETE',
                headers: { Cookie: sessionCookie },
            })
        );
        expect(deleteRes.status).toBe(200);
        expect((await deleteRes.json()).avatarUrl).toBeNull();
    });

    it('PATCH /api/profile memperbarui identitas, status, dan menolak email duplikat', async () => {
        const user1 = await authService.register({
            email: 'satu@example.com',
            username: 'profil_satu',
            password: 'password123',
        });
        await authService.register({
            email: 'dua@example.com',
            username: 'profil_dua',
            password: 'password123',
        });

        const app = createApp();
        const login1 = await app.handle(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ identifier: 'profil_satu', password: 'password123' }),
            })
        );
        const cookie1 = login1.headers.get('set-cookie')!;

        const updateRes = await app.handle(
            new Request('http://localhost/api/profile', {
                method: 'PATCH',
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
        const updateJson = await updateRes.json();
        expect(updateJson.user.displayName).toBe('Budi Santoso');

        const updatedUser = await profileService.getUserById(user1.id);
        expect(updatedUser?.displayName).toBe('Budi Santoso');
        expect(updatedUser?.bio).toBe('Halo dari Chatify');
        expect(updatedUser?.email).toBe('budi@example.com');
        expect(updatedUser?.presenceStatus).toBe('dnd');
        expect(updatedUser?.customStatus).toBe('Fokus kerja');

        const login2 = await app.handle(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ identifier: 'profil_dua', password: 'password123' }),
            })
        );
        const cookie2 = login2.headers.get('set-cookie')!;

        const dupRes = await app.handle(
            new Request('http://localhost/api/profile', {
                method: 'PATCH',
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
        expect((await dupRes.json()).error).toContain('Email sudah digunakan');
    });

    it('mengelola sesi aktif, memutus WebSocket sesi yang dicabut, ubah sandi, dan soft delete akun', async () => {
        const user = await authService.register({
            email: 'aman@example.com',
            username: 'aman_user',
            password: 'password123',
        });

        const app = createApp();
        const loginA = await app.handle(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'DesktopBrowser/1.0',
                },
                body: JSON.stringify({ identifier: 'aman_user', password: 'password123' }),
            })
        );
        const cookieA = loginA.headers.get('set-cookie')!;
        const loginAJson = await loginA.json();
        expect(loginAJson.sessionId).toBeUndefined();

        const loginB = await app.handle(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'MobileApp/2.0',
                },
                body: JSON.stringify({ identifier: 'aman_user', password: 'password123' }),
            })
        );
        const cookieB = loginB.headers.get('set-cookie')!;
        const loginBJson = await loginB.json();
        expect(loginBJson.sessionId).toBeUndefined();

        const loginC = await app.handle(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'User-Agent': 'TabletApp/3.0',
                },
                body: JSON.stringify({ identifier: 'aman_user', password: 'password123' }),
            })
        );
        const cookieC = loginC.headers.get('set-cookie')!;

        const dbSessions = await db
            .select()
            .from(sessionsTable)
            .where(eq(sessionsTable.userId, user.id));
        const rawSessionB = dbSessions.find((s) => s.userAgent === 'MobileApp/2.0')!;
        const rawSessionC = dbSessions.find((s) => s.userAgent === 'TabletApp/3.0')!;
        const rawSessionIds = new Set(dbSessions.map((s) => s.id));

        // Simulasikan koneksi WS aktif pada sesi B dan sesi C
        const sentToB: string[] = [];
        let closedB = false;
        states.set('ws-b', {
            ws: {
                send: (data: string) => sentToB.push(data),
                close: () => {
                    closedB = true;
                },
            },
            user,
            sessionId: rawSessionB.id,
            subscribedRooms: new Set(),
        });
        const sentToC: string[] = [];
        let closedC = false;
        states.set('ws-c', {
            ws: {
                send: (data: string) => sentToC.push(data),
                close: () => {
                    closedC = true;
                },
            },
            user,
            sessionId: rawSessionC.id,
            subscribedRooms: new Set(),
        });
        onlineUsers.set(user.id, new Set(['ws-b', 'ws-c']));

        const sessionsRes = await app.handle(
            new Request('http://localhost/api/profile/sessions', {
                headers: { Cookie: cookieA },
            })
        );
        expect(sessionsRes.status).toBe(200);
        const sessionsJson = await sessionsRes.json();
        expect(sessionsJson.sessions).toHaveLength(3);
        expect(sessionsJson.currentSessionId).toBeUndefined();
        for (const s of sessionsJson.sessions) {
            expect(s.id).toMatch(/^[a-f0-9]{32}$/);
            expect(rawSessionIds.has(s.id)).toBe(false);
        }

        // Menolak pencabutan memakai raw 64-hex sessionId
        const rawRevokeRes = await app.handle(
            new Request(`http://localhost/api/profile/sessions/${rawSessionC.id}`, {
                method: 'DELETE',
                headers: { Cookie: cookieA },
            })
        );
        expect(rawRevokeRes.status).toBe(422);
        expect((await rawRevokeRes.json()).error).toContain('ID sesi tidak valid');

        // Menolak pencabutan sesi saat ini memakai publicId-nya
        const currentPublic = sessionsJson.sessions.find(
            (s: { isCurrent: boolean }) => s.isCurrent
        );
        const selfRevokeRes = await app.handle(
            new Request(`http://localhost/api/profile/sessions/${currentPublic.id}`, {
                method: 'DELETE',
                headers: { Cookie: cookieA },
            })
        );
        expect(selfRevokeRes.status).toBe(400);

        // Cabut sesi C memakai publicId -> sesi C dihapus dan WS C diputus
        const revokeCRes = await app.handle(
            new Request(
                `http://localhost/api/profile/sessions/${toPublicSessionId(rawSessionC.id)}`,
                {
                    method: 'DELETE',
                    headers: { Cookie: cookieA },
                }
            )
        );
        expect(revokeCRes.status).toBe(200);
        expect(closedC).toBe(true);
        expect(sentToC.some((m) => m.includes('session:revoked'))).toBe(true);
        expect(states.has('ws-c')).toBe(false);
        const meWithC = await app.handle(
            new Request('http://localhost/api/auth/me', {
                headers: { Cookie: cookieC },
            })
        );
        expect(meWithC.status).toBe(401);

        // Ubah kata sandi dari sesi A -> sesi B dicabut dan socket WS B ditutup paksa
        const passRes = await app.handle(
            new Request('http://localhost/api/profile/password', {
                method: 'PATCH',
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
        expect(closedB).toBe(true);
        expect(sentToB.some((m) => m.includes('session:revoked'))).toBe(true);
        expect(states.has('ws-b')).toBe(false);

        const meWithB = await app.handle(
            new Request('http://localhost/api/auth/me', {
                headers: { Cookie: cookieB },
            })
        );
        expect(meWithB.status).toBe(401);

        const meWithA = await app.handle(
            new Request('http://localhost/api/auth/me', {
                headers: { Cookie: cookieA },
            })
        );
        expect(meWithA.status).toBe(200);

        // Soft delete akun
        const deleteRes = await app.handle(
            new Request('http://localhost/api/profile/delete-account', {
                method: 'POST',
                headers: {
                    Cookie: cookieA,
                    'Content-Type': 'application/json',
                },
                body: JSON.stringify({ password: 'passwordBaru456' }),
            })
        );
        expect(deleteRes.status).toBe(200);

        const loginAfterDelete = await app.handle(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ identifier: 'aman_user', password: 'passwordBaru456' }),
            })
        );
        expect(loginAfterDelete.status).toBe(401);
        expect((await loginAfterDelete.json()).error).toContain('salah');
    });
});
