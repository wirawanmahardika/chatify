import { html } from '@elysiajs/html';
import alpineJs from 'alpinejs/dist/cdn.min.js' with { type: 'file' };
import { Elysia } from 'elysia';
import hxWsJs from 'htmx.org/dist/ext/hx-ws.min.js' with { type: 'file' };
import htmxJs from 'htmx.org/dist/htmx.min.js' with { type: 'file' };
import faviconSvg from '../public/favicon.svg' with { type: 'file' };
import jetbrainsMonoWoff2 from '../public/fonts/jetbrains-mono.woff2' with { type: 'file' };
import plusJakartaSansWoff2 from '../public/fonts/plus-jakarta-sans.woff2' with { type: 'file' };
import chatClientJs from '../public/js/chat-client.js' with { type: 'file' };
import e2eeJs from '../public/js/e2ee.js' with { type: 'file' };
import logoSvg from '../public/logo.svg' with { type: 'file' };
import styleCss from '../public/style.css' with { type: 'file' };
import { config } from './config';
import authModule from './modules/auth';
import chatModule from './modules/chat';
import contactsModule from './modules/contacts';
import profileModule from './modules/profile';

function serveEmbeddedAsset(filePath: string, contentType: string) {
    return new Response(Bun.file(filePath), {
        headers: {
            'Content-Type': contentType,
        },
    });
}

export function buildCspHeader(
    nodeEnv: 'development' | 'production' | 'test' = config.NODE_ENV
): string {
    const connectSrc =
        nodeEnv === 'production' ? "connect-src 'self' wss:" : "connect-src 'self' ws: wss:";

    return [
        connectSrc,
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
        "style-src 'self' 'unsafe-inline'",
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
        .use(html())
        .get('/favicon.svg', () => serveEmbeddedAsset(faviconSvg, 'image/svg+xml; charset=utf-8'))
        .get('/favicon.ico', () => serveEmbeddedAsset(faviconSvg, 'image/svg+xml; charset=utf-8'))
        .get('/public/logo.svg', () => serveEmbeddedAsset(logoSvg, 'image/svg+xml; charset=utf-8'))
        .get('/public/fonts/plus-jakarta-sans.woff2', () =>
            serveEmbeddedAsset(plusJakartaSansWoff2, 'font/woff2')
        )
        .get('/public/fonts/jetbrains-mono.woff2', () =>
            serveEmbeddedAsset(jetbrainsMonoWoff2, 'font/woff2')
        )
        .get('/public/style.css', () => serveEmbeddedAsset(styleCss, 'text/css; charset=utf-8'))
        .get('/public/js/chat-client.js', () =>
            serveEmbeddedAsset(chatClientJs, 'application/javascript; charset=utf-8')
        )
        .get('/public/js/e2ee.js', () =>
            serveEmbeddedAsset(e2eeJs, 'application/javascript; charset=utf-8')
        )
        .get('/assets/htmx.min.js', () =>
            serveEmbeddedAsset(htmxJs, 'application/javascript; charset=utf-8')
        )
        .get('/assets/hx-ws.min.js', () =>
            serveEmbeddedAsset(hxWsJs, 'application/javascript; charset=utf-8')
        )
        .get('/assets/alpine.min.js', () =>
            serveEmbeddedAsset(alpineJs, 'application/javascript; charset=utf-8')
        )
        .use(authModule)
        .use(profileModule)
        .use(contactsModule)
        .use(chatModule);
}
