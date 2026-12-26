import { ChatServiceError } from './errors';
import { messageService } from './services/message.service';
import { roomService } from './services/room.service';

export { ChatServiceError, messageService, roomService };

export class ChatService {
    isUserInRoom = roomService.isUserInRoom.bind(roomService);
    getOrCreateDirectRoom = roomService.getOrCreateDirectRoom.bind(roomService);
    createGroupRoom = roomService.createGroupRoom.bind(roomService);
    getGroupDetails = roomService.getGroupDetails.bind(roomService);
    addGroupMember = roomService.addGroupMember.bind(roomService);
    removeGroupMember = roomService.removeGroupMember.bind(roomService);
    markRoomAsRead = roomService.markRoomAsRead.bind(roomService);
    getUserRooms = roomService.getUserRooms.bind(roomService);
    getRoomAndOpponent = roomService.getRoomAndOpponent.bind(roomService);
    setRoomMuted = roomService.setRoomMuted.bind(roomService);

    canSendMessageInRoom = messageService.canSendMessageInRoom.bind(messageService);
    canAccessUpload = messageService.canAccessUpload.bind(messageService);
    getRoomHistory = messageService.getRoomHistory.bind(messageService);
    createMessage = messageService.createMessage.bind(messageService);
    getChatMessages = messageService.getChatMessages.bind(messageService);
    getChatMessageById = messageService.getChatMessageById.bind(messageService);
    editMessage = messageService.editMessage.bind(messageService);
    deleteMessage = messageService.deleteMessage.bind(messageService);
    toggleReaction = messageService.toggleReaction.bind(messageService);
    searchMessages = messageService.searchMessages.bind(messageService);
}

export const chatService = new ChatService();
