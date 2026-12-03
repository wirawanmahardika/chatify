import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { db, sessionsTable, usersTable } from '../../infra/db';
import { logger } from '../../infra/logger';
import { generateFriendCode, generateUserId } from '../../shared/idGenerator';
import type { LoginBody, RegisterBody, Session, User } from './model';

export class AuthError extends Error {
    constructor(message: string) {
        super(message);
        this.name = 'AuthError';
    }
}

export class AuthService {
    async register(dto: RegisterBody): Promise<User> {
        const existingUsers = await db
            .select()
            .from(usersTable)
            .where(eq(usersTable.username, dto.username));

        if (existingUsers.length > 0) {
            throw new AuthError('Username sudah digunakan');
        }

        const passwordHash = await Bun.password.hash(dto.password);
        const userId = generateUserId();
        const createdAt = new Date();

        const MAX_CODE_ATTEMPTS = 5;
        for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt++) {
            const user: User = {
                id: userId,
                friendCode: generateFriendCode(),
                username: dto.username,
                displayName: dto.displayName?.trim() || null,
                bio: null,
                email: null,
                emailVerifiedAt: null,
                passwordHash,
                passwordChangedAt: null,
                publicKey: null,
                encryptedPrivateKey: null,
                avatarUrl: null,
                presenceStatus: 'online',
                customStatus: null,
                lastSeenAt: null,
                deletedAt: null,
                createdAt,
                updatedAt: createdAt,
            };

            try {
                await db.insert(usersTable).values(user);
                logger.info('Pengguna baru terdaftar', { module: 'auth', userId: user.id });
                return user;
            } catch (error) {
                const message = error instanceof Error ? error.message : String(error);
                if (message.includes('users.friend_code') && attempt < MAX_CODE_ATTEMPTS - 1) {
                    continue;
                }
                if (message.includes('users.username')) {
                    throw new AuthError('Username sudah digunakan');
                }
                throw error;
            }
        }

        throw new AuthError('Gagal membuat kode pertemanan unik, silakan coba lagi');
    }

    async login(
        dto: LoginBody,
        meta?: { userAgent?: string | null; ipAddress?: string | null }
    ): Promise<Session> {
        const foundUsers = await db
            .select()
            .from(usersTable)
            .where(eq(usersTable.username, dto.username));
        const user = foundUsers[0];

        if (!user || user.deletedAt) {
            throw new AuthError('Username atau kata sandi salah');
        }

        const isValid = await Bun.password.verify(dto.password, user.passwordHash);
        if (!isValid) {
            logger.warn('Percobaan login gagal', { module: 'auth', userId: user.id });
            throw new AuthError('Username atau kata sandi salah');
        }

        const now = new Date();
        const sessionId = randomBytes(32).toString('hex');
        const expiresAt = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);

        const session: Session = {
            id: sessionId,
            userId: user.id,
            userAgent: meta?.userAgent?.slice(0, 255) || null,
            ipAddress: meta?.ipAddress || null,
            lastActiveAt: now,
            createdAt: now,
            expiresAt,
        };

        await db.insert(sessionsTable).values(session);
        logger.info('Pengguna berhasil masuk', { module: 'auth', userId: user.id });
        return session;
    }

    async validateSession(sessionId: string): Promise<User | null> {
        const foundSessions = await db
            .select()
            .from(sessionsTable)
            .where(eq(sessionsTable.id, sessionId));
        const session = foundSessions[0];
        if (!session) {
            return null;
        }

        const now = Date.now();
        if (session.expiresAt.getTime() < now) {
            await db.delete(sessionsTable).where(eq(sessionsTable.id, sessionId));
            return null;
        }

        const foundUsers = await db
            .select()
            .from(usersTable)
            .where(eq(usersTable.id, session.userId));
        const user = foundUsers[0];

        if (!user || user.deletedAt) {
            await db.delete(sessionsTable).where(eq(sessionsTable.id, sessionId));
            return null;
        }

        if (
            user.passwordChangedAt &&
            session.createdAt.getTime() < user.passwordChangedAt.getTime()
        ) {
            await db.delete(sessionsTable).where(eq(sessionsTable.id, sessionId));
            return null;
        }

        if (now - session.lastActiveAt.getTime() > 60_000) {
            await db
                .update(sessionsTable)
                .set({ lastActiveAt: new Date(now) })
                .where(eq(sessionsTable.id, sessionId));
        }

        return user;
    }

    async logout(sessionId: string): Promise<void> {
        await db.delete(sessionsTable).where(eq(sessionsTable.id, sessionId));
    }
}

export const authService = new AuthService();
