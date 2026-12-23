import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { wsMessageRateLimiter } from '../../../infra/rateLimit';
import { sessionPlugin, verifyWsToken } from '../../auth/session';
import { profileService } from '../../profile/service';
import { ChatServiceError } from '../errors';
import { wsConnectQuerySchema, wsIncomingMessageSchema } from '../model';
import { broadcastNewMessage, onlineUsers, states } from '../presence';
import { messageService } from '../services/message.service';
import { roomService } from '../services/room.service';
import { PresencePartial, TypingPartial } from '../views';
import { isAllowedWsOrigin } from '../wsSecurity';

export const wsRoutes = new Elysia()
    .use(sessionPlugin)
    .onBeforeHandle(({ request, query, user, sessionId }) => {
        if (!isAllowedWsOrigin(request)) {
            logger.warn('Koneksi WebSocket ditolak: Origin tidak diizinkan', {
                module: 'chat',
                origin: request.headers.get('origin') ?? 'missing',
            });
            return new Response('Origin WebSocket tidak diizinkan', { status: 403 });
        }

        if (!user || !sessionId) {
            logger.warn('Koneksi WebSocket ditolak: sesi tidak valid', {
                module: 'chat',
            });
            return new Response('Autentikasi diperlukan', { status: 401 });
        }

        const parsedQuery = wsConnectQuerySchema.safeParse(query);
        if (!parsedQuery.success || !verifyWsToken(parsedQuery.data.token, sessionId, user.id)) {
            logger.warn('Koneksi WebSocket ditolak: token tidak valid atau kedaluwarsa', {
                module: 'chat',
                userId: user.id,
            });
            return new Response('Token WebSocket tidak valid', { status: 403 });
        }
    })
    .ws('/ws', {
        async open(ws) {
            const user = ws.data.user;
            if (!user) {
                ws.close();
                return;
            }

            const userRooms = await roomService.getUserRooms(user.id);
            const subscribedRooms = new Set<string>();
            for (const room of userRooms) {
                ws.subscribe(room.id);
                subscribedRooms.add(room.id);
            }

            states.set(ws.id, {
                ws,
                user,
                subscribedRooms,
            });

            const sockets = onlineUsers.get(user.id) ?? new Set<string>();
            const wasOffline = sockets.size === 0;
            sockets.add(ws.id);
            onlineUsers.set(user.id, sockets);

            if (wasOffline) {
                const html = await PresencePartial(user.id, true);
                for (const roomId of subscribedRooms) {
                    ws.publish(roomId, html);
                }
            }
        },
        async message(ws, data) {
            const clientState = states.get(ws.id);
            if (!clientState) return;

            const parsed = wsIncomingMessageSchema.safeParse(data);
            if (!parsed.success) {
                logger.warn('Payload WebSocket tidak valid', {
                    module: 'chat',
                    userId: clientState.user.id,
                });
                return;
            }

            const payload = parsed.data;
            switch (payload.type) {
                case 'chatting': {
                    const { roomId, message, replyToId } = payload;
                    const user = clientState.user;

                    const limit = wsMessageRateLimiter.check(user.id);
                    if (!limit.allowed) {
                        logger.warn('Batas kirim pesan WebSocket terlampaui', {
                            module: 'chat',
                            userId: user.id,
                            roomId,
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
                        return;
                    }

                    if (!clientState.subscribedRooms.has(roomId)) {
                        ws.subscribe(roomId);
                        clientState.subscribedRooms.add(roomId);
                    }

                    try {
                        const created = await messageService.createMessage({
                            roomId,
                            userId: user.id,
                            content: message,
                            replyToId,
                        });

                        const hydrated = await messageService.getChatMessageById(created.id);
                        if (hydrated) {
                            await broadcastNewMessage(hydrated);
                        }
                    } catch (error) {
                        if (error instanceof ChatServiceError) {
                            logger.warn('Pesan gagal dibuat', {
                                module: 'chat',
                                userId: user.id,
                                roomId,
                                reason: error.message,
                            });
                            return;
                        }
                        logger.error('Kesalahan saat menyimpan pesan WS', {
                            module: 'chat',
                            userId: user.id,
                            roomId,
                            error,
                        });
                    }
                    break;
                }
                case 'typing': {
                    const { roomId, isTyping } = payload;
                    const user = clientState.user;

                    const canSend = await messageService.canSendMessageInRoom(user.id, roomId);
                    if (!canSend) return;

                    ws.publish(roomId, await TypingPartial(roomId, user.username, isTyping));
                    break;
                }
            }
        },
        async close(ws) {
            const clientState = states.get(ws.id);
            if (!clientState) return;

            const { user, subscribedRooms } = clientState;
            for (const roomId of subscribedRooms) {
                ws.unsubscribe(roomId);
            }
            states.delete(ws.id);

            const sockets = onlineUsers.get(user.id);
            if (!sockets) return;

            sockets.delete(ws.id);
            if (sockets.size === 0) {
                onlineUsers.delete(user.id);
                const lastSeenAt = await profileService
                    .updateLastSeen(user.id)
                    .catch(() => new Date());
                const html = await PresencePartial(user.id, false, lastSeenAt);
                for (const roomId of subscribedRooms) {
                    ws.publish(roomId, html);
                }
            }
        },
    });
