import { z } from 'zod';

export const roomTypeSchema = z.enum(['direct', 'group']);
export type RoomType = z.infer<typeof roomTypeSchema>;

export const roomSchema = z.object({
    id: z.string(),
    name: z.string().nullable(),
    type: roomTypeSchema,
    currentKeyVersion: z.number().optional(),
    createdBy: z.string().nullable().optional(),
    createdAt: z.date(),
});
export type Room = z.infer<typeof roomSchema>;

export const E2E_PREFIX = 'e2e:v1:';
export const E2E_CIPHERTEXT_REGEX = /^e2e:v([1-9]\d*):/;
export const isE2ECiphertext = (value: string): boolean => E2E_CIPHERTEXT_REGEX.test(value);
export const parseE2EKeyVersion = (value: string): number | null => {
    const match = value.match(E2E_CIPHERTEXT_REGEX);
    return match ? Number(match[1]) : null;
};

export const messageTypeSchema = z.enum(['text', 'image', 'file']);
export type MessageType = z.infer<typeof messageTypeSchema>;

export const roomLastMessageSchema = z.object({
    id: z.number(),
    senderId: z.string(),
    senderName: z.string(),
    type: messageTypeSchema,
    content: z.string(),
    isEncrypted: z.boolean(),
    isDeleted: z.boolean(),
    createdAt: z.date(),
});
export type RoomLastMessage = z.infer<typeof roomLastMessageSchema>;

export const roomWithDetailsSchema = z.object({
    id: z.string(),
    name: z.string().nullable(),
    type: roomTypeSchema,
    opponentId: z.string().nullable(),
    opponentName: z.string().nullable(),
    opponentDisplayName: z.string().nullable().optional(),
    opponentAvatarUrl: z.string().nullable().optional(),
    opponentLastSeenAt: z.date().nullable().optional(),
    isOpponentOnline: z.boolean(),
    memberCount: z.number(),
    unreadCount: z.number(),
    isMuted: z.boolean(),
    lastMessage: roomLastMessageSchema.nullable(),
});
export type RoomWithDetails = z.infer<typeof roomWithDetailsSchema>;

export const messageSchema = z.object({
    id: z.number(),
    roomId: z.string(),
    userId: z.string(),
    type: messageTypeSchema,
    content: z.string(),
    isEncrypted: z.boolean(),
    attachmentUrl: z.string().nullable().optional(),
    attachmentName: z.string().nullable().optional(),
    createdAt: z.date(),
});
export type Message = z.infer<typeof messageSchema>;

export const messageWithUserSchema = messageSchema.extend({
    username: z.string(),
    displayName: z.string().nullable().optional(),
});
export type MessageWithUser = z.infer<typeof messageWithUserSchema>;

/** Batas waktu pengirim boleh mengedit pesan teks (15 menit). */
export const MESSAGE_EDIT_WINDOW_MS = 15 * 60 * 1000;

/** Emoji reaksi yang diizinkan (mengikuti pola umum aplikasi chat). */
export const ALLOWED_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;
export const reactionEmojiSchema = z.enum(ALLOWED_REACTIONS, {
    error: 'Reaksi tidak didukung',
});
export type ReactionEmoji = z.infer<typeof reactionEmojiSchema>;

export const reactionSummarySchema = z.object({
    emoji: z.string(),
    userIds: z.array(z.string()),
});
export type ReactionSummary = z.infer<typeof reactionSummarySchema>;

export const replyPreviewSchema = z.object({
    id: z.number(),
    username: z.string(),
    displayName: z.string().nullable().optional(),
    type: messageTypeSchema,
    content: z.string(),
    isEncrypted: z.boolean(),
    isDeleted: z.boolean(),
});
export type ReplyPreview = z.infer<typeof replyPreviewSchema>;

/** Pesan lengkap yang siap dirender (balasan, reaksi, status edit/hapus). */
export const chatMessageSchema = messageWithUserSchema.extend({
    editedAt: z.date().nullable(),
    deletedAt: z.date().nullable(),
    replyTo: replyPreviewSchema.nullable(),
    reactions: z.array(reactionSummarySchema),
});
export type ChatMessage = z.infer<typeof chatMessageSchema>;

const optionalPositiveIntSchema = z.preprocess(
    (value) => (value === '' || value === null || value === undefined ? undefined : value),
    z.coerce.number().int('ID pesan tidak valid').positive('ID pesan tidak valid').optional()
);

const messageContentSchema = z
    .string()
    .trim()
    .min(1, 'Pesan tidak boleh kosong')
    .refine(
        (val) => (isE2ECiphertext(val) ? val.length <= 4096 : val.length <= 1000),
        'Pesan maksimal 1000 karakter'
    );

export const sendMessageSchema = z.object({
    roomId: z.string().min(1, 'ID ruang obrolan wajib diisi'),
    content: messageContentSchema,
});
export type SendMessage = z.infer<typeof sendMessageSchema>;

export const saveIdentityKeysSchema = z.object({
    publicKey: z
        .string()
        .min(10, 'Kunci publik tidak valid')
        .max(2048, 'Kunci publik terlalu panjang'),
    encryptedPrivateKey: z
        .string()
        .max(8192, 'Cadangan kunci terlalu panjang')
        .nullable()
        .optional(),
});
export type SaveIdentityKeysBody = z.infer<typeof saveIdentityKeysSchema>;

export const resetIdentityKeysSchema = z.object({
    publicKey: saveIdentityKeysSchema.shape.publicKey,
});
export type ResetIdentityKeysBody = z.infer<typeof resetIdentityKeysSchema>;

export const e2eeUploadMetaSchema = z.object({
    e2eeType: z.enum(['image', 'file'], {
        error: 'Tipe lampiran terenkripsi tidak valid',
    }),
    e2eeName: z
        .string()
        .trim()
        .refine(
            (val) => isE2ECiphertext(val) && val.length <= 1024,
            'Metadata nama file terenkripsi tidak valid'
        ),
});
export type E2EEUploadMeta = z.infer<typeof e2eeUploadMetaSchema>;

export const distributeRoomKeysSchema = z.object({
    keys: z
        .array(
            z.object({
                userId: z.string().min(1, 'ID pengguna wajib diisi'),
                encryptedKey: z
                    .string()
                    .min(10, 'Kunci ruang terenkripsi tidak valid')
                    .max(4096, 'Kunci ruang terlalu panjang'),
                senderPublicKey: z
                    .string()
                    .min(10, 'Kunci publik pengirim tidak valid')
                    .max(2048, 'Kunci publik pengirim terlalu panjang'),
                keyVersion: z.number().int().positive().default(1),
            })
        )
        .min(1, 'Minimal satu kunci anggota harus dikirim')
        .max(100),
});
export type DistributeRoomKeysBody = z.infer<typeof distributeRoomKeysSchema>;

export const wsConnectQuerySchema = z.object({
    token: z.string().trim().min(1, 'Token WebSocket wajib diisi'),
});
export type WsConnectQuery = z.infer<typeof wsConnectQuerySchema>;

export const wsIncomingMessageSchema = z.discriminatedUnion('type', [
    z.object({
        type: z.literal('message:send'),
        roomId: z.string().min(1, 'ID ruang obrolan wajib diisi'),
        content: messageContentSchema,
        replyToId: optionalPositiveIntSchema,
        clientTempId: z.string().max(100).optional(),
    }),
    z.object({
        type: z.literal('typing:update'),
        roomId: z.string().min(1, 'ID ruang obrolan wajib diisi'),
        isTyping: z.boolean(),
    }),
    z.object({
        type: z.literal('room:read'),
        roomId: z.string().min(1, 'ID ruang obrolan wajib diisi'),
    }),
    z.object({
        type: z.literal('ping'),
    }),
]);
export type WsIncomingMessage = z.infer<typeof wsIncomingMessageSchema>;

export type WsServerEvent =
    | {
          type: 'message:new';
          roomId: string;
          message: ChatMessage;
          clientTempId?: string;
      }
    | {
          type: 'message:updated';
          roomId: string;
          message: ChatMessage;
      }
    | {
          type: 'message:error';
          roomId: string;
          clientTempId?: string;
          error: string;
      }
    | {
          type: 'typing:update';
          roomId: string;
          userId: string;
          username: string;
          displayName: string | null;
          isTyping: boolean;
      }
    | {
          type: 'presence:update';
          userId: string;
          isOnline: boolean;
          lastSeenAt: string | null;
      }
    | {
          type: 'receipt:read';
          roomId: string;
          readerId: string;
          readUpTo: string;
          messageIds: number[];
      }
    | {
          type: 'room:created';
          roomId: string;
      }
    | {
          type: 'room:updated';
          roomId: string;
      }
    | {
          type: 'room:removed';
          roomId: string;
      }
    | {
          type: 'session:revoked';
          reason: string;
      }
    | {
          type: 'pong';
          serverTime: number;
      };

export const directRoomBodySchema = z.object({
    targetUserId: z.string().trim().min(1, 'ID pengguna tujuan wajib diisi'),
});
export type DirectRoomBody = z.infer<typeof directRoomBodySchema>;

export const createGroupBodySchema = z.object({
    name: z
        .string()
        .trim()
        .min(2, 'Nama grup minimal 2 karakter')
        .max(50, 'Nama grup maksimal 50 karakter'),
    memberIds: z.array(z.string().trim().min(1)).max(100).optional(),
});
export type CreateGroupBody = z.infer<typeof createGroupBodySchema>;

export const groupMemberBodySchema = z.object({
    userId: z.string().trim().min(1, 'ID pengguna wajib diisi'),
});

export const groupMemberParamsSchema = z.object({
    roomId: z.string().min(1, 'ID ruang obrolan wajib diisi'),
    userId: z.string().min(1, 'ID pengguna wajib diisi'),
});

export const roomParamsSchema = z.object({
    roomId: z.string().min(1, 'ID ruang obrolan wajib diisi'),
});

export const uploadFilenameParamsSchema = z.object({
    filename: z.string().regex(/^[a-f0-9-]+\.[a-z0-9]+$/i, 'Nama file tidak valid'),
});

export const messagesQuerySchema = z.object({
    beforeId: optionalPositiveIntSchema,
    limit: z.preprocess(
        (value) => (value === '' || value === null || value === undefined ? undefined : value),
        z.coerce.number().int().min(1).max(100).default(30)
    ),
});

export const messageParamsSchema = z.object({
    messageId: z.coerce.number().int('ID pesan tidak valid').positive('ID pesan tidak valid'),
});

export const editMessageBodySchema = z.object({
    content: messageContentSchema,
});
export type EditMessageBody = z.infer<typeof editMessageBodySchema>;

export const reactionBodySchema = z.object({
    emoji: reactionEmojiSchema,
});
export type ReactionBody = z.infer<typeof reactionBodySchema>;
