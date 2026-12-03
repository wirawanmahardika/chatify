import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { sessionPlugin } from '../../auth/session';
import { ChatServiceError } from '../errors';
import {
    distributeRoomKeysSchema,
    resetIdentityKeysSchema,
    roomParamsSchema,
    saveIdentityKeysSchema,
} from '../model';
import { e2eeService } from '../services/e2ee.service';

export const e2eeRoutes = new Elysia()
    .use(sessionPlugin)
    .get('/e2ee/me', async ({ set, user }) => {
        if (!user) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }
        return e2eeService.getMyKeyInfo(user.id);
    })
    .get('/e2ee/backup', async ({ set, user }) => {
        if (!user) {
            set.status = 401;
            return { error: 'Silakan masuk terlebih dahulu' };
        }
        const encryptedPrivateKey = await e2eeService.getBackup(user.id);
        return { encryptedPrivateKey };
    })
    .post(
        '/e2ee/keys',
        async ({ body, set, user }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                await e2eeService.saveIdentityKeys(user.id, body);
                return { ok: true };
            } catch (error) {
                logger.error('Gagal menyimpan kunci E2EE', {
                    module: 'chat',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Gagal menyimpan kunci enkripsi' };
            }
        },
        {
            body: saveIdentityKeysSchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return { error: error.message || 'Kunci enkripsi tidak valid' };
                }
            },
        }
    )
    .post(
        '/e2ee/reset',
        async ({ body, set, user }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                const rotatedRooms = await e2eeService.resetIdentityKeys(user.id, body);
                return { ok: true, rotatedRooms };
            } catch (error) {
                logger.error('Gagal mereset kunci E2EE', {
                    module: 'chat',
                    userId: user.id,
                    error,
                });
                set.status = 500;
                return { error: 'Gagal mereset kunci enkripsi' };
            }
        },
        {
            body: resetIdentityKeysSchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return { error: error.message || 'Kunci publik baru tidak valid' };
                }
            },
        }
    )
    .get(
        '/e2ee/room/:roomId',
        async ({ params: { roomId }, set, user }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                return await e2eeService.getRoomKeyBundle(roomId, user.id);
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal mengambil kunci ruang E2EE', {
                    module: 'chat',
                    userId: user.id,
                    roomId,
                    error,
                });
                set.status = 500;
                return { error: 'Gagal mengambil kunci ruang obrolan' };
            }
        },
        { params: roomParamsSchema }
    )
    .post(
        '/e2ee/room/:roomId/keys',
        async ({ params: { roomId }, body, set, user }) => {
            if (!user) {
                set.status = 401;
                return { error: 'Silakan masuk terlebih dahulu' };
            }
            try {
                const count = await e2eeService.distributeRoomKeys(roomId, user.id, body);
                return { ok: true, count };
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return { error: error.message };
                }
                logger.error('Gagal mendistribusikan kunci ruang E2EE', {
                    module: 'chat',
                    userId: user.id,
                    roomId,
                    error,
                });
                set.status = 500;
                return { error: 'Gagal mendistribusikan kunci ruang obrolan' };
            }
        },
        {
            params: roomParamsSchema,
            body: distributeRoomKeysSchema,
            error({ code, error, set }) {
                if (code === 'VALIDATION') {
                    set.status = 422;
                    return { error: error.message || 'Data kunci ruang tidak valid' };
                }
            },
        }
    );
