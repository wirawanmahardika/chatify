import { and, eq, inArray, isNull, like, ne, or } from 'drizzle-orm';
import { db, friendshipsTable, usersTable } from '../../infra/db';
import { logger } from '../../infra/logger';
import { normalizeFriendCode } from '../../shared/idGenerator';
import type {
    FriendshipStatus,
    RelationStatus,
    RequestFriendship,
    UserSearchResult,
} from './model';

export class ContactError extends Error {
    readonly status: number;

    constructor(message: string, status = 400) {
        super(message);
        this.name = 'ContactError';
        this.status = status;
    }
}

export class ContactService {
    private async getRelationBetween(userAId: string, userBId: string) {
        const [relation] = await db
            .select()
            .from(friendshipsTable)
            .where(
                or(
                    and(
                        eq(friendshipsTable.senderId, userAId),
                        eq(friendshipsTable.receiverId, userBId)
                    ),
                    and(
                        eq(friendshipsTable.senderId, userBId),
                        eq(friendshipsTable.receiverId, userAId)
                    )
                )
            )
            .limit(1);

        return relation ?? null;
    }

    async isBlockedBetween(userAId: string, userBId: string): Promise<boolean> {
        const relation = await this.getRelationBetween(userAId, userBId);
        return relation?.status === 'blocked';
    }

    async searchUsers(currentUserId: string, rawQuery: string): Promise<UserSearchResult[]> {
        const q = rawQuery.trim();
        if (!q) return [];

        const normalizedCode = normalizeFriendCode(q);
        const isEmailLookup = q.includes('@');
        if (!normalizedCode && !isEmailLookup && q.length < 3) {
            throw new ContactError(
                'Masukkan minimal 3 karakter username, alamat email lengkap, atau Kode Pertemanan (contoh: K7M9-P4X2)'
            );
        }

        const searchCondition = normalizedCode
            ? eq(usersTable.friendCode, normalizedCode)
            : isEmailLookup
              ? eq(usersTable.email, q.toLowerCase())
              : or(like(usersTable.username, `%${q}%`), like(usersTable.displayName, `%${q}%`));

        const matchedUsers = await db
            .select({
                id: usersTable.id,
                friendCode: usersTable.friendCode,
                username: usersTable.username,
                displayName: usersTable.displayName,
                avatarUrl: usersTable.avatarUrl,
                bio: usersTable.bio,
            })
            .from(usersTable)
            .where(
                and(ne(usersTable.id, currentUserId), isNull(usersTable.deletedAt), searchCondition)
            )
            .orderBy(usersTable.username)
            .limit(10);

        if (matchedUsers.length === 0) return [];

        const matchedIds = matchedUsers.map((u) => u.id);
        const relations = await db
            .select()
            .from(friendshipsTable)
            .where(
                or(
                    and(
                        eq(friendshipsTable.senderId, currentUserId),
                        inArray(friendshipsTable.receiverId, matchedIds)
                    ),
                    and(
                        inArray(friendshipsTable.senderId, matchedIds),
                        eq(friendshipsTable.receiverId, currentUserId)
                    )
                )
            );

        const relationMap = new Map<string, RelationStatus>();
        for (const rel of relations) {
            const otherId = rel.senderId === currentUserId ? rel.receiverId : rel.senderId;
            if (rel.status === 'blocked') {
                relationMap.set(otherId, 'blocked');
            } else if (rel.status === 'accepted') {
                relationMap.set(otherId, 'accepted');
            } else if (rel.status === 'pending') {
                relationMap.set(
                    otherId,
                    rel.senderId === currentUserId ? 'pending_outgoing' : 'pending_incoming'
                );
            } else {
                relationMap.set(otherId, 'none');
            }
        }

        return matchedUsers
            .filter((u) => relationMap.get(u.id) !== 'blocked')
            .map((u) => ({
                id: u.id,
                friendCode: u.friendCode,
                username: u.username,
                displayName: u.displayName ?? null,
                avatarUrl: u.avatarUrl ?? null,
                bio: u.bio ?? null,
                relationStatus: relationMap.get(u.id) ?? 'none',
            }));
    }

    async getInvitePreview(
        currentUserId: string,
        rawCode: string
    ): Promise<UserSearchResult | null> {
        const normalizedCode = normalizeFriendCode(rawCode);
        if (!normalizedCode) return null;

        const [target] = await db
            .select({
                id: usersTable.id,
                friendCode: usersTable.friendCode,
                username: usersTable.username,
                displayName: usersTable.displayName,
                avatarUrl: usersTable.avatarUrl,
                bio: usersTable.bio,
            })
            .from(usersTable)
            .where(and(eq(usersTable.friendCode, normalizedCode), isNull(usersTable.deletedAt)))
            .limit(1);

        if (!target || target.id === currentUserId) return null;

        const relation = await this.getRelationBetween(currentUserId, target.id);
        let relationStatus: RelationStatus = 'none';
        if (relation) {
            if (relation.status === 'blocked') {
                return null;
            } else if (relation.status === 'accepted') {
                relationStatus = 'accepted';
            } else if (relation.status === 'pending') {
                relationStatus =
                    relation.senderId === currentUserId ? 'pending_outgoing' : 'pending_incoming';
            }
        }

        return {
            id: target.id,
            friendCode: target.friendCode,
            username: target.username,
            displayName: target.displayName ?? null,
            avatarUrl: target.avatarUrl ?? null,
            bio: target.bio ?? null,
            relationStatus,
        };
    }

    async addFriendship(senderId: string, receiverId: string): Promise<void> {
        if (senderId === receiverId) {
            throw new ContactError('Tidak dapat menambahkan diri sendiri sebagai teman');
        }

        const [receiver] = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(and(eq(usersTable.id, receiverId), isNull(usersTable.deletedAt)))
            .limit(1);

        if (!receiver) {
            throw new ContactError('Pengguna tidak ditemukan', 404);
        }

        db.transaction((tx) => {
            const existingRows = tx
                .select()
                .from(friendshipsTable)
                .where(
                    or(
                        and(
                            eq(friendshipsTable.senderId, senderId),
                            eq(friendshipsTable.receiverId, receiverId)
                        ),
                        and(
                            eq(friendshipsTable.senderId, receiverId),
                            eq(friendshipsTable.receiverId, senderId)
                        )
                    )
                )
                .all();

            for (const relation of existingRows) {
                if (relation.status === 'accepted') {
                    throw new ContactError('Anda sudah berteman dengan pengguna ini', 409);
                }
                if (relation.status === 'pending') {
                    throw new ContactError('Permintaan pertemanan masih menunggu konfirmasi', 409);
                }
                if (relation.status === 'blocked') {
                    throw new ContactError('Tidak dapat mengirim permintaan pertemanan', 403);
                }
            }

            if (existingRows.length > 0) {
                tx.delete(friendshipsTable)
                    .where(
                        or(
                            and(
                                eq(friendshipsTable.senderId, senderId),
                                eq(friendshipsTable.receiverId, receiverId)
                            ),
                            and(
                                eq(friendshipsTable.senderId, receiverId),
                                eq(friendshipsTable.receiverId, senderId)
                            )
                        )
                    )
                    .run();
            }

            tx.insert(friendshipsTable)
                .values({
                    senderId,
                    receiverId,
                    status: 'pending',
                })
                .run();
        });

        logger.info('Permintaan pertemanan dikirim', {
            module: 'contacts',
            userId: senderId,
            targetUserId: receiverId,
        });
    }

    async cancelFriendRequest(senderId: string, receiverId: string): Promise<void> {
        const deleted = await db
            .delete(friendshipsTable)
            .where(
                and(
                    eq(friendshipsTable.senderId, senderId),
                    eq(friendshipsTable.receiverId, receiverId),
                    eq(friendshipsTable.status, 'pending')
                )
            )
            .returning({ receiverId: friendshipsTable.receiverId });

        if (deleted.length === 0) {
            throw new ContactError('Permintaan pertemanan tidak ditemukan', 404);
        }
    }

    async blockUser(userId: string, targetUserId: string): Promise<void> {
        if (userId === targetUserId) {
            throw new ContactError('Tidak dapat memblokir diri sendiri');
        }

        const [target] = await db
            .select({ id: usersTable.id })
            .from(usersTable)
            .where(and(eq(usersTable.id, targetUserId), isNull(usersTable.deletedAt)))
            .limit(1);

        if (!target) {
            throw new ContactError('Pengguna tidak ditemukan', 404);
        }

        db.transaction((tx) => {
            const existingRows = tx
                .select()
                .from(friendshipsTable)
                .where(
                    or(
                        and(
                            eq(friendshipsTable.senderId, userId),
                            eq(friendshipsTable.receiverId, targetUserId)
                        ),
                        and(
                            eq(friendshipsTable.senderId, targetUserId),
                            eq(friendshipsTable.receiverId, userId)
                        )
                    )
                )
                .all();

            if (existingRows.length > 0) {
                const [primary, ...duplicates] = existingRows;
                tx.update(friendshipsTable)
                    .set({
                        status: 'blocked',
                        blockedBy: userId,
                        updatedAt: new Date(),
                    })
                    .where(
                        and(
                            eq(friendshipsTable.senderId, primary.senderId),
                            eq(friendshipsTable.receiverId, primary.receiverId)
                        )
                    )
                    .run();

                for (const dup of duplicates) {
                    tx.delete(friendshipsTable)
                        .where(
                            and(
                                eq(friendshipsTable.senderId, dup.senderId),
                                eq(friendshipsTable.receiverId, dup.receiverId)
                            )
                        )
                        .run();
                }
            } else {
                tx.insert(friendshipsTable)
                    .values({
                        senderId: userId,
                        receiverId: targetUserId,
                        status: 'blocked',
                        blockedBy: userId,
                    })
                    .run();
            }
        });

        logger.info('Pengguna diblokir', {
            module: 'contacts',
            userId,
            targetUserId,
        });
    }

    async unblockUser(userId: string, targetUserId: string): Promise<void> {
        const deleted = await db
            .delete(friendshipsTable)
            .where(
                and(
                    or(
                        and(
                            eq(friendshipsTable.senderId, userId),
                            eq(friendshipsTable.receiverId, targetUserId)
                        ),
                        and(
                            eq(friendshipsTable.senderId, targetUserId),
                            eq(friendshipsTable.receiverId, userId)
                        )
                    ),
                    eq(friendshipsTable.status, 'blocked'),
                    eq(friendshipsTable.blockedBy, userId)
                )
            )
            .returning({ senderId: friendshipsTable.senderId });

        if (deleted.length === 0) {
            throw new ContactError('Pengguna tidak ditemukan dalam daftar blokir Anda', 403);
        }

        logger.info('Blokir pengguna dibuka', {
            module: 'contacts',
            userId,
            targetUserId,
        });
    }

    async getBlockedUsers(userId: string): Promise<RequestFriendship[]> {
        const rows = await db
            .select({
                senderId: friendshipsTable.senderId,
                receiverId: friendshipsTable.receiverId,
                createdAt: friendshipsTable.updatedAt,
            })
            .from(friendshipsTable)
            .where(
                and(eq(friendshipsTable.status, 'blocked'), eq(friendshipsTable.blockedBy, userId))
            );

        if (rows.length === 0) return [];

        const oppositeIds = rows.map((r) => (r.senderId === userId ? r.receiverId : r.senderId));
        const users = await db
            .select({
                id: usersTable.id,
                friendCode: usersTable.friendCode,
                username: usersTable.username,
                displayName: usersTable.displayName,
                avatarUrl: usersTable.avatarUrl,
                customStatus: usersTable.customStatus,
            })
            .from(usersTable)
            .where(and(inArray(usersTable.id, oppositeIds), isNull(usersTable.deletedAt)));
        const userMap = new Map(users.map((u) => [u.id, u]));

        return rows
            .map((row) => {
                const oppositeId = row.senderId === userId ? row.receiverId : row.senderId;
                const info = userMap.get(oppositeId);
                if (!info) return null;
                return {
                    oppositeId,
                    friendCode: info.friendCode,
                    status: 'blocked' as const,
                    direction:
                        row.senderId === userId ? ('outgoing' as const) : ('incoming' as const),
                    username: info.username,
                    displayName: info.displayName ?? null,
                    avatarUrl: info.avatarUrl ?? null,
                    customStatus: info.customStatus ?? null,
                    createdAt: row.createdAt,
                };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);
    }

    async getFriendship(userId: string): Promise<RequestFriendship[]> {
        const rows = await db
            .select({
                senderId: friendshipsTable.senderId,
                receiverId: friendshipsTable.receiverId,
                status: friendshipsTable.status,
                createdAt: friendshipsTable.createdAt,
            })
            .from(friendshipsTable)
            .where(
                and(
                    or(
                        eq(friendshipsTable.receiverId, userId),
                        eq(friendshipsTable.senderId, userId)
                    ),
                    ne(friendshipsTable.status, 'rejected'),
                    ne(friendshipsTable.status, 'blocked')
                )
            );

        if (rows.length === 0) return [];

        const oppositeIds = Array.from(
            new Set(rows.map((r) => (r.senderId === userId ? r.receiverId : r.senderId)))
        );

        const users = await db
            .select({
                id: usersTable.id,
                friendCode: usersTable.friendCode,
                username: usersTable.username,
                displayName: usersTable.displayName,
                avatarUrl: usersTable.avatarUrl,
                customStatus: usersTable.customStatus,
            })
            .from(usersTable)
            .where(and(inArray(usersTable.id, oppositeIds), isNull(usersTable.deletedAt)));

        const userMap = new Map(users.map((u) => [u.id, u]));

        return rows
            .map((row) => {
                const oppositeId = row.senderId === userId ? row.receiverId : row.senderId;
                const info = userMap.get(oppositeId);
                if (!info) return null;
                return {
                    oppositeId,
                    friendCode: info.friendCode,
                    status: row.status,
                    direction:
                        row.receiverId === userId ? ('incoming' as const) : ('outgoing' as const),
                    username: info.username,
                    displayName: info.displayName ?? null,
                    avatarUrl: info.avatarUrl ?? null,
                    customStatus: info.customStatus ?? null,
                    createdAt: row.createdAt,
                };
            })
            .filter((item): item is NonNullable<typeof item> => item !== null);
    }

    async updateStatusFriendship(
        userId: string,
        oppositeId: string,
        status: Exclude<FriendshipStatus, 'pending'>
    ): Promise<void> {
        if (status === 'blocked') {
            await this.blockUser(userId, oppositeId);
            return;
        }

        const updated = await db
            .update(friendshipsTable)
            .set({
                status,
                blockedBy: null,
                updatedAt: new Date(),
            })
            .where(
                and(
                    eq(friendshipsTable.receiverId, userId),
                    eq(friendshipsTable.senderId, oppositeId),
                    eq(friendshipsTable.status, 'pending')
                )
            )
            .returning({ senderId: friendshipsTable.senderId });

        if (updated.length === 0) {
            throw new ContactError('Permintaan pertemanan tidak ditemukan', 404);
        }
    }

    async getContacts(
        userId: string
    ): Promise<
        { id: string; username: string; displayName: string | null; avatarUrl: string | null }[]
    > {
        const friendships = await this.getFriendship(userId);
        return friendships
            .filter((f) => f.status === 'accepted')
            .map((f) => ({
                id: f.oppositeId,
                username: f.username,
                displayName: f.displayName ?? null,
                avatarUrl: f.avatarUrl ?? null,
            }));
    }

    async getAllOtherUsers(currentUserId: string): Promise<{ id: string; username: string }[]> {
        return db
            .select({
                id: usersTable.id,
                username: usersTable.username,
            })
            .from(usersTable)
            .where(and(ne(usersTable.id, currentUserId), isNull(usersTable.deletedAt)))
            .orderBy(usersTable.username);
    }
}

export const contactService = new ContactService();
