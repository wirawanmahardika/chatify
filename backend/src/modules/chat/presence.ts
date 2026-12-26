import { socketBus } from '../../infra/socketBus';
import type { User } from '../auth/model';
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

export const states = new Map<string, WSClientState>();
export const onlineUsers = new Map<string, Set<string>>();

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

/**
 * Daftarkan semua koneksi aktif dari `userIds` ke `roomId` baru dan beritahu klien
 * agar daftar obrolan diperbarui real-time tanpa perlu refresh.
 */
export function subscribeUsersToRoom(
    userIds: string[],
    roomId: string,
    eventType: 'room:created' | 'room:updated' = 'room:created'
): void {
    const targetSet = new Set(userIds);
    for (const client of states.values()) {
        if (!targetSet.has(client.user.id)) continue;
        if (!client.subscribedRooms.has(roomId)) {
            client.ws.subscribe?.(roomId);
            client.subscribedRooms.add(roomId);
        }
        sendEvent(client.ws, { type: eventType, roomId });
    }
}

/**
 * Hapus langganan `userId` dari `roomId` (misalnya dikeluarkan dari grup)
 * dan kirim event `room:removed`.
 */
export function unsubscribeUserFromRoom(userId: string, roomId: string): void {
    for (const client of states.values()) {
        if (client.user.id !== userId) continue;
        if (client.subscribedRooms.has(roomId)) {
            client.ws.unsubscribe?.(roomId);
            client.subscribedRooms.delete(roomId);
        }
        sendEvent(client.ws, { type: 'room:removed', roomId });
    }
}

export function broadcastRoomEvent(roomId: string, event: WsServerEvent): void {
    const payload = JSON.stringify(event);
    for (const client of states.values()) {
        if (!client.subscribedRooms.has(roomId)) continue;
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
    for (const client of states.values()) {
        if (!client.subscribedRooms.has(message.roomId)) continue;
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
    const roomSet = new Set(rooms);
    if (roomSet.size === 0) return;

    const payload = JSON.stringify({
        type: 'presence:update',
        userId,
        isOnline,
        lastSeenAt: lastSeenAt ? lastSeenAt.toISOString() : null,
    } satisfies WsServerEvent);

    for (const client of states.values()) {
        if (client.user.id === userId) continue;
        let sharesRoom = false;
        for (const roomId of roomSet) {
            if (client.subscribedRooms.has(roomId)) {
                sharesRoom = true;
                break;
            }
        }
        if (sharesRoom) {
            try {
                client.ws.send(payload);
            } catch {
                // Abaikan jika socket sudah ditutup
            }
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
    const nextStates = previousStates.map((s) =>
        s.userId === readerId ? { ...s, lastReadAt: newReadAt } : s
    );

    const viewerRanges = new Map<string, { from: Date; to: Date }>();
    for (const client of states.values()) {
        if (!client.subscribedRooms.has(roomId)) continue;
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

    for (const client of states.values()) {
        if (!client.subscribedRooms.has(roomId)) continue;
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
    for (const [wsId, client] of Array.from(states.entries())) {
        if (client.sessionId !== sessionId) continue;
        sendEvent(client.ws, { type: 'session:revoked', reason });
        client.ws.close?.(4001, reason);
        cleanupDisconnectedState(wsId);
    }
}

export function disconnectUserSockets(
    userId: string,
    options?: { exceptSessionId?: string | null; reason?: string }
): void {
    const reason = options?.reason ?? 'Sesi Anda telah dicabut';
    for (const [wsId, client] of Array.from(states.entries())) {
        if (client.user.id !== userId) continue;
        if (options?.exceptSessionId && client.sessionId === options.exceptSessionId) continue;
        sendEvent(client.ws, { type: 'session:revoked', reason });
        client.ws.close?.(4001, reason);
        cleanupDisconnectedState(wsId);
    }
}

function cleanupDisconnectedState(wsId: string): void {
    const client = states.get(wsId);
    if (!client) return;
    for (const roomId of client.subscribedRooms) {
        client.ws.unsubscribe?.(roomId);
    }
    states.delete(wsId);
    const sockets = onlineUsers.get(client.user.id);
    if (sockets) {
        sockets.delete(wsId);
        if (sockets.size === 0) {
            onlineUsers.delete(client.user.id);
        }
    }
}

socketBus.registerHandlers({
    disconnectSession: disconnectSessionSockets,
    disconnectUser: disconnectUserSockets,
});
