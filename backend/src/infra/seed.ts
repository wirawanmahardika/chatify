import { eq } from 'drizzle-orm';
import {
    db,
    friendshipsTable,
    messagesTable,
    roomMembersTable,
    roomsTable,
    sqlite,
    usersTable,
} from './db';
import { logger } from './logger';

const SEED_USERS = [
    {
        id: '100001',
        friendCode: 'A2B3-C4D5',
        username: 'alice',
        email: 'alice@chatify.local',
        displayName: 'Alice Pratama',
        bio: 'Product Designer di Chatify',
        presenceStatus: 'online' as const,
        customStatus: 'Siap berdiskusi!',
        password: 'password123',
    },
    {
        id: '100002',
        friendCode: 'B2C3-D4E5',
        username: 'bob',
        email: 'bob@chatify.local',
        displayName: 'Bob Wijaya',
        bio: 'Backend Engineer',
        presenceStatus: 'idle' as const,
        customStatus: null,
        password: 'password123',
    },
    {
        id: '100003',
        friendCode: 'C2D3-E4F5',
        username: 'charlie',
        email: 'charlie@chatify.local',
        displayName: 'Charlie Kusuma',
        bio: 'QA & Automation',
        presenceStatus: 'dnd' as const,
        customStatus: 'Sedang fokus testing',
        password: 'password123',
    },
];

export async function runSeed() {
    const [existingAlice] = await db
        .select({ id: usersTable.id })
        .from(usersTable)
        .where(eq(usersTable.username, 'alice'))
        .limit(1);

    if (existingAlice) {
        logger.info('Data seed sudah ada, melewati proses seed', { module: 'seed' });
        return;
    }

    const passwordHash = await Bun.password.hash('password123');

    await db
        .insert(usersTable)
        .values(
            SEED_USERS.map((u) => ({
                id: u.id,
                friendCode: u.friendCode,
                username: u.username,
                email: u.email,
                displayName: u.displayName,
                bio: u.bio,
                presenceStatus: u.presenceStatus,
                customStatus: u.customStatus,
                passwordHash,
                avatarUrl: null,
            }))
        )
        .onConflictDoNothing();

    await db
        .insert(friendshipsTable)
        .values([
            { senderId: '100001', receiverId: '100002', status: 'accepted' },
            { senderId: '100001', receiverId: '100003', status: 'accepted' },
            { senderId: '100002', receiverId: '100003', status: 'pending' },
        ])
        .onConflictDoNothing();

    const directRoomId = '00000000-0000-4000-8000-000000000001';
    const groupRoomId = '00000000-0000-4000-8000-000000000002';

    await db
        .insert(roomsTable)
        .values([
            {
                id: directRoomId,
                type: 'direct',
                createdBy: '100001',
            },
            {
                id: groupRoomId,
                name: 'Tim Chatify',
                type: 'group',
                createdBy: '100001',
            },
        ])
        .onConflictDoNothing();

    await db
        .insert(roomMembersTable)
        .values([
            { roomId: directRoomId, userId: '100001', role: 'member' },
            { roomId: directRoomId, userId: '100002', role: 'member' },
            { roomId: groupRoomId, userId: '100001', role: 'owner' },
            { roomId: groupRoomId, userId: '100002', role: 'admin' },
            { roomId: groupRoomId, userId: '100003', role: 'member' },
        ])
        .onConflictDoNothing();

    await db.insert(messagesTable).values([
        {
            roomId: directRoomId,
            userId: '100001',
            type: 'text',
            content: 'Halo Bob! Selamat datang di Chatify.',
        },
        {
            roomId: directRoomId,
            userId: '100002',
            type: 'text',
            content: 'Halo Alice! Aplikasi sudah siap digunakan.',
        },
        {
            roomId: groupRoomId,
            userId: '100001',
            type: 'text',
            content: 'Selamat datang di grup Tim Chatify!',
        },
        {
            roomId: groupRoomId,
            userId: '100003',
            type: 'text',
            content: 'Siap, terima kasih sudah mengundang!',
        },
    ]);

    logger.info('Seed database berhasil dijalankan', {
        module: 'seed',
        users: SEED_USERS.map((u) => u.username),
    });
}

async function main() {
    try {
        await runSeed();
    } catch (error) {
        logger.error('Gagal menjalankan seed database', { module: 'seed', error });
        process.exitCode = 1;
    } finally {
        sqlite.close();
    }
}

void main();
