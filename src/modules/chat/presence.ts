import type { User } from '../auth/model';
import type { ChatMessage } from './model';
import { computeReadUpTo, roomService, type MemberReadState } from './services/room.service';
import { messageService } from './services/message.service';
import {
    ChatPartial,
    MessageUpdateOobPartial,
    ReadReceiptOobPartial,
} from './views';

export interface WSClientState {
    ws: { send: (data: string) => unknown };
    user: User;
    subscribedRooms: Set<string>;
}

export const states = new Map<string, WSClientState>();
export const onlineUsers = new Map<string, Set<string>>();

export function getOnlineUserIds(): Set<string> {
    return new Set(onlineUsers.keys());
}

async function getModerationMap(roomId: string): Promise<Set<string>> {
    const moderators = new Set<string>();
    const roomType = await roomService.getRoomType(roomId);
    if (roomType !== 'group') return moderators;

    for (const client of states.values()) {
        if (!client.subscribedRooms.has(roomId)) continue;
        const role = await roomService.getMemberRole(roomId, client.user.id);
        if (role === 'owner' || role === 'admin') {
            moderators.add(client.user.id);
        }
    }
    return moderators;
}

export async function broadcastNewMessage(message: ChatMessage): Promise<void> {
    const moderators = await getModerationMap(message.roomId);
    for (const client of states.values()) {
        if (!client.subscribedRooms.has(message.roomId)) continue;
        const html = await ChatPartial({
            message,
            currentUserId: client.user.id,
            canModerate: moderators.has(client.user.id),
            isRead: false,
        });
        client.ws.send(html);
    }
}

export async function broadcastMessageUpdated(
    message: ChatMessage,
    excludeUserId?: string
): Promise<void> {
    const [moderators, readStates] = await Promise.all([
        getModerationMap(message.roomId),
        roomService.getMemberReadStates(message.roomId),
    ]);

    for (const client of states.values()) {
        if (!client.subscribedRooms.has(message.roomId)) continue;
        if (excludeUserId && client.user.id === excludeUserId) continue;

        const readUpTo = computeReadUpTo(readStates, client.user.id);
        const isRead =
            message.userId === client.user.id &&
            readUpTo !== null &&
            message.createdAt.getTime() <= readUpTo.getTime();

        const html = await MessageUpdateOobPartial({
            message,
            currentUserId: client.user.id,
            canModerate: moderators.has(client.user.id),
            isRead,
        });
        client.ws.send(html);
    }
}

/**
 * Ketika `readerId` membaca room, hitung pesan pengirim lain yang baru saja berubah
 * menjadi "dibaca" (karena readUpTo bergerak maju) lalu kirim OOB centang biru via WS.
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

    const notifiedUsers = new Set<string>();
    for (const client of states.values()) {
        if (!client.subscribedRooms.has(roomId)) continue;
        const viewerId = client.user.id;
        if (viewerId === readerId || notifiedUsers.has(viewerId)) continue;
        notifiedUsers.add(viewerId);

        const prevReadUpTo = computeReadUpTo(previousStates, viewerId);
        const nextReadUpTo = computeReadUpTo(nextStates, viewerId);
        if (!nextReadUpTo) continue;
        if (prevReadUpTo && nextReadUpTo.getTime() <= prevReadUpTo.getTime()) continue;

        const messageIds = await messageService.getMessageIdsReadInRange(
            roomId,
            viewerId,
            prevReadUpTo ?? new Date(0),
            nextReadUpTo
        );
        if (messageIds.length === 0) continue;

        const html = await ReadReceiptOobPartial(messageIds);
        for (const target of states.values()) {
            if (target.user.id === viewerId && target.subscribedRooms.has(roomId)) {
                target.ws.send(html);
            }
        }
    }
}
