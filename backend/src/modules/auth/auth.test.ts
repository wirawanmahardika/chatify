import { beforeEach, describe, expect, it } from 'bun:test';
import { createApp } from '../../app';
import { db, sessionsTable, usersTable } from '../../infra/db';
import { getClientIp, RateLimiter } from '../../infra/rateLimit';
import { normalizeFriendCode } from '../../shared/idGenerator';
import { loginBodySchema, registerBodySchema } from './model';
import { AuthError, authService } from './service';

describe('Auth Module', () => {
    beforeEach(async () => {
        await db.delete(sessionsTable);
        await db.delete(usersTable);
    });

    describe('Zod Validation', () => {
        it('menerima input registrasi berbasis email dan username yang valid', () => {
            const result = registerBodySchema.safeParse({
                email: 'Budi@Example.com',
                username: 'budi_123',
                password: 'password123',
            });
            expect(result.success).toBe(true);
            if (result.success) {
                expect(result.data.email).toBe('budi@example.com');
            }
        });

        it('menolak email tidak valid dengan pesan Indonesia', () => {
            const result = registerBodySchema.safeParse({
                email: 'bukan-email',
                username: 'budi_123',
                password: 'password123',
            });
            expect(result.success).toBe(false);
            if (!result.success) {
                expect(result.error.issues[0].message).toContain('Format email tidak valid');
            }
        });

        it('menolak username kurang dari 3 karakter dengan pesan Indonesia', () => {
            const result = registerBodySchema.safeParse({
                email: 'ab@example.com',
                username: 'ab',
                password: 'password123',
            });
            expect(result.success).toBe(false);
            if (!result.success) {
                expect(result.error.issues[0].message).toContain('Username minimal 3 karakter');
            }
        });

        it('menolak password kurang dari 8 karakter dengan pesan Indonesia', () => {
            const result = registerBodySchema.safeParse({
                email: 'budi@example.com',
                username: 'budi_123',
                password: '1234567',
            });
            expect(result.success).toBe(false);
            if (!result.success) {
                expect(result.error.issues[0].message).toContain('Kata sandi minimal 8 karakter');
            }
        });

        it('menolak login dengan identifier kosong', () => {
            const result = loginBodySchema.safeParse({
                identifier: '   ',
                password: 'password123',
            });
            expect(result.success).toBe(false);
            if (!result.success) {
                expect(result.error.issues[0].message).toContain('Email atau username wajib diisi');
            }
        });
    });

    describe('AuthService', () => {
        it('dapat mendaftarkan user baru dan menolak email atau username duplikat', async () => {
            const user = await authService.register({
                email: 'andi@example.com',
                username: 'andi_dev',
                password: 'rahasia123',
            });

            expect(user.username).toBe('andi_dev');
            expect(user.email).toBe('andi@example.com');
            expect(user.id).toMatch(
                /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
            );
            expect(user.friendCode).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
            expect(normalizeFriendCode(user.friendCode.toLowerCase().replace('-', ''))).toBe(
                user.friendCode
            );
            expect(normalizeFriendCode('0O1I-L234')).toBeNull();
            expect(user.passwordHash).not.toBe('rahasia123');

            await expect(
                authService.register({
                    email: 'other@example.com',
                    username: 'andi_dev',
                    password: 'rahasia123',
                })
            ).rejects.toThrow(AuthError);

            await expect(
                authService.register({
                    email: 'ANDI@example.com',
                    username: 'andi_lain',
                    password: 'rahasia123',
                })
            ).rejects.toThrow(AuthError);
        });

        it('dapat login dengan email maupun username, memvalidasi session, dan logout', async () => {
            const user = await authService.register({
                email: 'siti@example.com',
                username: 'siti_chat',
                password: 'password123',
            });

            const byEmail = await authService.login({
                identifier: 'SITI@Example.com',
                password: 'password123',
            });
            expect(byEmail.user.id).toBe(user.id);

            const byUsername = await authService.login({
                identifier: 'siti_chat',
                password: 'password123',
            });

            const validated = await authService.validateSession(byUsername.session.id);
            expect(validated?.id).toBe(user.id);
            expect(validated?.username).toBe('siti_chat');

            await authService.logout(byUsername.session.id);
            const afterLogout = await authService.validateSession(byUsername.session.id);
            expect(afterLogout).toBeNull();
        });
    });

    describe('Auth JSON Routes & Security', () => {
        it('POST /api/auth/register membuat akun + sesi, GET /api/auth/me mengembalikan profil, dan POST /api/auth/login bekerja', async () => {
            const app = createApp();

            const registerRes = await app.handle(
                new Request('http://localhost/api/auth/register', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        email: 'rina@example.com',
                        username: 'rina_user',
                        displayName: 'Rina Sari',
                        password: 'password123',
                    }),
                })
            );
            expect(registerRes.status).toBe(201);
            const regJson = await registerRes.json();
            expect(regJson.user.username).toBe('rina_user');
            expect(regJson.user.email).toBe('rina@example.com');
            expect(regJson.user.displayName).toBe('Rina Sari');
            expect(regJson.user.passwordHash).toBeUndefined();
            expect(typeof regJson.wsToken).toBe('string');

            const regCookie = registerRes.headers.get('set-cookie') ?? '';
            expect(regCookie).toContain('session=');
            expect(regCookie).toMatch(/httponly/i);
            expect(regCookie).toMatch(/samesite=strict/i);

            const meRes = await app.handle(
                new Request('http://localhost/api/auth/me', {
                    headers: { Cookie: regCookie },
                })
            );
            expect(meRes.status).toBe(200);
            const meJson = await meRes.json();
            expect(meJson.user.email).toBe('rina@example.com');

            const loginRes = await app.handle(
                new Request('http://localhost/api/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        identifier: 'rina@example.com',
                        password: 'password123',
                    }),
                })
            );
            expect(loginRes.status).toBe(200);
            const loginJson = await loginRes.json();
            expect(loginJson.user.username).toBe('rina_user');
        });

        it('POST /api/auth/logout menghapus sesi dan CSP ketat tanpa unsafe-eval / unsafe-inline', async () => {
            await authService.register({
                email: 'logout@example.com',
                username: 'logout_user',
                password: 'password123',
            });

            const app = createApp();
            const loginRes = await app.handle(
                new Request('http://localhost/api/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        identifier: 'logout_user',
                        password: 'password123',
                    }),
                })
            );
            expect(loginRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
            expect(loginRes.headers.get('X-Frame-Options')).toBe('DENY');
            const csp = loginRes.headers.get('Content-Security-Policy') ?? '';
            expect(csp).toContain("script-src 'self'");
            expect(csp).not.toContain('unsafe-eval');
            expect(csp).not.toContain('unsafe-inline');

            const sessionCookie = loginRes.headers.get('set-cookie')!;

            const wsTokenRes = await app.handle(
                new Request('http://localhost/api/auth/ws-token', {
                    method: 'POST',
                    headers: { Cookie: sessionCookie },
                })
            );
            expect(wsTokenRes.status).toBe(200);
            expect(typeof (await wsTokenRes.json()).wsToken).toBe('string');

            const postLogoutRes = await app.handle(
                new Request('http://localhost/api/auth/logout', {
                    method: 'POST',
                    headers: { Cookie: sessionCookie },
                })
            );
            expect(postLogoutRes.status).toBe(200);

            const meAfterLogout = await app.handle(
                new Request('http://localhost/api/auth/me', {
                    headers: { Cookie: sessionCookie },
                })
            );
            expect(meAfterLogout.status).toBe(401);
        });

        it('getClientIp hanya memercayai X-Forwarded-For saat trustProxy aktif', () => {
            const req = new Request('http://localhost/api/auth/login', {
                headers: { 'x-forwarded-for': '203.0.113.5, 10.0.0.1' },
            });
            expect(getClientIp(req, false)).toBe('local');
            expect(getClientIp(req, true)).toBe('203.0.113.5');
        });

        it('RateLimiter membatasi percobaan berlebih dan reset setelah jendela waktu habis', () => {
            const limiter = new RateLimiter({ windowMs: 1000, max: 2, skipInTest: false });
            expect(limiter.check('ip:1', 1000).allowed).toBe(true);
            expect(limiter.check('ip:1', 1100).allowed).toBe(true);

            const blocked = limiter.check('ip:1', 1200);
            expect(blocked.allowed).toBe(false);
            expect(blocked.retryAfterSeconds).toBe(1);

            expect(limiter.check('ip:1', 2100).allowed).toBe(true);
        });
    });
});
