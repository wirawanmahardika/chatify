import { html } from '@elysiajs/html';
import alpineJs from 'alpinejs/dist/cdn.min.js' with { type: 'file' };
import { Elysia } from 'elysia';
import hxWsJs from 'htmx.org/dist/ext/hx-ws.min.js' with { type: 'file' };
import htmxJs from 'htmx.org/dist/htmx.min.js' with { type: 'file' };
import chatClientJs from '../public/js/chat-client.js' with { type: 'file' };
import e2eeJs from '../public/js/e2ee.js' with { type: 'file' };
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

const CSP_HEADER = [
    "default-src 'self'",
    "script-src 'self' 'unsafe-inline' 'unsafe-eval'",
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' ws: wss:",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
].join('; ');

export function createApp() {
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
            set.headers['Content-Security-Policy'] = CSP_HEADER;
        })
        .use(html())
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
