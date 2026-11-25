import { Elysia } from 'elysia';
import { html } from '@elysiajs/html';
import { config } from './config';
import authModule from './modules/auth';
import chatModule from './modules/chat';
import styleCss from '../public/style.css' with { type: 'file' };
import chatPageJs from '../public/js/chat-page.js' with { type: 'file' };
import htmxJs from 'htmx.org/dist/htmx.min.js' with { type: 'file' };
import hxWsJs from 'htmx.org/dist/ext/hx-ws.min.js' with { type: 'file' };
import alpineJs from 'alpinejs/dist/cdn.min.js' with { type: 'file' };

function serveEmbeddedAsset(filePath: string, contentType: string) {
    return new Response(Bun.file(filePath), {
        headers: {
            'Content-Type': contentType,
        },
    });
}

export function createApp() {
    return new Elysia({
        cookie: {
            secrets: config.COOKIE_SECRET,
            sign: ['session'],
        },
    })
        .use(html())
        .get('/public/style.css', () =>
            serveEmbeddedAsset(styleCss, 'text/css; charset=utf-8')
        )
        .get('/public/js/chat-page.js', () =>
            serveEmbeddedAsset(chatPageJs, 'application/javascript; charset=utf-8')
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
        .use(chatModule);
}
