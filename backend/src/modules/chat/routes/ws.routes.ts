import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import {
    wsMessageRateLimiter,
    wsReadRateLimiter,
    wsTypingRateLimiter,
} from '../../../infra/rateLimit';
import { sessionPlugin, verifyWsToken } from '../../auth/session';
import { ChatServiceError } from '../errors';
import { type WsServerEvent, wsConnectQuerySchema, wsIncomingMessageSchema } from '../model';
import {
    broadcastNewMessage,
    broadcastReadReceipts,
    broadcastRoomEvent,
    registerSocket,
    states,
    subscribeSocketToRoom,
    unregisterSocket,
} from '../presence';
import { messageService } from '../services/message.service';
import { roomService } from '../services/room.service';
import { isAllowedWsOrigin } from '../wsSecurity';

function sendWsJson(ws: { send: (data: string) => unknown }, event: WsServerEvent) {
    try {
        ws.send(JSON.stringify(event));
    } catch {
        // Abaikan jika socket sudah tertutup
    }
}

export const wsRoutes = new Elysia()
    .use(sessionPlugin)
    .onBeforeHandle(({ request, query, user, sessionId }) => {
        if (!isAllowedWsOrigin(request)) {
            logger.warn('Koneksi WebSocket ditolak: Origin tidak diizinkan', {
                module: 'chat',
                origin: request.headers.get('origin') ?? 'missing',
            });
            return new Response(JSON.stringify({ error: 'Origin WebSocket tidak diizinkan' }), {
                status: 403,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        if (!user || !sessionId) {
            logger.warn('Koneksi WebSocket ditolak: sesi tidak valid', {
                module: 'chat',
            });
            return new Response(JSON.stringify({ error: 'Autentikasi diperlukan' }), {
                status: 401,
                headers: { 'Content-Type': 'application/json' },
            });
        }

        const parsedQuery = wsConnectQuerySchema.safeParse(query);
        if (!parsedQuery.success || !verifyWsToken(parsedQuery.data.token, sessionId, user.id)) {
            logger.warn('Koneksi WebSocket ditolak: token tidak valid atau kedaluwarsa', {
                module: 'chat',
                userId: user.id,
            });
            return new Response(JSON.stringify({ error: 'Token WebSocket tidak valid' }), {
                status: 403,
                headers: { 'Content-Type': 'application/json' },
            });
        }
    })
    .ws('/ws', {
        async open(ws) {
            const user = ws.data.user;
            const sessionId = ws.data.sessionId;
            if (!user || !sessionId) {
                ws.close();
                return;
            }

            const userRooms = await roomService.getUserRooms(user.id);
            const subscribedRooms = new Set(userRooms.map((room) => room.id));

            registerSocket(ws.id, {
                ws,
                user,
                sessionId,
                subscribedRooms,
            });
        },
        async message(ws, data) {
            const clientState = states.get(ws.id);
            if (!clientState) return;

            const rawPayload =
                typeof data === 'string'
                    ? (() => {
                          try {
                              return JSON.parse(data);
                          } catch {
                              return null;
                          }
                      })()
                    : data;

            const parsed = wsIncomingMessageSchema.safeParse(rawPayload);
            if (!parsed.success) {
                logger.warn('Payload WebSocket tidak valid', {
                    module: 'chat',
                    userId: clientState.user.id,
                });
                return;
            }

            const payload = parsed.data;
            const user = clientState.user;

            switch (payload.type) {
                case 'ping': {
                    sendWsJson(ws, { type: 'pong', serverTime: Date.now() });
                    break;
                }
                case 'message:send': {
                    const { roomId, content, replyToId, clientTempId } = payload;

                    const limit = wsMessageRateLimiter.check(user.id);
                    if (!limit.allowed) {
                        logger.warn('Batas kirim pesan WebSocket terlampaui', {
                            module: 'chat',
                            userId: user.id,
                            roomId,
                        });
                        sendWsJson(ws, {
                            type: 'message:error',
                            roomId,
                            clientTempId,
                            error: `Terlalu cepat mengirim pesan. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                        });
                        return;
                    }

                    const canSend = await messageService.canSendMessageInRoom(user.id, roomId);
                    if (!canSend) {
                        logger.warn('Pesan ditolak: bukan anggota atau pengguna diblokir', {
                            module: 'chat',
                            userId: user.id,
                            roomId,
                        });
                        sendWsJson(ws, {
                            type: 'message:error',
                            roomId,
                            clientTempId,
                            error: 'Anda tidak memiliki izin mengirim pesan di ruang ini',
                        });
                        return;
                    }

                    if (!clientState.subscribedRooms.has(roomId)) {
                        subscribeSocketToRoom(ws.id, roomId);
                    }

                    try {
                        const created = await messageService.createMessage({
                            roomId,
                            userId: user.id,
                            content,
                            replyToId,
                        });

                        const hydrated = await messageService.getChatMessageById(created.id);
                        if (hydrated) {
                            broadcastNewMessage(hydrated, {
                                senderId: user.id,
                                clientTempId,
                            });
                        }
                    } catch (error) {
                        if (error instanceof ChatServiceError) {
                            logger.warn('Pesan gagal dibuat', {
                                module: 'chat',
                                userId: user.id,
                                roomId,
                                reason: error.message,
                            });
                            sendWsJson(ws, {
                                type: 'message:error',
                                roomId,
                                clientTempId,
                                error: error.message,
                            });
                            return;
                        }
                        logger.error('Kesalahan saat menyimpan pesan WS', {
                            module: 'chat',
                            userId: user.id,
                            roomId,
                            error,
                        });
                        sendWsJson(ws, {
                            type: 'message:error',
                            roomId,
                            clientTempId,
                            error: 'Gagal mengirim pesan, silakan coba lagi',
                        });
                    }
                    break;
                }
                case 'typing:update': {
                    const typingLimit = wsTypingRateLimiter.check(user.id);
                    if (!typingLimit.allowed) {
                        logger.warn('Batas event typing WebSocket terlampaui', {
                            module: 'chat',
                            userId: user.id,
                            roomId: payload.roomId,
                        });
                        return;
                    }

                    const { roomId, isTyping } = payload;
                    const canSend = await messageService.canSendMessageInRoom(user.id, roomId);
                    if (!canSend) return;

                    broadcastRoomEvent(roomId, {
                        type: 'typing:update',
                        roomId,
                        userId: user.id,
                        username: user.username,
                        displayName: user.displayName ?? null,
                        isTyping,
                    });
                    break;
                }
                case 'room:read': {
                    const readLimit = wsReadRateLimiter.check(user.id);
                    if (!readLimit.allowed) {
                        logger.warn('Batas event room:read WebSocket terlampaui', {
                            module: 'chat',
                            userId: user.id,
                            roomId: payload.roomId,
                        });
                        return;
                    }

                    const { roomId } = payload;
                    const isMember = await roomService.isUserInRoom(user.id, roomId);
                    if (!isMember) return;

                    const previousStates = await roomService.getMemberReadStates(roomId);
                    const readAt = await roomService.markRoomAsRead(roomId, user.id);
                    await broadcastReadReceipts(roomId, user.id, previousStates, readAt);
                    break;
                }
            }
        },
        async close(ws) {
            await unregisterSocket(ws.id);
        },
    });
