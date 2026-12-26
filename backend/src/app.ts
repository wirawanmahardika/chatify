import { Elysia } from 'elysia';
import { config } from './config';
import { logger } from './infra/logger';
import authModule from './modules/auth';
import chatModule from './modules/chat';
import contactsModule from './modules/contacts';
import profileModule from './modules/profile';
import { AppError } from './shared/errors';
import { formatValidationError } from './shared/http';

export function buildCspHeader(
    nodeEnv: 'development' | 'production' | 'test' = config.NODE_ENV
): string {
    const connectSrc =
        nodeEnv === 'production' ? "connect-src 'self' wss:" : "connect-src 'self' ws: wss:";

    return [
        connectSrc,
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self'",
        "font-src 'self'",
        "img-src 'self' data: blob:",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
    ].join('; ');
}

export function createApp() {
    const cspHeader = buildCspHeader(config.NODE_ENV);

    return new Elysia({
        cookie: {
            secrets: config.COOKIE_SECRET,
            sign: ['session'],
        },
    })
        .onError({ as: 'global' }, ({ code, error, set }) => {
            if (code === 'VALIDATION') {
                set.status = 422;
                return formatValidationError(error, 'Data yang dikirim tidak valid');
            }
            if (error instanceof AppError) {
                set.status = error.status;
                return { error: error.message };
            }
            if (code === 'NOT_FOUND') {
                set.status = 404;
                return { error: 'Sumber daya tidak ditemukan' };
            }
            logger.error('Kesalahan tidak terduga pada server', { module: 'http', error });
            set.status = 500;
            return { error: 'Terjadi kesalahan pada server, silakan coba lagi' };
        })
        .onAfterHandle(({ set }) => {
            set.headers['X-Content-Type-Options'] = 'nosniff';
            set.headers['X-Frame-Options'] = 'DENY';
            set.headers['Referrer-Policy'] = 'strict-origin-when-cross-origin';
            set.headers['Permissions-Policy'] = 'camera=(), microphone=(), geolocation=()';
            set.headers['Content-Security-Policy'] = cspHeader;
        })
        .get('/api/health', () => ({ ok: true, service: 'chatify-api' }))
        .use(authModule)
        .use(profileModule)
        .use(contactsModule)
        .use(chatModule);
}
