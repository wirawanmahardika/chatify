import { and, eq, inArray } from 'drizzle-orm';
import { db, roomKeysTable, roomMembersTable, usersTable } from '../../../infra/db';
import { logger } from '../../../infra/logger';
import { ChatServiceError } from '../errors';
import type { DistributeRoomKeysBody, SaveIdentityKeysBody } from '../model';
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

    async getRoomKeyBundle(roomId: string, userId: string) {
        const role = await roomService.getMemberRole(roomId, userId);
        if (!role) {
            throw new ChatServiceError('Anda tidak memiliki akses ke ruang obrolan ini', 403);
        }

        const [myKey] = await db
            .select({
                encryptedKey: roomKeysTable.encryptedKey,
                senderPublicKey: roomKeysTable.senderPublicKey,
                keyVersion: roomKeysTable.keyVersion,
            })
            .from(roomKeysTable)
            .where(and(eq(roomKeysTable.roomId, roomId), eq(roomKeysTable.userId, userId)))
            .limit(1);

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
            .where(eq(roomKeysTable.roomId, roomId));
        const usersWithKey = new Set(existingKeyRows.map((r) => r.userId));

        return {
            roomId,
            myRoomKey: myKey ?? null,
            members: members.map((m) => ({
                userId: m.userId,
                username: m.username,
                publicKey: m.publicKey,
                hasRoomKey: usersWithKey.has(m.userId),
            })),
        };
    }

    async distributeRoomKeys(
        roomId: string,
        actorId: string,
        dto: DistributeRoomKeysBody
    ): Promise<number> {
        const role = await roomService.getMemberRole(roomId, actorId);
        if (!role) {
            throw new ChatServiceError('Anda tidak memiliki akses ke ruang obrolan ini', 403);
        }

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

        const validEntries = dto.keys.filter((k) => validMemberSet.has(k.userId));
        if (validEntries.length === 0) {
            throw new ChatServiceError('Tidak ada anggota ruang obrolan yang valid', 400);
        }

        const now = new Date();
        db.transaction((tx) => {
            for (const entry of validEntries) {
                tx.insert(roomKeysTable)
                    .values({
                        roomId,
                        userId: entry.userId,
                        encryptedKey: entry.encryptedKey,
                        senderPublicKey: entry.senderPublicKey,
                        keyVersion: entry.keyVersion,
                        createdAt: now,
                    })
                    .onConflictDoUpdate({
                        target: [roomKeysTable.roomId, roomKeysTable.userId],
                        set: {
                            encryptedKey: entry.encryptedKey,
                            senderPublicKey: entry.senderPublicKey,
                            keyVersion: entry.keyVersion,
                            createdAt: now,
                        },
                    })
                    .run();
            }
        });

        logger.info('Kunci ruang E2EE didistribusikan', {
            module: 'chat',
            userId: actorId,
            roomId,
            count: validEntries.length,
        });
        return validEntries.length;
    }
}

export const e2eeService = new E2EEService();
