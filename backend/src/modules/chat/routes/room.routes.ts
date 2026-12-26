import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { createWsToken, sessionPlugin } from '../../auth/session';
import { contactService } from '../../contacts/service';
import { ChatServiceError } from '../errors';
import { directRoomBodySchema, roomParamsSchema, searchMessagesQuerySchema } from '../model';
import { broadcastReadReceipts, getOnlineUserIds } from '../presence';
import { messageService } from '../services/message.service';
import { roomService } from '../services/room.service';
import { ChatPage, ChatPanel, MessageSearchResults, MuteButtonPartial } from '../views';

export const roomRoutes = new Elysia()
    .use(sessionPlugin)
    .get('/', async ({ redirect, user, sessionId }) => {
        try {
            if (!user || !sessionId) return redirect('/auth/login');
            const onlineIds = getOnlineUserIds();
            const [userRooms, availableUsers] = await Promise.all([
                roomService.getUserRooms(user.id, onlineIds),
                contactService.getContacts(user.id),
            ]);
            const wsToken = createWsToken(sessionId, user.id);
            return ChatPage({
                user,
                userRooms,
                availableUsers,
                wsToken,
            });
        } catch (error) {
            logger.error('Gagal memuat halaman obrolan', { module: 'chat', error });
            return new Response('Terjadi kesalahan pada server', { status: 500 });
        }
    })
    .post(
        '/direct',
        async ({ body, redirect, user, set }) => {
            if (!user) return redirect('/auth/login');

            const { targetUserId } = body;
            if (!targetUserId || targetUserId === user.id) {
                return redirect('/');
            }

            try {
                await roomService.getOrCreateDirectRoom(user.id, targetUserId);
                return redirect('/');
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal membuka ruang obrolan langsung', {
                    module: 'chat',
                    userId: user.id,
                    error,
                });
                return new Response('Terjadi kesalahan pada server', { status: 500 });
            }
        },
        { body: directRoomBodySchema }
    )
    .get('/room/:roomId', async ({ params: { roomId }, set, user }) => {
        try {
            if (!user) {
                set.headers['HX-Redirect'] = '/auth/login';
                return '';
            }

            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                logger.warn('Akses ditolak ke ruang obrolan', {
                    module: 'chat',
                    userId: user.id,
                    roomId,
                });
                set.status = 403;
                set.headers['HX-Redirect'] = '/';
                return '';
            }

            const previousStates = await roomService.getMemberReadStates(roomId);
            const readAt = await roomService.markRoomAsRead(roomId, user.id);
            await broadcastReadReceipts(roomId, user.id, previousStates, readAt);

            const [initialMessages, roomInfo, role] = await Promise.all([
                messageService.getChatMessages(roomId, { limit: 20 }),
                roomService.getRoomAndOpponent(roomId, user.id, getOnlineUserIds()),
                roomService.getMemberRole(roomId, user.id),
            ]);

            const canModerate =
                roomInfo?.type === 'group' && (role === 'owner' || role === 'admin');

            return ChatPanel({
                messages: initialMessages,
                currentUserId: user.id,
                canModerate,
                room: {
                    id: roomInfo?.id || roomId,
                    name: roomInfo?.name || '',
                    type: roomInfo?.type || 'direct',
                    opponentId: roomInfo?.opponentId || '',
                    opponentName: roomInfo?.opponentName || '',
                    opponentAvatarUrl: roomInfo?.opponentAvatarUrl ?? null,
                    opponentLastSeenAt: roomInfo?.opponentLastSeenAt ?? null,
                    isOpponentOnline: roomInfo?.isOpponentOnline || false,
                    memberCount: roomInfo?.memberCount || 2,
                    isMuted: roomInfo?.isMuted || false,
                    readUpTo: roomInfo?.readUpTo ?? null,
                },
            });
        } catch (error) {
            logger.error('Gagal memuat ruang obrolan', { module: 'chat', roomId, error });
            return new Response('Terjadi kesalahan pada server', { status: 500 });
        }
    })
    .post(
        '/room/:roomId/read',
        async ({ params: { roomId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                set.status = 403;
                return '';
            }
            const previousStates = await roomService.getMemberReadStates(roomId);
            const readAt = await roomService.markRoomAsRead(roomId, user.id);
            await broadcastReadReceipts(roomId, user.id, previousStates, readAt);
            return new Response(null, { status: 204 });
        },
        { params: roomParamsSchema }
    )
    .post(
        '/room/:roomId/mute',
        async ({ params: { roomId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                set.status = 403;
                return 'Akses ditolak';
            }
            const currentlyMuted = await roomService.isRoomMuted(roomId, user.id);
            const nextMuted = !currentlyMuted;
            await roomService.setRoomMuted(roomId, user.id, nextMuted);
            return MuteButtonPartial({ roomId, isMuted: nextMuted, includeOob: true });
        },
        { params: roomParamsSchema }
    )
    .get(
        '/room/:roomId/search',
        async ({ params: { roomId }, query: { q }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            const isMember = await roomService.isUserInRoom(user.id, roomId);
            if (!isMember) {
                set.status = 403;
                return 'Akses ditolak';
            }
            const results = await messageService.searchMessages(roomId, q);
            return MessageSearchResults({ query: q, results });
        },
        { params: roomParamsSchema, query: searchMessagesQuerySchema }
    );
