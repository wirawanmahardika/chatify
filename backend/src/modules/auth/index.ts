import { Elysia } from 'elysia';
import { config } from '../../config';
import { authRateLimiter, getClientIp } from '../../infra/rateLimit';
import { socketBus } from '../../infra/socketBus';
import { loginBodySchema, registerBodySchema, toAuthUser } from './model';
import { authService } from './service';
import { createWsToken, requireAuthPlugin } from './session';

const protectedAuthRoutes = new Elysia({ prefix: '/api/auth' })
    .use(requireAuthPlugin)
    .get('/me', ({ user, sessionId }) => ({
        user: toAuthUser(user),
        wsToken: createWsToken(sessionId, user.id),
    }))
    .post('/ws-token', ({ user, sessionId }) => ({
        wsToken: createWsToken(sessionId, user.id),
    }));

const publicAuthRoutes = new Elysia({ prefix: '/api/auth' })
    .post(
        '/login',
        async ({ body, request, server, set, cookie: { session } }) => {
            const clientIp = getClientIp(request, config.TRUST_PROXY, server);
            const limit = authRateLimiter.check(`login:${clientIp}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak percobaan masuk. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }

            const { session: newSession, user } = await authService.login(body, {
                userAgent: request.headers.get('user-agent'),
                ipAddress: clientIp,
            });

            session.set({
                value: newSession.id,
                httpOnly: true,
                sameSite: 'strict',
                secure: config.NODE_ENV === 'production',
                expires: newSession.expiresAt,
                path: '/',
            });

            return {
                user: toAuthUser(user),
                wsToken: createWsToken(newSession.id, user.id),
            };
        },
        { body: loginBodySchema }
    )
    .post(
        '/register',
        async ({ request, server, set, body, cookie: { session } }) => {
            const clientIp = getClientIp(request, config.TRUST_PROXY, server);
            const limit = authRateLimiter.check(`register:${clientIp}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak percobaan pendaftaran. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }

            const user = await authService.register(body);
            const newSession = await authService.createSession(user.id, {
                userAgent: request.headers.get('user-agent'),
                ipAddress: clientIp,
            });

            session.set({
                value: newSession.id,
                httpOnly: true,
                sameSite: 'strict',
                secure: config.NODE_ENV === 'production',
                expires: newSession.expiresAt,
                path: '/',
            });

            set.status = 201;
            return {
                user: toAuthUser(user),
                wsToken: createWsToken(newSession.id, user.id),
            };
        },
        { body: registerBodySchema }
    )
    .post('/logout', async ({ cookie: { session } }) => {
        if (session.value) {
            const sid = session.value as string;
            await authService.logout(sid);
            socketBus.disconnectSession(sid, 'Anda telah keluar dari sesi ini');
            session.remove();
        }
        return { ok: true };
    });

export const authModule = new Elysia().use(protectedAuthRoutes).use(publicAuthRoutes);

export default authModule;
