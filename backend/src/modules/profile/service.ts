import { and, desc, eq, gt, ne } from 'drizzle-orm';
import { db, sessionsTable, usersTable } from '../../infra/db';
import { logger } from '../../infra/logger';
import { AppError } from '../../shared/errors';
import { generateFriendCode } from '../../shared/idGenerator';
import type { Session, User } from '../auth/model';
import { matchesPublicSessionId } from '../auth/session';
import type { ChangePasswordBody, UpdateProfileBody } from './model';

export class ProfileError extends AppError {
    constructor(message: string, status = 400) {
        super(message, status);
        this.name = 'ProfileError';
    }
}

export class ProfileService {
    async getUserById(id: string): Promise<User | null> {
        const foundUsers = await db.select().from(usersTable).where(eq(usersTable.id, id));
        const user = foundUsers[0];
        if (!user || user.deletedAt) return null;
        return user;
    }

    async updateAvatar(userId: string, avatarUrl: string | null): Promise<User> {
        const [updated] = await db
            .update(usersTable)
            .set({ avatarUrl, updatedAt: new Date() })
            .where(eq(usersTable.id, userId))
            .returning();

        if (!updated) {
            throw new ProfileError('Pengguna tidak ditemukan');
        }
        logger.info('Foto profil diperbarui', { module: 'profile', userId });
        return updated;
    }

    async updateProfile(userId: string, dto: UpdateProfileBody): Promise<User> {
        const existing = await this.getUserById(userId);
        if (!existing) {
            throw new ProfileError('Pengguna tidak ditemukan');
        }

        const emailChanged = (dto.email ?? null) !== (existing.email ?? null);
        const now = new Date();

        if (dto.email && emailChanged) {
            const [emailOwner] = await db
                .select({ id: usersTable.id })
                .from(usersTable)
                .where(and(eq(usersTable.email, dto.email), ne(usersTable.id, userId)))
                .limit(1);
            if (emailOwner) {
                throw new ProfileError('Email sudah digunakan oleh akun lain');
            }
        }

        try {
            const [updated] = await db
                .update(usersTable)
                .set({
                    displayName: dto.displayName,
                    bio: dto.bio,
                    email: dto.email,
                    emailVerifiedAt: emailChanged ? null : existing.emailVerifiedAt,
                    presenceStatus: dto.presenceStatus,
                    customStatus: dto.customStatus,
                    updatedAt: now,
                })
                .where(eq(usersTable.id, userId))
                .returning();

            if (!updated) {
                throw new ProfileError('Pengguna tidak ditemukan');
            }
            logger.info('Profil pengguna diperbarui', { module: 'profile', userId });
            return updated;
        } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            const causeMessage =
                error instanceof Error && error.cause instanceof Error
                    ? error.cause.message
                    : String((error as { cause?: unknown })?.cause ?? '');
            if (message.includes('users.email') || causeMessage.includes('users.email')) {
                throw new ProfileError('Email sudah digunakan oleh akun lain');
            }
            throw error;
        }
    }

    async changePassword(
        userId: string,
        currentSessionId: string | null,
        dto: ChangePasswordBody
    ): Promise<void> {
        const existing = await this.getUserById(userId);
        if (!existing) {
            throw new ProfileError('Pengguna tidak ditemukan');
        }

        const isValid = await Bun.password.verify(dto.currentPassword, existing.passwordHash);
        if (!isValid) {
            throw new ProfileError('Kata sandi saat ini salah');
        }

        const passwordHash = await Bun.password.hash(dto.newPassword);
        const now = new Date();

        db.transaction((tx) => {
            tx.update(usersTable)
                .set({
                    passwordHash,
                    passwordChangedAt: now,
                    updatedAt: now,
                })
                .where(eq(usersTable.id, userId))
                .run();

            if (currentSessionId) {
                tx.delete(sessionsTable)
                    .where(
                        and(
                            eq(sessionsTable.userId, userId),
                            ne(sessionsTable.id, currentSessionId)
                        )
                    )
                    .run();
                tx.update(sessionsTable)
                    .set({ createdAt: now, lastActiveAt: now })
                    .where(
                        and(
                            eq(sessionsTable.id, currentSessionId),
                            eq(sessionsTable.userId, userId)
                        )
                    )
                    .run();
            } else {
                tx.delete(sessionsTable).where(eq(sessionsTable.userId, userId)).run();
            }
        });

        logger.info('Kata sandi pengguna diubah', { module: 'profile', userId });
    }

    async listSessions(userId: string): Promise<Session[]> {
        return db
            .select()
            .from(sessionsTable)
            .where(and(eq(sessionsTable.userId, userId), gt(sessionsTable.expiresAt, new Date())))
            .orderBy(desc(sessionsTable.lastActiveAt));
    }

    async revokeSessionByPublicId(
        userId: string,
        targetPublicSessionId: string
    ): Promise<string | null> {
        const userSessions = await db
            .select({ id: sessionsTable.id })
            .from(sessionsTable)
            .where(eq(sessionsTable.userId, userId));

        const matched = userSessions.find((s) =>
            matchesPublicSessionId(s.id, targetPublicSessionId)
        );
        if (!matched) {
            return null;
        }

        const deleted = await db
            .delete(sessionsTable)
            .where(and(eq(sessionsTable.id, matched.id), eq(sessionsTable.userId, userId)))
            .returning({ id: sessionsTable.id });

        if (deleted.length > 0) {
            logger.info('Sesi perangkat dicabut', { module: 'profile', userId });
            return deleted[0].id;
        }
        return null;
    }

    async revokeOtherSessions(userId: string, currentSessionId: string): Promise<number> {
        const deleted = await db
            .delete(sessionsTable)
            .where(and(eq(sessionsTable.userId, userId), ne(sessionsTable.id, currentSessionId)))
            .returning({ id: sessionsTable.id });

        logger.info('Semua sesi perangkat lain dicabut', {
            module: 'profile',
            userId,
            count: deleted.length,
        });
        return deleted.length;
    }

    async softDeleteAccount(userId: string, password: string): Promise<void> {
        const existing = await this.getUserById(userId);
        if (!existing) {
            throw new ProfileError('Pengguna tidak ditemukan');
        }

        const isValid = await Bun.password.verify(password, existing.passwordHash);
        if (!isValid) {
            throw new ProfileError('Kata sandi salah');
        }

        const now = new Date();
        db.transaction((tx) => {
            tx.update(usersTable)
                .set({
                    deletedAt: now,
                    updatedAt: now,
                    presenceStatus: 'offline',
                    customStatus: null,
                    email: null,
                    emailVerifiedAt: null,
                })
                .where(eq(usersTable.id, userId))
                .run();

            tx.delete(sessionsTable).where(eq(sessionsTable.userId, userId)).run();
        });

        logger.info('Akun pengguna dinonaktifkan (soft delete)', { module: 'profile', userId });
    }

    async updateLastSeen(userId: string): Promise<Date> {
        const now = new Date();
        await db.update(usersTable).set({ lastSeenAt: now }).where(eq(usersTable.id, userId));
        return now;
    }

    async regenerateFriendCode(userId: string): Promise<string> {
        const MAX_ATTEMPTS = 5;
        for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
            const nextCode = generateFriendCode();
            try {
                const [updated] = await db
                    .update(usersTable)
                    .set({ friendCode: nextCode, updatedAt: new Date() })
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
