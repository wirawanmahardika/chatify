import { and, asc, eq, inArray, sql } from 'drizzle-orm';
import { db, roomKeysTable, roomMembersTable, roomsTable, usersTable } from '../../../infra/db';
import { logger } from '../../../infra/logger';
import { ChatServiceError } from '../errors';
import type { DistributeRoomKeysBody, ResetIdentityKeysBody, SaveIdentityKeysBody } from '../model';
import { roomService } from './room.service';

export class E2EEService {
    async getMyKeyInfo(userId: string) {
        const [user] = await db
            .select({
                id: usersTable.id,
                publicKey: usersTable.publicKey,
                encryptedPrivateKey: usersTable.encryptedPrivateKey,
            })
            .from(usersTable)
            .where(eq(usersTable.id, userId))
            .limit(1);

        if (!user) {
            throw new ChatServiceError('Pengguna tidak ditemukan', 404);
        }

        return {
            userId: user.id,
            publicKey: user.publicKey,
            hasBackup: Boolean(user.encryptedPrivateKey),
        };
    }

    async getBackup(userId: string): Promise<string | null> {
        const [user] = await db
            .select({ encryptedPrivateKey: usersTable.encryptedPrivateKey })
            .from(usersTable)
            .where(eq(usersTable.id, userId))
            .limit(1);

        return user?.encryptedPrivateKey ?? null;
    }

    async saveIdentityKeys(userId: string, dto: SaveIdentityKeysBody): Promise<void> {
        const updateSet: {
            publicKey: string;
            updatedAt: Date;
            encryptedPrivateKey?: string | null;
        } = {
            publicKey: dto.publicKey,
            updatedAt: new Date(),
        };

        if (dto.encryptedPrivateKey !== undefined) {
            updateSet.encryptedPrivateKey = dto.encryptedPrivateKey;
        }

        await db.update(usersTable).set(updateSet).where(eq(usersTable.id, userId));
        logger.info('Kunci identitas E2EE diperbarui', { module: 'chat', userId });
    }

    async resetIdentityKeys(userId: string, dto: ResetIdentityKeysBody): Promise<number> {
        const memberships = await db
            .select({ roomId: roomMembersTable.roomId })
            .from(roomMembersTable)
            .where(eq(roomMembersTable.userId, userId));
        const roomIds = memberships.map((m) => m.roomId);

        db.transaction((tx) => {
            tx.update(usersTable)
                .set({
                    publicKey: dto.publicKey,
                    encryptedPrivateKey: null,
                    updatedAt: new Date(),
                })
                .where(eq(usersTable.id, userId))
                .run();

            tx.delete(roomKeysTable).where(eq(roomKeysTable.userId, userId)).run();

            if (roomIds.length > 0) {
                tx.update(roomsTable)
                    .set({
                        currentKeyVersion: sql`${roomsTable.currentKeyVersion} + 1`,
                    })
                    .where(inArray(roomsTable.id, roomIds))
                    .run();
            }
        });

        logger.warn('Kunci identitas E2EE direset oleh pengguna', {
            module: 'chat',
            userId,
            rotatedRooms: roomIds.length,
        });
        return roomIds.length;
    }

    async getRoomKeyBundle(roomId: string, userId: string) {
        const role = await roomService.getMemberRole(roomId, userId);
        if (!role) {
            throw new ChatServiceError('Anda tidak memiliki akses ke ruang obrolan ini', 403);
        }

        const [room] = await db
            .select({ currentKeyVersion: roomsTable.currentKeyVersion })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId))
            .limit(1);
        const currentKeyVersion = room?.currentKeyVersion ?? 1;

        const myRoomKeys = await db
            .select({
                encryptedKey: roomKeysTable.encryptedKey,
                senderPublicKey: roomKeysTable.senderPublicKey,
                keyVersion: roomKeysTable.keyVersion,
            })
            .from(roomKeysTable)
            .where(and(eq(roomKeysTable.roomId, roomId), eq(roomKeysTable.userId, userId)))
            .orderBy(asc(roomKeysTable.keyVersion));

        const myKey = myRoomKeys.find((k) => k.keyVersion === currentKeyVersion) ?? null;

        const members = await db
            .select({
                userId: usersTable.id,
                username: usersTable.username,
                publicKey: usersTable.publicKey,
            })
            .from(roomMembersTable)
            .innerJoin(usersTable, eq(roomMembersTable.userId, usersTable.id))
            .where(eq(roomMembersTable.roomId, roomId));

        const existingKeyRows = await db
            .select({ userId: roomKeysTable.userId })
            .from(roomKeysTable)
            .where(
                and(
                    eq(roomKeysTable.roomId, roomId),
                    eq(roomKeysTable.keyVersion, currentKeyVersion)
                )
            );
        const usersWithKey = new Set(existingKeyRows.map((r) => r.userId));

        return {
            roomId,
            currentKeyVersion,
            myRoomKey: myKey,
            myRoomKeys,
            members: members.map((m) => ({
                userId: m.userId,
                username: m.username,
                publicKey: m.publicKey,
                hasRoomKey: usersWithKey.has(m.userId),
            })),
        };
    }

    /**
     * Mendistribusikan kunci ruang yang sudah di-wrap untuk anggota yang belum memilikinya.
     * Menggunakan `onConflictDoNothing` agar anggota lain tidak bisa menimpa kunci
     * milik anggota yang sudah ada pada `keyVersion` yang sama.
     */
    async distributeRoomKeys(
        roomId: string,
        actorId: string,
        dto: DistributeRoomKeysBody
    ): Promise<number> {
        const role = await roomService.getMemberRole(roomId, actorId);
        if (!role) {
            throw new ChatServiceError('Anda tidak memiliki akses ke ruang obrolan ini', 403);
        }

        const [room] = await db
            .select({ currentKeyVersion: roomsTable.currentKeyVersion })
            .from(roomsTable)
            .where(eq(roomsTable.id, roomId))
            .limit(1);
        const currentKeyVersion = room?.currentKeyVersion ?? 1;

        const targetIds = [...new Set(dto.keys.map((k) => k.userId))];
        const validMembers = await db
            .select({ userId: roomMembersTable.userId })
            .from(roomMembersTable)
            .where(
                and(
                    eq(roomMembersTable.roomId, roomId),
                    inArray(roomMembersTable.userId, targetIds)
                )
            );
        const validMemberSet = new Set(validMembers.map((m) => m.userId));

        const validEntries = dto.keys.filter(
            (k) => validMemberSet.has(k.userId) && k.keyVersion <= currentKeyVersion
        );
        if (validEntries.length === 0) {
            throw new ChatServiceError('Tidak ada anggota ruang obrolan yang valid', 400);
        }

        const now = new Date();
        let insertedCount = 0;
        db.transaction((tx) => {
            for (const entry of validEntries) {
                const inserted = tx
                    .insert(roomKeysTable)
                    .values({
                        roomId,
                        userId: entry.userId,
                        encryptedKey: entry.encryptedKey,
                        senderPublicKey: entry.senderPublicKey,
                        keyVersion: entry.keyVersion,
                        createdAt: now,
                    })
                    .onConflictDoNothing({
                        target: [
                            roomKeysTable.roomId,
                            roomKeysTable.userId,
                            roomKeysTable.keyVersion,
                        ],
                    })
                    .returning({ userId: roomKeysTable.userId })
                    .all();
                insertedCount += inserted.length;
            }
        });

        logger.info('Kunci ruang E2EE didistribusikan', {
            module: 'chat',
            userId: actorId,
            roomId,
            count: insertedCount,
        });
        return insertedCount;
    }
}

export const e2eeService = new E2EEService();
