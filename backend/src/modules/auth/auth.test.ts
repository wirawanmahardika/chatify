import { beforeEach, describe, expect, it } from 'bun:test';
import { createApp } from '../../app';
import { db, sessionsTable, usersTable } from '../../infra/db';
import { RateLimiter } from '../../infra/rateLimit';
import { normalizeFriendCode } from '../../shared/idGenerator';
import { loginBodySchema, registerBodySchema } from './model';
import { AuthError, authService } from './service';

describe('Auth Module', () => {
    beforeEach(async () => {
        await db.delete(sessionsTable);
        await db.delete(usersTable);
    });

    describe('Zod Validation', () => {
        it('menerima input registrasi yang valid', () => {
            const result = registerBodySchema.safeParse({
                username: 'budi_123',
                password: 'password123',
            });
            expect(result.success).toBe(true);
        });

        it('menolak username kurang dari 3 karakter dengan pesan Indonesia', () => {
            const result = registerBodySchema.safeParse({
                username: 'ab',
                password: 'password123',
            });
            expect(result.success).toBe(false);
            if (!result.success) {
                expect(result.error.issues[0].message).toContain('Username minimal 3 karakter');
            }
        });

        it('menolak password kurang dari 6 karakter dengan pesan Indonesia', () => {
            const result = registerBodySchema.safeParse({
                username: 'budi_123',
                password: '123',
            });
            expect(result.success).toBe(false);
            if (!result.success) {
                expect(result.error.issues[0].message).toContain('Kata sandi minimal 6 karakter');
            }
        });

        it('menolak login dengan username kosong', () => {
            const result = loginBodySchema.safeParse({
                username: '   ',
                password: 'password123',
            });
            expect(result.success).toBe(false);
            if (!result.success) {
                expect(result.error.issues[0].message).toContain('Username wajib diisi');
            }
        });
    });

    describe('AuthService', () => {
        it('dapat mendaftarkan user baru dan menolak username duplikat', async () => {
            const user = await authService.register({
                username: 'andi_dev',
                password: 'rahasia123',
            });

            expect(user.username).toBe('andi_dev');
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
                    username: 'andi_dev',
                    password: 'rahasia123',
                })
            ).rejects.toThrow(AuthError);
        });

        it('dapat login, memvalidasi session, dan logout', async () => {
            const user = await authService.register({
                username: 'siti_chat',
                password: 'password123',
            });

            const session = await authService.login({
                username: 'siti_chat',
                password: 'password123',
            });

            const validated = await authService.validateSession(session.id);
            expect(validated?.id).toBe(user.id);
            expect(validated?.username).toBe('siti_chat');

            await authService.logout(session.id);
            const afterLogout = await authService.validateSession(session.id);
            expect(afterLogout).toBeNull();
        });
    });

    describe('Auth Routes', () => {
        it('GET /auth/login merender halaman masuk berbahasa Indonesia', async () => {
            const app = createApp();
            const res = await app.handle(new Request('http://localhost/auth/login'));
            const html = await res.text();

            expect(res.status).toBe(200);
            expect(html).toContain('<title>Masuk | Chatify</title>');
        });

        it('POST /auth/register dan POST /auth/login mengatur cookie dan HX-Redirect', async () => {
            const app = createApp();

            const registerRes = await app.handle(
                new Request('http://localhost/auth/register', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username: 'rina_user', password: 'password123' }),
                })
            );
            expect(registerRes.status).toBe(200);
            expect(registerRes.headers.get('HX-Redirect')).toBe('/auth/login');

            const loginRes = await app.handle(
                new Request('http://localhost/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username: 'rina_user', password: 'password123' }),
                })
            );
            expect(loginRes.status).toBe(200);
            expect(loginRes.headers.get('HX-Redirect')).toBe('/');
            const setCookie = loginRes.headers.get('set-cookie') ?? '';
            expect(setCookie).toContain('session=');
            expect(setCookie).toMatch(/httponly/i);
            expect(setCookie).toMatch(/samesite=strict/i);
        });

        it('POST /auth/logout menghapus sesi, GET /auth/logout ditolak, dan header keamanan terpasang', async () => {
            await authService.register({
                username: 'logout_user',
                password: 'password123',
            });

            const app = createApp();
            const loginRes = await app.handle(
                new Request('http://localhost/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username: 'logout_user', password: 'password123' }),
                })
            );
            expect(loginRes.headers.get('X-Content-Type-Options')).toBe('nosniff');
            expect(loginRes.headers.get('X-Frame-Options')).toBe('DENY');
            expect(loginRes.headers.get('Content-Security-Policy')).toContain("default-src 'self'");

            const sessionCookie = loginRes.headers.get('set-cookie')!;

            const getLogoutRes = await app.handle(
                new Request('http://localhost/auth/logout', {
                    headers: { Cookie: sessionCookie },
                })
            );
            expect(getLogoutRes.status).toBe(404);

            const postLogoutRes = await app.handle(
                new Request('http://localhost/auth/logout', {
                    method: 'POST',
                    headers: { Cookie: sessionCookie },
                })
            );
            expect(postLogoutRes.status).toBe(302);
            expect(postLogoutRes.headers.get('location')).toBe('/auth/login');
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
