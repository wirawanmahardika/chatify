import { socketBus } from '../../infra/socketBus';
import type { User } from '../auth/model';
import { profileService } from '../profile/service';
import type { ChatMessage, WsServerEvent } from './model';
import { messageService } from './services/message.service';
import { computeReadUpTo, type MemberReadState } from './services/room.service';

export interface WSClientHandle {
    send: (data: string) => unknown;
    subscribe?: (topic: string) => unknown;
    unsubscribe?: (topic: string) => unknown;
    close?: (code?: number, reason?: string) => unknown;
}

export interface WSClientState {
    ws: WSClientHandle;
    user: User;
    sessionId: string;
    subscribedRooms: Set<string>;
}

const roomSockets = new Map<string, Set<string>>();
const sessionSockets = new Map<string, Set<string>>();
export const onlineUsers = new Map<string, Set<string>>();

function addToIndex(index: Map<string, Set<string>>, key: string, wsId: string): void {
    let set = index.get(key);
    if (!set) {
        set = new Set<string>();
        index.set(key, set);
    }
    set.add(wsId);
}

function removeFromIndex(index: Map<string, Set<string>>, key: string, wsId: string): void {
    const set = index.get(key);
    if (!set) return;
    set.delete(wsId);
    if (set.size === 0) {
        index.delete(key);
    }
}

function indexClientState(wsId: string, state: WSClientState): void {
    addToIndex(onlineUsers, state.user.id, wsId);
    addToIndex(sessionSockets, state.sessionId, wsId);
    for (const roomId of state.subscribedRooms) {
        addToIndex(roomSockets, roomId, wsId);
    }
}

function unindexClientState(wsId: string, state: WSClientState): void {
    removeFromIndex(onlineUsers, state.user.id, wsId);
    removeFromIndex(sessionSockets, state.sessionId, wsId);
    for (const roomId of state.subscribedRooms) {
        removeFromIndex(roomSockets, roomId, wsId);
    }
}

class ClientStateMap extends Map<string, WSClientState> {
    override set(wsId: string, state: WSClientState): this {
        const prev = super.get(wsId);
        if (prev) {
            unindexClientState(wsId, prev);
        }
        super.set(wsId, state);
        indexClientState(wsId, state);
        return this;
    }

    override delete(wsId: string): boolean {
        const prev = super.get(wsId);
        if (prev) {
            unindexClientState(wsId, prev);
        }
        return super.delete(wsId);
    }

    override clear(): void {
        roomSockets.clear();
        onlineUsers.clear();
        sessionSockets.clear();
        super.clear();
    }
}

export const states: Map<string, WSClientState> = new ClientStateMap();

export function registerSocket(wsId: string, state: WSClientState): void {
    const wasOffline = !onlineUsers.has(state.user.id);
    for (const roomId of state.subscribedRooms) {
        state.ws.subscribe?.(roomId);
    }
    states.set(wsId, state);
    if (wasOffline) {
        broadcastPresence(state.subscribedRooms, state.user.id, true, null);
    }
}

export async function unregisterSocket(wsId: string): Promise<void> {
    const client = states.get(wsId);
    if (!client) return;

    const subscribedRooms = Array.from(client.subscribedRooms);
    const userId = client.user.id;
    for (const roomId of subscribedRooms) {
        client.ws.unsubscribe?.(roomId);
    }
    states.delete(wsId);

    if (!onlineUsers.has(userId)) {
        const lastSeenAt = await profileService.updateLastSeen(userId).catch(() => new Date());
        broadcastPresence(subscribedRooms, userId, false, lastSeenAt);
    }
}

function sendEvent(ws: WSClientHandle, event: WsServerEvent): void {
    try {
        ws.send(JSON.stringify(event));
    } catch {
        // Abaikan jika socket sudah ditutup di tengah pengiriman
    }
}

export function getOnlineUserIds(): Set<string> {
    return new Set(onlineUsers.keys());
}

export function subscribeSocketToRoom(wsId: string, roomId: string): void {
    const client = states.get(wsId);
    if (!client) return;
    if (!client.subscribedRooms.has(roomId)) {
        client.ws.subscribe?.(roomId);
        client.subscribedRooms.add(roomId);
    }
    addToIndex(roomSockets, roomId, wsId);
}

/**
 * Daftarkan semua koneksi aktif dari `userIds` ke `roomId` baru dan beritahu klien
 * agar daftar obrolan diperbarui real-time tanpa perlu refresh.
 */
export function subscribeUsersToRoom(
    userIds: string[],
    roomId: string,
    eventType: 'room:created' | 'room:updated' = 'room:created'
): void {
    for (const userId of new Set(userIds)) {
        const wsIds = onlineUsers.get(userId);
        if (!wsIds) continue;
        for (const wsId of wsIds) {
            const client = states.get(wsId);
            if (!client) continue;
            if (!client.subscribedRooms.has(roomId)) {
                client.ws.subscribe?.(roomId);
                client.subscribedRooms.add(roomId);
            }
            addToIndex(roomSockets, roomId, wsId);
            sendEvent(client.ws, { type: eventType, roomId });
        }
    }
}

/**
 * Hapus langganan `userId` dari `roomId` (misalnya dikeluarkan dari grup)
 * dan kirim event `room:removed`.
 */
export function unsubscribeUserFromRoom(userId: string, roomId: string): void {
    const wsIds = onlineUsers.get(userId);
    if (!wsIds) return;
    for (const wsId of wsIds) {
        const client = states.get(wsId);
        if (!client) continue;
        if (client.subscribedRooms.has(roomId)) {
            client.ws.unsubscribe?.(roomId);
            client.subscribedRooms.delete(roomId);
        }
        removeFromIndex(roomSockets, roomId, wsId);
        sendEvent(client.ws, { type: 'room:removed', roomId });
    }
}

export function broadcastRoomEvent(roomId: string, event: WsServerEvent): void {
    const wsIds = roomSockets.get(roomId);
    if (!wsIds || wsIds.size === 0) return;

    const payload = JSON.stringify(event);
    for (const wsId of wsIds) {
        const client = states.get(wsId);
        if (!client) continue;
        try {
            client.ws.send(payload);
        } catch {
            // Abaikan jika socket sudah ditutup
        }
    }
}

export function broadcastNewMessage(
    message: ChatMessage,
    options?: { senderId?: string; clientTempId?: string }
): void {
    const wsIds = roomSockets.get(message.roomId);
    if (!wsIds || wsIds.size === 0) return;

    for (const wsId of wsIds) {
        const client = states.get(wsId);
        if (!client) continue;
        const includeTempId =
            Boolean(options?.clientTempId) &&
            options?.senderId !== undefined &&
            client.user.id === options.senderId;

        sendEvent(client.ws, {
            type: 'message:new',
            roomId: message.roomId,
            message,
            ...(includeTempId ? { clientTempId: options?.clientTempId } : {}),
        });
    }
}

export function broadcastMessageUpdated(message: ChatMessage): void {
    broadcastRoomEvent(message.roomId, {
        type: 'message:updated',
        roomId: message.roomId,
        message,
    });
}

export function broadcastPresence(
    rooms: Iterable<string>,
    userId: string,
    isOnline: boolean,
    lastSeenAt: Date | null = null
): void {
    const peerWsIds = new Set<string>();
    for (const roomId of rooms) {
        const wsIds = roomSockets.get(roomId);
        if (!wsIds) continue;
        for (const wsId of wsIds) {
            peerWsIds.add(wsId);
        }
    }
    if (peerWsIds.size === 0) return;

    const payload = JSON.stringify({
        type: 'presence:update',
        userId,
        isOnline,
        lastSeenAt: lastSeenAt ? lastSeenAt.toISOString() : null,
    } satisfies WsServerEvent);

    for (const wsId of peerWsIds) {
        const client = states.get(wsId);
        if (!client || client.user.id === userId) continue;
        try {
            client.ws.send(payload);
        } catch {
            // Abaikan jika socket sudah ditutup
        }
    }
}

/**
 * Ketika `readerId` membaca room, hitung pesan pengirim lain yang baru saja berubah
 * menjadi "dibaca" dalam 1 query gabungan (tanpa N+1) lalu kirim event JSON `receipt:read`.
 */
export async function broadcastReadReceipts(
    roomId: string,
    readerId: string,
    previousStates: MemberReadState[],
    newReadAt: Date
): Promise<void> {
    const wsIds = roomSockets.get(roomId);
    if (!wsIds || wsIds.size === 0) return;

    const nextStates = previousStates.map((s) =>
        s.userId === readerId ? { ...s, lastReadAt: newReadAt } : s
    );

    const viewerRanges = new Map<string, { from: Date; to: Date }>();
    for (const wsId of wsIds) {
        const client = states.get(wsId);
        if (!client) continue;
        const viewerId = client.user.id;
        if (viewerId === readerId || viewerRanges.has(viewerId)) continue;

        const prevReadUpTo = computeReadUpTo(previousStates, viewerId);
        const nextReadUpTo = computeReadUpTo(nextStates, viewerId);
        if (!nextReadUpTo) continue;
        if (prevReadUpTo && nextReadUpTo.getTime() <= prevReadUpTo.getTime()) continue;

        viewerRanges.set(viewerId, {
            from: prevReadUpTo ?? new Date(0),
            to: nextReadUpTo,
        });
    }

    if (viewerRanges.size === 0) return;

    const rangeEntries = Array.from(viewerRanges.entries()).map(([senderId, r]) => ({
        senderId,
        from: r.from,
        to: r.to,
    }));

    const messageIdsBySender = await messageService.getReadMessageIdsBySenders(
        roomId,
        rangeEntries
    );

    const currentWsIds = roomSockets.get(roomId);
    if (!currentWsIds) return;

    for (const wsId of currentWsIds) {
        const client = states.get(wsId);
        if (!client) continue;
        const range = viewerRanges.get(client.user.id);
        if (!range) continue;

        const messageIds = messageIdsBySender.get(client.user.id) ?? [];
        sendEvent(client.ws, {
            type: 'receipt:read',
            roomId,
            readerId,
            readUpTo: range.to.toISOString(),
            messageIds,
        });
    }
}

export function disconnectSessionSockets(
    sessionId: string,
    reason = 'Sesi Anda telah diakhiri'
): void {
    const wsIds = sessionSockets.get(sessionId);
    if (!wsIds) return;
    for (const wsId of Array.from(wsIds)) {
        const client = states.get(wsId);
        if (!client) continue;
        sendEvent(client.ws, { type: 'session:revoked', reason });
        client.ws.close?.(4001, reason);
        cleanupDisconnectedState(wsId);
    }
}

export function disconnectUserSockets(
    userId: string,
    options?: { exceptSessionId?: string | null; reason?: string }
): void {
    const wsIds = onlineUsers.get(userId);
    if (!wsIds) return;
    const reason = options?.reason ?? 'Sesi Anda telah dicabut';
    for (const wsId of Array.from(wsIds)) {
        const client = states.get(wsId);
        if (!client) continue;
        if (options?.exceptSessionId && client.sessionId === options.exceptSessionId) continue;
        sendEvent(client.ws, { type: 'session:revoked', reason });
        client.ws.close?.(4001, reason);
        cleanupDisconnectedState(wsId);
    }
}

function cleanupDisconnectedState(wsId: string): void {
    const client = states.get(wsId);
    if (!client) return;
    const subscribedRooms = Array.from(client.subscribedRooms);
    const userId = client.user.id;
    for (const roomId of subscribedRooms) {
        client.ws.unsubscribe?.(roomId);
    }
    states.delete(wsId);
    if (!onlineUsers.has(userId)) {
        const now = new Date();
        broadcastPresence(subscribedRooms, userId, false, now);
        void profileService.updateLastSeen(userId).catch(() => {});
    }
}

socketBus.registerHandlers({
    disconnectSession: disconnectSessionSockets,
    disconnectUser: disconnectUserSockets,
});
