import { Elysia } from 'elysia';
import { config } from './config';
import authModule from './modules/auth';
import chatModule from './modules/chat';
import contactsModule from './modules/contacts';
import profileModule from './modules/profile';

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
