import { eq } from 'drizzle-orm';
import { db, usersTable } from '../../infra/db';
import { logger } from '../../infra/logger';
import { generateFriendCode } from '../../shared/idGenerator';
import type { User } from '../auth/model';

export class ProfileError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'ProfileError';
    }
}

export class ProfileService {
    async getUserById(id: string): Promise<User | null> {
        const foundUsers = await db.select().from(usersTable).where(eq(usersTable.id, id));
        return foundUsers[0] || null;
    }

    async updateAvatar(userId: string, avatarUrl: string | null): Promise<User> {
        const [updated] = await db
            .update(usersTable)
            .set({ avatarUrl })
            .where(eq(usersTable.id, userId))
            .returning();

        if (!updated) {
            throw new ProfileError('Pengguna tidak ditemukan');
        }
        logger.info('Foto profil diperbarui', { module: 'profile', userId });
        return updated;
    }

    async updateLastSeen(userId: string): Promise<Date> {
        const now = new Date();
        await db
            .update(usersTable)
            .set({ lastSeenAt: now })
            .where(eq(usersTable.id, userId));
        return now;
    }

    async regenerateFriendCode(userId: string): Promise<string> {
        const MAX_ATTEMPTS = 5;
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            const nextCode = generateFriendCode();
            try {
                const [updated] = await db
                    .update(usersTable)
                    .set({ friendCode: nextCode })
                    .where(eq(usersTable.id, userId))
                    .returning({ friendCode: usersTable.friendCode });

                if (!updated) {
                    throw new ProfileError('Pengguna tidak ditemukan');
                }
                logger.info('Kode pertemanan diperbarui', { module: 'profile', userId });
                return updated.friendCode;
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                if (message.includes('users.friend_code') && attempt < MAX_ATTEMPTS - 1) {
                    continue;
                }
                throw error;
            }
        }
        throw new ProfileError('Gagal membuat kode pertemanan baru, silakan coba lagi');
    }
}

export const profileService = new ProfileService();
