import {
    type AnySQLiteColumn,
    index,
    integer,
    primaryKey,
    sqliteTable,
    text,
} from 'drizzle-orm/sqlite-core';

export const usersTable = sqliteTable('users', {
    id: text('id').primaryKey(),
    friendCode: text('friend_code').notNull().unique(),
    username: text('username').notNull().unique(),
    displayName: text('display_name'),
    bio: text('bio'),
    email: text('email').unique(),
    emailVerifiedAt: integer('email_verified_at', { mode: 'timestamp_ms' }),
    passwordHash: text('password_hash').notNull(),
    passwordChangedAt: integer('password_changed_at', { mode: 'timestamp_ms' }),
    publicKey: text('public_key'),
    encryptedPrivateKey: text('encrypted_private_key'),
    avatarUrl: text('avatar_url'),
    presenceStatus: text('presence_status', { enum: ['online', 'idle', 'dnd', 'offline'] })
        .default('online')
        .notNull(),
    customStatus: text('custom_status'),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }),
    deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
        .$defaultFn(() => new Date())
        .notNull(),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
        .$defaultFn(() => new Date())
        .notNull(),
});

export const sessionsTable = sqliteTable(
    'sessions',
    {
        id: text('id').primaryKey(),
        userId: text('user_id')
            .notNull()
            .references(() => usersTable.id, { onDelete: 'cascade' }),
        userAgent: text('user_agent'),
        ipAddress: text('ip_address'),
        lastActiveAt: integer('last_active_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
        expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    },
    (table) => [index('sessions_user_id_idx').on(table.userId)]
);

export const roomsTable = sqliteTable('rooms', {
    id: text('id').primaryKey(),
    name: text('name'),
    type: text('type', { enum: ['direct', 'group'] })
        .default('direct')
        .notNull(),
    currentKeyVersion: integer('current_key_version').default(1).notNull(),
    createdBy: text('created_by').references(() => usersTable.id, { onDelete: 'set null' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
        .$defaultFn(() => new Date())
        .notNull(),
});

export const roomMembersTable = sqliteTable(
    'room_members',
    {
        roomId: text('room_id')
            .notNull()
            .references(() => roomsTable.id, { onDelete: 'cascade' }),
        userId: text('user_id')
            .notNull()
            .references(() => usersTable.id, { onDelete: 'cascade' }),
        role: text('role', { enum: ['owner', 'admin', 'member'] })
            .default('member')
            .notNull(),
        lastReadAt: integer('last_read_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
        isMuted: integer('is_muted', { mode: 'boolean' }).default(false).notNull(),
        joinedAt: integer('joined_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.roomId, table.userId] }),
        index('room_members_user_id_idx').on(table.userId),
    ]
);

export const messagesTable = sqliteTable(
    'messages',
    {
        id: integer('id').primaryKey({ autoIncrement: true }),
        roomId: text('room_id')
            .notNull()
            .references(() => roomsTable.id, { onDelete: 'cascade' }),
        userId: text('user_id')
            .notNull()
            .references(() => usersTable.id, { onDelete: 'cascade' }),
        type: text('type', { enum: ['text', 'image', 'file'] })
            .default('text')
            .notNull(),
        content: text('content').notNull(),
        isEncrypted: integer('is_encrypted', { mode: 'boolean' }).default(false).notNull(),
        attachmentUrl: text('attachment_url'),
        attachmentName: text('attachment_name'),
        replyToId: integer('reply_to_id').references((): AnySQLiteColumn => messagesTable.id, {
            onDelete: 'set null',
        }),
        editedAt: integer('edited_at', { mode: 'timestamp_ms' }),
        deletedAt: integer('deleted_at', { mode: 'timestamp_ms' }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
    },
    (table) => [
        index('messages_room_created_idx').on(table.roomId, table.createdAt),
        index('messages_room_id_idx').on(table.roomId, table.id),
        index('messages_attachment_url_idx').on(table.attachmentUrl),
    ]
);

export const messageReactionsTable = sqliteTable(
    'message_reactions',
    {
        messageId: integer('message_id')
            .notNull()
            .references(() => messagesTable.id, { onDelete: 'cascade' }),
        userId: text('user_id')
            .notNull()
            .references(() => usersTable.id, { onDelete: 'cascade' }),
        emoji: text('emoji').notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
    },
    (table) => [primaryKey({ columns: [table.messageId, table.userId] })]
);

export const friendshipsTable = sqliteTable(
    'friendships',
    {
        senderId: text('sender_id')
            .notNull()
            .references(() => usersTable.id, { onDelete: 'cascade' }),
        receiverId: text('receiver_id')
            .notNull()
            .references(() => usersTable.id, { onDelete: 'cascade' }),
        status: text('status', { enum: ['pending', 'accepted', 'rejected', 'blocked'] })
            .default('pending')
            .notNull(),
        blockedBy: text('blocked_by').references(() => usersTable.id, { onDelete: 'set null' }),
        createdAt: integer('created_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
        updatedAt: integer('updated_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.senderId, table.receiverId] }),
        index('friendships_receiver_idx').on(table.receiverId),
    ]
);

export const roomKeysTable = sqliteTable(
    'room_keys',
    {
        roomId: text('room_id')
            .notNull()
            .references(() => roomsTable.id, { onDelete: 'cascade' }),
        userId: text('user_id')
            .notNull()
            .references(() => usersTable.id, { onDelete: 'cascade' }),
        encryptedKey: text('encrypted_key').notNull(),
        senderPublicKey: text('sender_public_key').notNull(),
        keyVersion: integer('key_version').default(1).notNull(),
        createdAt: integer('created_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
    },
    (table) => [
        primaryKey({ columns: [table.roomId, table.userId, table.keyVersion] }),
        index('room_keys_user_id_idx').on(table.userId),
    ]
);
