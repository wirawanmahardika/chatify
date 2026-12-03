import { eq } from 'drizzle-orm';
import { db, usersTable } from '../../infra/db';
import { logger } from '../../infra/logger';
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
}

export const profileService = new ProfileService();
