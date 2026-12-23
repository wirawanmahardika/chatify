import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { Elysia } from 'elysia';
import { config } from '../../config';
import { authService } from './service';

export const WS_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const WS_TOKEN_DOMAIN = 'chatify:ws-token:v1';

function computeWsTokenSignature(
    sessionId: string,
    userId: string,
    expiresAtMs: number,
    nonce: string,
    secret: string
): Buffer {
    return createHmac('sha256', secret)
        .update(`${WS_TOKEN_DOMAIN}:${sessionId}:${userId}:${expiresAtMs}:${nonce}`)
        .digest();
}

export function createWsToken(
    sessionId: string,
    userId: string,
    options?: { ttlMs?: number; nowMs?: number; secret?: string }
): string {
    const nowMs = options?.nowMs ?? Date.now();
    const ttlMs = options?.ttlMs ?? WS_TOKEN_TTL_MS;
    const secret = options?.secret ?? config.COOKIE_SECRET;
    const expiresAtMs = nowMs + ttlMs;
    const nonce = randomBytes(16).toString('hex');
    const signature = computeWsTokenSignature(
        sessionId,
        userId,
        expiresAtMs,
        nonce,
        secret
    ).toString('hex');
    return `${expiresAtMs}.${nonce}.${signature}`;
}

export function verifyWsToken(
    token: string,
    sessionId: string,
    userId: string,
    options?: { nowMs?: number; secret?: string }
): boolean {
    const parts = token.split('.');
    if (parts.length !== 3) return false;

    const [expiresAtStr, nonce, signatureHex] = parts;
    if (!expiresAtStr || !nonce || !signatureHex) return false;
    if (
        !/^\d+$/.test(expiresAtStr) ||
        !/^[a-f0-9]{32}$/.test(nonce) ||
        !/^[a-f0-9]{64}$/.test(signatureHex)
    ) {
        return false;
    }

    const expiresAtMs = Number(expiresAtStr);
    const nowMs = options?.nowMs ?? Date.now();
    if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs < nowMs) {
        return false;
    }

    const secret = options?.secret ?? config.COOKIE_SECRET;
    const expectedSig = computeWsTokenSignature(sessionId, userId, expiresAtMs, nonce, secret);
    const providedSig = Buffer.from(signatureHex, 'hex');
    if (providedSig.length !== expectedSig.length) return false;

    return timingSafeEqual(providedSig, expectedSig);
}

export const WS_TOKEN_TTL_MS = 12 * 60 * 60 * 1000;
const WS_TOKEN_DOMAIN = 'chatify:ws-token:v1';

function computeWsTokenSignature(
    sessionId: string,
    userId: string,
    expiresAtMs: number,
    nonce: string,
    secret: string
): Buffer {
    return createHmac('sha256', secret)
        .update(`${WS_TOKEN_DOMAIN}:${sessionId}:${userId}:${expiresAtMs}:${nonce}`)
        .digest();
}

export function createWsToken(
    sessionId: string,
    userId: string,
    options?: { ttlMs?: number; nowMs?: number; secret?: string }
): string {
    const nowMs = options?.nowMs ?? Date.now();
    const ttlMs = options?.ttlMs ?? WS_TOKEN_TTL_MS;
    const secret = options?.secret ?? config.COOKIE_SECRET;
    const expiresAtMs = nowMs + ttlMs;
    const nonce = randomBytes(16).toString('hex');
    const signature = computeWsTokenSignature(sessionId, userId, expiresAtMs, nonce, secret).toString(
        'hex'
    );
    return `${expiresAtMs}.${nonce}.${signature}`;
}

export function verifyWsToken(
    token: string,
    sessionId: string,
    userId: string,
    options?: { nowMs?: number; secret?: string }
): boolean {
    const parts = token.split('.');
    if (parts.length !== 3) return false;

    const [expiresAtStr, nonce, signatureHex] = parts;
    if (!expiresAtStr || !nonce || !signatureHex) return false;
    if (!/^\d+$/.test(expiresAtStr) || !/^[a-f0-9]{32}$/.test(nonce) || !/^[a-f0-9]{64}$/.test(signatureHex)) {
        return false;
    }

    const expiresAtMs = Number(expiresAtStr);
    const nowMs = options?.nowMs ?? Date.now();
    if (!Number.isSafeInteger(expiresAtMs) || expiresAtMs < nowMs) {
        return false;
    }

    const secret = options?.secret ?? config.COOKIE_SECRET;
    const expectedSig = computeWsTokenSignature(sessionId, userId, expiresAtMs, nonce, secret);
    const providedSig = Buffer.from(signatureHex, 'hex');
    if (providedSig.length !== expectedSig.length) return false;

    return timingSafeEqual(providedSig, expectedSig);
}

export const sessionPlugin = new Elysia({ name: 'auth-session' }).resolve(
    { as: 'scoped' },
    async ({ cookie: { session } }) => {
        if (!session.value) {
            session.remove();
            return { user: null, sessionId: null };
        }
        const sessionId = session.value as string;
        const user = await authService.validateSession(sessionId);
        if (!user) {
            session.remove();
            return { user: null, sessionId: null };
        }
        return { user, sessionId };
    }
);
