export type PresenceStatus = 'online' | 'idle' | 'dnd' | 'offline'

export interface AuthUser {
  id: string
  friendCode: string
  username: string
  displayName: string | null
  bio: string | null
  email: string | null
  emailVerifiedAt: string | null
  avatarUrl: string | null
  presenceStatus: PresenceStatus
  customStatus: string | null
  lastSeenAt: string | null
  hasE2eeKeys: boolean
  hasE2eeBackup: boolean
  createdAt: string
}

export interface AuthSessionResponse {
  user: AuthUser
  sessionId: string
  wsToken: string
}

export interface SessionInfo {
  id: string
  userAgent: string | null
  ipAddress: string | null
  lastActiveAt: string
  createdAt: string
  expiresAt: string
  isCurrent: boolean
}

export type MessageType = 'text' | 'image' | 'file'
export type ReactionEmoji = '👍' | '❤️' | '😂' | '😮' | '😢' | '🙏'
export const ALLOWED_REACTIONS: ReactionEmoji[] = ['👍', '❤️', '😂', '😮', '😢', '🙏']

export interface ReactionSummary {
  emoji: string
  userIds: string[]
}

export interface ReplyPreview {
  id: number
  username: string
  displayName?: string | null
  type: MessageType
  content: string
  isEncrypted: boolean
  isDeleted: boolean
}

export interface ChatMessage {
  id: number
  roomId: string
  userId: string
  username: string
  displayName?: string | null
  type: MessageType
  content: string
  isEncrypted: boolean
  attachmentUrl?: string | null
  attachmentName?: string | null
  createdAt: string
  editedAt: string | null
  deletedAt: string | null
  replyTo: ReplyPreview | null
  reactions: ReactionSummary[]
  /** Properti khusus sisi klien untuk optimistic UI */
  clientTempId?: string
  optimisticStatus?: 'sending' | 'failed'
  optimisticError?: string
  plaintextPreview?: string
}

export interface RoomLastMessage {
  id: number
  senderId: string
  senderName: string
  type: MessageType
  content: string
  isEncrypted: boolean
  isDeleted: boolean
  createdAt: string
}

export interface RoomSummary {
  id: string
  name: string | null
  type: 'direct' | 'group'
  opponentId: string | null
  opponentName: string | null
  opponentDisplayName?: string | null
  opponentAvatarUrl?: string | null
  opponentLastSeenAt?: string | null
  isOpponentOnline: boolean
  memberCount: number
  unreadCount: number
  isMuted: boolean
  lastMessage: RoomLastMessage | null
}

export interface RoomDetail {
  id: string
  name: string
  type: 'direct' | 'group'
  currentKeyVersion: number
  opponentId: string | null
  opponentName: string | null
  opponentDisplayName: string | null
  opponentBio: string | null
  opponentCustomStatus: string | null
  opponentAvatarUrl: string | null
  opponentLastSeenAt: string | null
  isOpponentOnline: boolean
  memberCount: number
  isMuted: boolean
  currentUserRole: 'owner' | 'admin' | 'member'
  canModerate: boolean
  readUpTo: string | null
}

export interface GroupMember {
  userId: string
  username: string
  displayName: string | null
  avatarUrl: string | null
  role: 'owner' | 'admin' | 'member'
}

export interface GroupMembersResponse {
  room: { id: string; name: string; currentKeyVersion: number }
  members: GroupMember[]
  currentUserRole: 'owner' | 'admin' | 'member'
  addableContacts: Array<{
    id: string
    username: string
    displayName: string | null
    avatarUrl: string | null
  }>
}

export type RelationStatus =
  | 'none'
  | 'pending_incoming'
  | 'pending_outgoing'
  | 'accepted'
  | 'blocked'

export interface UserSearchResult {
  id: string
  friendCode: string
  username: string
  displayName?: string | null
  avatarUrl?: string | null
  bio?: string | null
  relationStatus: RelationStatus
}

export interface ContactItem {
  oppositeId: string
  friendCode: string
  status: 'pending' | 'accepted' | 'rejected' | 'blocked'
  direction: 'incoming' | 'outgoing'
  username: string
  displayName?: string | null
  avatarUrl?: string | null
  customStatus?: string | null
  createdAt: string
}

export interface ContactsListResponse {
  contacts: ContactItem[]
  incomingRequests: ContactItem[]
  outgoingRequests: ContactItem[]
  blockedUsers: ContactItem[]
}

export interface E2EERoomKeyEntry {
  encryptedKey: string
  senderPublicKey: string
  keyVersion: number
}

export interface E2EERoomBundle {
  roomId: string
  currentKeyVersion: number
  myRoomKey: E2EERoomKeyEntry | null
  myRoomKeys: E2EERoomKeyEntry[]
  members: Array<{
    userId: string
    username: string
    publicKey: string | null
    hasRoomKey: boolean
  }>
}

export type WsClientEvent =
  | {
      type: 'message:send'
      roomId: string
      content: string
      replyToId?: number
      clientTempId?: string
    }
  | {
      type: 'typing:update'
      roomId: string
      isTyping: boolean
    }
  | {
      type: 'room:read'
      roomId: string
    }
  | {
      type: 'ping'
    }

export type WsServerEvent =
  | {
      type: 'message:new'
      roomId: string
      message: ChatMessage
      clientTempId?: string
    }
  | {
      type: 'message:updated'
      roomId: string
      message: ChatMessage
    }
  | {
      type: 'message:error'
      roomId: string
      clientTempId?: string
      error: string
    }
  | {
      type: 'typing:update'
      roomId: string
      userId: string
      username: string
      displayName: string | null
      isTyping: boolean
    }
  | {
      type: 'presence:update'
      userId: string
      isOnline: boolean
      lastSeenAt: string | null
    }
  | {
      type: 'receipt:read'
      roomId: string
      readerId: string
      readUpTo: string
      messageIds: number[]
    }
  | {
      type: 'room:created'
      roomId: string
    }
  | {
      type: 'room:updated'
      roomId: string
    }
  | {
      type: 'room:removed'
      roomId: string
    }
  | {
      type: 'session:revoked'
      reason: string
    }
  | {
      type: 'pong'
      serverTime: number
    }
