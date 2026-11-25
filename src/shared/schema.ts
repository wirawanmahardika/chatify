import {
    sqliteTable,
    text,
    integer,
    primaryKey,
    index,
} from 'drizzle-orm/sqlite-core';

export const usersTable = sqliteTable('users', {
    id: text('id').primaryKey(),
    username: text('username').notNull().unique(),
    passwordHash: text('password_hash').notNull(),
    avatarUrl: text('avatar_url'),
    createdAt: integer('created_at', { mode: 'timestamp_ms' })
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
        attachmentUrl: text('attachment_url'),
        attachmentName: text('attachment_name'),
        createdAt: integer('created_at', { mode: 'timestamp_ms' })
            .$defaultFn(() => new Date())
            .notNull(),
    },
    (table) => [index('messages_room_created_idx').on(table.roomId, table.createdAt)]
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
