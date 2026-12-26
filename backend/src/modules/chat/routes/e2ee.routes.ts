import { Elysia } from 'elysia';
import { e2eeRateLimiter } from '../../../infra/rateLimit';
import { requireAuthPlugin } from '../../auth/session';
import {
    distributeRoomKeysSchema,
    resetIdentityKeysSchema,
    roomParamsSchema,
    saveIdentityKeysSchema,
} from '../model';
import { e2eeService } from '../services/e2ee.service';

export const e2eeRoutes = new Elysia({ prefix: '/api/e2ee' })
    .use(requireAuthPlugin)
    .get('/me', async ({ user }) => e2eeService.getMyKeyInfo(user.id))
    .get('/backup', async ({ user }) => {
        const encryptedPrivateKey = await e2eeService.getBackup(user.id);
        return { encryptedPrivateKey };
    })
    .post(
        '/keys',
        async ({ body, set, user }) => {
            const limit = e2eeRateLimiter.check(`keys:${user.id}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak permintaan E2EE. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }
            await e2eeService.saveIdentityKeys(user.id, body);
            return { ok: true };
        },
        { body: saveIdentityKeysSchema }
    )
    .post(
        '/reset',
        async ({ body, set, user }) => {
            const limit = e2eeRateLimiter.check(`reset:${user.id}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak permintaan reset kunci. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }
            const rotatedRooms = await e2eeService.resetIdentityKeys(user.id, body);
            return { ok: true, rotatedRooms };
        },
        { body: resetIdentityKeysSchema }
    )
    .get(
        '/rooms/:roomId',
        async ({ params: { roomId }, user }) => e2eeService.getRoomKeyBundle(roomId, user.id),
        { params: roomParamsSchema }
    )
    .post(
        '/rooms/:roomId/keys',
        async ({ params: { roomId }, body, set, user }) => {
            const limit = e2eeRateLimiter.check(`distribute:${user.id}`);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak permintaan distribusi kunci. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }
            const { count, conflict } = await e2eeService.distributeRoomKeys(roomId, user.id, body);
            return { ok: true, count, conflict };
        },
        {
            params: roomParamsSchema,
            body: distributeRoomKeysSchema,
        }
    );
