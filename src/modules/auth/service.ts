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
                passwordHash,
                avatarUrl: null,
                createdAt,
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

    async login(dto: LoginBody): Promise<Session> {
        const foundUsers = await db
            .select()
            .from(usersTable)
            .where(eq(usersTable.username, dto.username));
        const user = foundUsers[0];

        if (!user) {
            throw new AuthError('Username atau kata sandi salah');
        }

        const isValid = await Bun.password.verify(dto.password, user.passwordHash);
        if (!isValid) {
            logger.warn('Percobaan login gagal', { module: 'auth', userId: user.id });
            throw new AuthError('Username atau kata sandi salah');
        }

        const sessionId = randomBytes(32).toString('hex');
        const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

        const session: Session = {
            id: sessionId,
            userId: user.id,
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

        if (session.expiresAt.getTime() < Date.now()) {
            await db.delete(sessionsTable).where(eq(sessionsTable.id, sessionId));
            return null;
        }

        const foundUsers = await db
            .select()
            .from(usersTable)
            .where(eq(usersTable.id, session.userId));
        return foundUsers[0] || null;
    }

    async logout(sessionId: string): Promise<void> {
        await db.delete(sessionsTable).where(eq(sessionsTable.id, sessionId));
    }
}

export const authService = new AuthService();
