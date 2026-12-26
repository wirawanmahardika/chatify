import { Elysia } from 'elysia';
import { config } from '../../../config';
import { logger } from '../../../infra/logger';
import { authRateLimiter, getClientIp } from '../../../infra/rateLimit';
import { loginBodySchema, registerBodySchema } from '../model';
import { AuthError, authService } from '../service';
import { AuthResponseError, LoginPage, RegisterView } from '../views';

export const authRoutes = new Elysia({ prefix: '/auth' })
    .get('/login', () => LoginPage())
    .post(
        '/login',
        async ({ body, request, set, cookie: { session } }) => {
            const limit = authRateLimiter.check(`login:${getClientIp(request)}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return AuthResponseError(
                    `Terlalu banyak percobaan masuk. Coba lagi dalam ${limit.retryAfterSeconds} detik.`
                );
            }

            try {
                const newSession = await authService.login(body, {
                    userAgent: request.headers.get('user-agent'),
                    ipAddress: getClientIp(request),
                });

                session.set({
                    value: newSession.id,
                    httpOnly: true,
                    sameSite: 'strict',
                    secure: config.NODE_ENV === 'production',
                    expires: newSession.expiresAt,
                    path: '/',
                });
                set.headers['HX-Redirect'] = '/';
                return '';
            } catch (error) {
                if (error instanceof AuthError) {
                    return AuthResponseError(error.message);
                }
                logger.error('Kesalahan saat login', { module: 'auth', error });
                return AuthResponseError('Terjadi kesalahan pada server, silakan coba lagi');
            }
        },
        {
            body: loginBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return AuthResponseError(error.message || 'Data masuk tidak valid');
                }
            },
        }
    )
    .get('/register', () => RegisterView())
    .post(
        '/register',
        async ({ request, set, body }) => {
            const limit = authRateLimiter.check(`register:${getClientIp(request)}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return AuthResponseError(
                    `Terlalu banyak percobaan pendaftaran. Coba lagi dalam ${limit.retryAfterSeconds} detik.`
                );
            }

            try {
                await authService.register(body);
                set.headers['HX-Redirect'] = '/auth/login';
                return '';
            } catch (error) {
                if (error instanceof AuthError) {
                    return AuthResponseError(error.message);
                }
                logger.error('Kesalahan saat registrasi', { module: 'auth', error });
                return AuthResponseError('Terjadi kesalahan pada server, silakan coba lagi');
            }
        },
        {
            body: registerBodySchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return AuthResponseError(error.message || 'Data pendaftaran tidak valid');
                }
            },
        }
    )
    .post('/logout', async ({ cookie: { session }, request, set, redirect }) => {
        if (session.value) {
            await authService.logout(session.value as string);
            session.remove();
        }
        if (request.headers.get('hx-request') === 'true') {
            set.headers['HX-Redirect'] = '/auth/login';
            return '';
        }
        return redirect('/auth/login');
    });
