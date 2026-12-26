import { Elysia } from 'elysia';
import { config } from '../../../config';
import { logger } from '../../../infra/logger';
import { authRateLimiter, getClientIp } from '../../../infra/rateLimit';
import { socketBus } from '../../../infra/socketBus';
import { formatValidationError } from '../../../shared/http';
import { loginBodySchema, registerBodySchema, toAuthUser } from '../model';
import { AuthError, authService } from '../service';
import { createWsToken, sessionPlugin } from '../session';

export const authRoutes = new Elysia({ prefix: '/api/auth' })
    .use(sessionPlugin)
    .get('/me', ({ user, sessionId, set }) => {
        if (!user || !sessionId) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }
        return {
            user: toAuthUser(user),
            wsToken: createWsToken(sessionId, user.id),
        };
    })
    .post('/ws-token', ({ user, sessionId, set }) => {
        if (!user || !sessionId) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }
        return {
            wsToken: createWsToken(sessionId, user.id),
        };
    })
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

            try {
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
            } catch (error) {
                if (error instanceof AuthError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Kesalahan saat login', { module: 'auth', error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server, silakan coba lagi' };
            }
        },
        {
            body: loginBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Data masuk tidak valid');
                }
            },
        }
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

            try {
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
            } catch (error) {
                if (error instanceof AuthError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Kesalahan saat registrasi', { module: 'auth', error });
                set.status = 500;
                return { error: 'Terjadi kesalahan pada server, silakan coba lagi' };
            }
        },
        {
            body: registerBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return formatValidationError(error, 'Data pendaftaran tidak valid');
                }
            },
        }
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
