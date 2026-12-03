import { basename, extname } from 'node:path';
import { Elysia } from 'elysia';
import { logger } from '../../../shared/logger';
import { uploadRateLimiter } from '../../../shared/rateLimit';
import { storage } from '../../../shared/storage';
import { ModalAlert } from '../../../shared/components/modal-alert';
import { ChatServiceError } from '../errors';
import { contactService } from '../services/contact.service';
import { messageService } from '../services/message.service';
import { computeReadUpTo, roomService } from '../services/room.service';
import {
    createGroupBodySchema,
    directRoomBodySchema,
    editMessageBodySchema,
    groupMemberBodySchema,
    groupMemberParamsSchema,
    messageParamsSchema,
    messagesQuerySchema,
    reactionBodySchema,
    roomParamsSchema,
    searchMessagesQuerySchema,
    uploadFilenameParamsSchema,
    type MessageType,
} from '../model';
import {
    ChatPage,
    ChatPanel,
    Chats,
    EditMessageForm,
    GroupMembersModalContent,
    MessageItem,
    MessageSearchResults,
    MuteButtonPartial,
} from '../views';
import {
    broadcastMessageUpdated,
    broadcastNewMessage,
    broadcastReadReceipts,
    getOnlineUserIds,
} from '../presence';
import { chatSessionPlugin } from '../session';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const INLINE_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

const ALLOWED_UPLOAD_MIME: Record<string, { ext: string; type: MessageType }> = {
    'image/jpeg': { ext: 'jpg', type: 'image' },
    'image/png': { ext: 'png', type: 'image' },
    'image/gif': { ext: 'gif', type: 'image' },
    'image/webp': { ext: 'webp', type: 'image' },
    'application/pdf': { ext: 'pdf', type: 'file' },
    'text/plain': { ext: 'txt', type: 'file' },
    'application/zip': { ext: 'zip', type: 'file' },
    'application/x-zip-compressed': { ext: 'zip', type: 'file' },
};

async function getViewerMessageContext(roomId: string, userId: string, messageCreatedAt: Date) {
    const [roomType, role, readStates] = await Promise.all([
        roomService.getRoomType(roomId),
        roomService.getMemberRole(roomId, userId),
        roomService.getMemberReadStates(roomId),
    ]);
    const canModerate = roomType === 'group' && (role === 'owner' || role === 'admin');
    const readUpTo = computeReadUpTo(readStates, userId);
    const isRead = readUpTo !== null && messageCreatedAt.getTime() <= readUpTo.getTime();
    return { canModerate, isRead };
}

export const roomRoutes = new Elysia()
    .use(chatSessionPlugin)
    .get('/', async ({ redirect, user }) => {
        try {
            if (!user) return redirect('/auth/login');
            const onlineIds = getOnlineUserIds();
            const [userRooms, availableUsers] = await Promise.all([
                roomService.getUserRooms(user.id, onlineIds),
                contactService.getContacts(user.id),
            ]);
            return ChatPage({
                user,
                userRooms,
                availableUsers,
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
        {
            body: directRoomBodySchema,
        }
    )
    .post(
        '/group',
        async ({ body, redirect, user, set }) => {
            if (!user) return redirect('/auth/login');

            try {
                const rawMembers = body.memberIds;
                const memberIds = Array.isArray(rawMembers)
                    ? rawMembers
                    : rawMembers
                      ? [rawMembers]
                      : [];
                await roomService.createGroupRoom(user.id, body.name, memberIds);
                return redirect('/');
            } catch (error) {
                logger.error('Gagal membuat grup baru', { module: 'chat', userId: user.id, error });
                set.status = 500;
                return 'Terjadi kesalahan saat membuat grup';
            }
        },
        {
            body: createGroupBodySchema,
        }
    )
    .get(
        '/group/:roomId/members',
        async ({ params: { roomId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const [details, contacts] = await Promise.all([
                    roomService.getGroupDetails(roomId, user.id),
                    contactService.getContacts(user.id),
                ]);
                const existingIds = new Set(details.members.map((m) => m.userId));
                const addableContacts = contacts.filter((c) => !existingIds.has(c.id));

                return GroupMembersModalContent({
                    roomId,
                    roomName: details.room.name || 'Grup',
                    members: details.members,
                    currentUserId: user.id,
                    currentUserRole: details.currentUserRole,
                    addableContacts,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal memuat anggota grup', { module: 'chat', roomId, error });
                set.status = 500;
                return ModalAlert({ status: 'error', msg: 'Terjadi kesalahan pada server' });
            }
        },
        { params: roomParamsSchema }
    )
    .post(
        '/group/:roomId/members',
        async ({ params: { roomId }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                await roomService.addGroupMember(roomId, user.id, body.userId);
                set.headers['HX-Refresh'] = 'true';
                return ModalAlert({ status: 'success', msg: 'Anggota berhasil ditambahkan' });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal menambah anggota grup', { module: 'chat', roomId, error });
                set.status = 500;
                return ModalAlert({ status: 'error', msg: 'Terjadi kesalahan pada server' });
            }
        },
        { params: roomParamsSchema, body: groupMemberBodySchema }
    )
    .delete(
        '/group/:roomId/members/:userId',
        async ({ params: { roomId, userId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                await roomService.removeGroupMember(roomId, user.id, userId);
                set.headers['HX-Refresh'] = 'true';
                return new Response(null, { status: 200 });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return ModalAlert({ status: 'error', msg: error.message });
                }
                logger.error('Gagal mengeluarkan anggota grup', { module: 'chat', roomId, error });
                set.status = 500;
                return new Response('Terjadi kesalahan pada server', { status: 500 });
            }
        },
        { params: groupMemberParamsSchema }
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
    )
    .post(
        '/room/:roomId/upload',
        async ({ params: { roomId }, request, user, set }) => {
            if (!user) {
                set.status = 401;
                return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
            }

            const limit = uploadRateLimiter.check(user.id);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return ModalAlert({
                    status: 'error',
                    msg: `Terlalu banyak unggahan. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                });
            }

            const canSend = await messageService.canSendMessageInRoom(user.id, roomId);
            if (!canSend) {
                set.status = 403;
                return ModalAlert({
                    status: 'error',
                    msg: 'Anda tidak memiliki izin mengirim lampiran di ruang ini',
                });
            }

            try {
                const formData = await request.formData();
                const file = formData.get('file');
                if (!(file instanceof File)) {
                    set.status = 400;
                    return ModalAlert({ status: 'error', msg: 'File wajib dipilih' });
                }

                if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
                    set.status = 400;
                    return ModalAlert({
                        status: 'error',
                        msg: 'Ukuran file maksimal 5 MB',
                    });
                }

                const normalizedMime = file.type.split(';')[0]?.trim().toLowerCase() || '';
                const mimeRule = ALLOWED_UPLOAD_MIME[normalizedMime];
                if (!mimeRule) {
                    set.status = 400;
                    return ModalAlert({
                        status: 'error',
                        msg: 'Format file tidak didukung (gunakan JPG, PNG, GIF, WEBP, PDF, TXT, atau ZIP)',
                    });
                }

                const storedFilename = `${crypto.randomUUID()}.${mimeRule.ext}`;
                await storage.upload(`uploads/${storedFilename}`, file);

                const safeOriginalName =
                    file.name.replace(/[^\w.\-\s]/g, '_').slice(0, 100) || storedFilename;
                const attachmentUrl = `/uploads/${storedFilename}`;

                const created = await messageService.createMessage({
                    roomId,
                    userId: user.id,
                    type: mimeRule.type,
                    content: safeOriginalName,
                    attachmentUrl,
                    attachmentName: safeOriginalName,
                });

                const hydrated = await messageService.getChatMessageById(created.id);
                if (hydrated) {
                    await broadcastNewMessage(hydrated);
                }

                return new Response(null, { status: 204 });
            } catch (error) {
                logger.error('Gagal mengunggah file', { module: 'chat', roomId, error });
                set.status = 500;
                return ModalAlert({ status: 'error', msg: 'Gagal mengunggah file' });
            }
        },
        { params: roomParamsSchema }
    )
    .get(
        '/uploads/:filename',
        async ({ params: { filename }, user, set }) => {
            if (!user) {
                set.status = 401;
                return 'Silakan masuk terlebih dahulu';
            }

            const attachmentUrl = `/uploads/${filename}`;
            const allowed = await messageService.canAccessUpload(user.id, attachmentUrl);
            if (!allowed) {
                set.status = 403;
                return 'Akses ditolak';
            }

            const safeName = basename(filename);
            const response = await storage.getResponse(`uploads/${safeName}`);
            if (!response) {
                set.status = 404;
                return 'File tidak ditemukan';
            }

            const headers = new Headers(response.headers);
            headers.set('X-Content-Type-Options', 'nosniff');
            if (!INLINE_IMAGE_EXTS.has(extname(safeName).toLowerCase())) {
                headers.set('Content-Disposition', `attachment; filename="${safeName}"`);
            }
            return new Response(response.body, {
                status: response.status,
                headers,
            });
        },
        { params: uploadFilenameParamsSchema }
    )
    .get(
        '/messages/:roomId',
        async ({ params: { roomId }, query: { beforeId }, set, user }) => {
            try {
                if (!user) {
                    set.headers['HX-Redirect'] = '/auth/login';
                    return '';
                }

                const isMember = await roomService.isUserInRoom(user.id, roomId);
                if (!isMember) {
                    logger.warn('Percobaan akses riwayat pesan tanpa otorisasi', {
                        module: 'chat',
                        userId: user.id,
                        roomId,
                    });
                    set.status = 403;
                    return 'Akses ditolak';
                }

                if (!beforeId) {
                    set.headers['HX-Retarget'] = '#message-loader-btn';
                    set.headers['HX-Reswap'] = 'innerHTML';
                    return 'Tidak ada lagi pesan';
                }

                const [msgs, roomType, role, readStates] = await Promise.all([
                    messageService.getChatMessages(roomId, { limit: 20, beforeId }),
                    roomService.getRoomType(roomId),
                    roomService.getMemberRole(roomId, user.id),
                    roomService.getMemberReadStates(roomId),
                ]);

                if (msgs.length <= 0) {
                    set.headers['HX-Retarget'] = '#message-loader-btn';
                    set.headers['HX-Reswap'] = 'innerHTML';
                    return 'Tidak ada lagi pesan';
                }

                const canModerate = roomType === 'group' && (role === 'owner' || role === 'admin');
                const readUpTo = computeReadUpTo(readStates, user.id);
                return Chats(user.id, msgs, { canModerate, readUpTo });
            } catch (error) {
                logger.error('Gagal memuat pesan sebelumnya', { module: 'chat', roomId, error });
                return new Response('Terjadi kesalahan pada server', { status: 500 });
            }
        },
        {
            params: roomParamsSchema,
            query: messagesQuerySchema,
        }
    )
    .get(
        '/message/:messageId',
        async ({ params: { messageId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const message = await messageService.getMessageForMember(messageId, user.id);
                const ctx = await getViewerMessageContext(
                    message.roomId,
                    user.id,
                    message.createdAt
                );
                return MessageItem({
                    message,
                    currentUserId: user.id,
                    canModerate: ctx.canModerate,
                    isRead: message.userId === user.id && ctx.isRead,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal memuat pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema }
    )
    .get(
        '/message/:messageId/edit',
        async ({ params: { messageId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const message = await messageService.getMessageForMember(messageId, user.id);
                if (message.userId !== user.id || message.deletedAt || message.type !== 'text') {
                    set.status = 403;
                    return 'Anda tidak memiliki izin mengedit pesan ini';
                }
                return EditMessageForm({ message });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal memuat form edit pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema }
    )
    .patch(
        '/message/:messageId',
        async ({ params: { messageId }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const updated = await messageService.editMessage(messageId, user.id, body.content);
                await broadcastMessageUpdated(updated, user.id);

                const ctx = await getViewerMessageContext(
                    updated.roomId,
                    user.id,
                    updated.createdAt
                );
                return MessageItem({
                    message: updated,
                    currentUserId: user.id,
                    canModerate: ctx.canModerate,
                    isRead: ctx.isRead,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal mengedit pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema, body: editMessageBodySchema }
    )
    .delete(
        '/message/:messageId',
        async ({ params: { messageId }, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const deleted = await messageService.deleteMessage(messageId, user.id);
                await broadcastMessageUpdated(deleted, user.id);

                const ctx = await getViewerMessageContext(
                    deleted.roomId,
                    user.id,
                    deleted.createdAt
                );
                return MessageItem({
                    message: deleted,
                    currentUserId: user.id,
                    canModerate: ctx.canModerate,
                    isRead: false,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal menghapus pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema }
    )
    .post(
        '/message/:messageId/react',
        async ({ params: { messageId }, body, user, set }) => {
            if (!user) {
                set.status = 401;
                return '';
            }
            try {
                const updated = await messageService.toggleReaction(
                    messageId,
                    user.id,
                    body.emoji
                );
                await broadcastMessageUpdated(updated, user.id);

                const ctx = await getViewerMessageContext(
                    updated.roomId,
                    user.id,
                    updated.createdAt
                );
                return MessageItem({
                    message: updated,
                    currentUserId: user.id,
                    canModerate: ctx.canModerate,
                    isRead: updated.userId === user.id && ctx.isRead,
                });
            } catch (error) {
                if (error instanceof ChatServiceError) {
                    set.status = error.status;
                    return error.message;
                }
                logger.error('Gagal memberi reaksi pesan', { module: 'chat', messageId, error });
                set.status = 500;
                return 'Terjadi kesalahan pada server';
            }
        },
        { params: messageParamsSchema, body: reactionBodySchema }
    );
