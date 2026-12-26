import { beforeEach, describe, expect, it } from 'bun:test';
import { eq } from 'drizzle-orm';
import { buildCspHeader, createApp } from '../../app';
import { envSchema } from '../../config';
import {
    db,
    friendshipsTable,
    messageReactionsTable,
    messagesTable,
    roomKeysTable,
    roomMembersTable,
    roomsTable,
    sessionsTable,
    usersTable,
} from '../../infra/db';
import { authService } from '../auth/service';
import { createWsToken, verifyWsToken } from '../auth/session';
import { contactService } from '../contacts/service';
import { ChatServiceError } from './errors';
import {
    createGroupBodySchema,
    editMessageBodySchema,
    reactionBodySchema,
    wsIncomingMessageSchema,
} from './model';
import { broadcastRoomEvent, disconnectSessionSockets, onlineUsers, states } from './presence';
import { messageService } from './services/message.service';
import { roomService } from './services/room.service';
import { isAllowedWsOrigin } from './wsSecurity';

const VALID_PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]);

describe('Chat Module', () => {
    beforeEach(async () => {
        states.clear();
        onlineUsers.clear();
        await db.delete(roomKeysTable);
        await db.delete(messageReactionsTable);
        await db.delete(messagesTable);
        await db.delete(roomMembersTable);
        await db.delete(roomsTable);
        await db.delete(friendshipsTable);
        await db.delete(sessionsTable);
        await db.delete(usersTable);
    });

    describe('Zod Validation', () => {
        it('menolak pesan kosong atau terlalu panjang', () => {
            expect(
                wsIncomingMessageSchema.safeParse({
                    type: 'message:send',
                    roomId: 'room-1',
                    content: '   ',
                }).success
            ).toBe(false);
            expect(
                wsIncomingMessageSchema.safeParse({
                    type: 'message:send',
                    roomId: 'room-1',
                    content: 'a'.repeat(1001),
                }).success
            ).toBe(false);
        });

        it('memvalidasi payload WebSocket JSON (message:send, typing:update, room:read, ping)', () => {
            expect(
                wsIncomingMessageSchema.safeParse({
                    type: 'message:send',
                    roomId: 'room-1',
                    content: 'Halo dunia',
                    clientTempId: 'tmp-1',
                }).success
            ).toBe(true);
            expect(
                wsIncomingMessageSchema.safeParse({
                    type: 'typing:update',
                    roomId: 'room-1',
                    isTyping: true,
                }).success
            ).toBe(true);
            expect(
                wsIncomingMessageSchema.safeParse({ type: 'room:read', roomId: 'room-1' }).success
            ).toBe(true);
            expect(wsIncomingMessageSchema.safeParse({ type: 'ping' }).success).toBe(true);
            expect(
                wsIncomingMessageSchema.safeParse({
                    type: 'unknown',
                    roomId: 'room-1',
                    content: 'Halo',
                }).success
            ).toBe(false);
            expect(createGroupBodySchema.safeParse({ name: 'A' }).success).toBe(false);
        });
    });

    describe('Room, Group & Auto-Subscribe WS', () => {
        it('mencegah DM saat pengguna saling memblokir dan membuka kembali setelah unblock', async () => {
            const userA = await authService.register({
                email: 'rani@example.com',
                username: 'rani_1',
                password: 'password123',
            });
            const userB = await authService.register({
                email: 'doni@example.com',
                username: 'doni_2',
                password: 'password123',
            });

            await contactService.addFriendship(userA.id, userB.id);
            await contactService.updateStatusFriendship(userB.id, userA.id, 'accepted');

            const { roomId } = await roomService.getOrCreateDirectRoom(userA.id, userB.id);
            expect(await messageService.canSendMessageInRoom(userA.id, roomId)).toBe(true);

            await contactService.blockUser(userA.id, userB.id);
            expect(await messageService.canSendMessageInRoom(userA.id, roomId)).toBe(false);
            expect(await messageService.canSendMessageInRoom(userB.id, roomId)).toBe(false);

            await expect(roomService.getOrCreateDirectRoom(userB.id, userA.id)).rejects.toThrow(
                ChatServiceError
            );

            await contactService.unblockUser(userA.id, userB.id);
            expect(await messageService.canSendMessageInRoom(userA.id, roomId)).toBe(true);
        });

        it('auto-subscribe WS ketika direct room atau grup baru dibuat dan unsubscribe saat dikeluarkan', async () => {
            await authService.register({
                email: 'owner@example.com',
                username: 'owner_g',
                password: 'password123',
            });
            const member = await authService.register({
                email: 'member@example.com',
                username: 'member_g',
                password: 'password123',
            });

            const memberEvents: string[] = [];
            const memberSubscribed = new Set<string>();
            states.set('ws-member', {
                ws: {
                    send: (data: string) => memberEvents.push(data),
                    subscribe: (topic: string) => memberSubscribed.add(topic),
                    unsubscribe: (topic: string) => memberSubscribed.delete(topic),
                },
                user: member,
                sessionId: 'sess-member',
                subscribedRooms: memberSubscribed,
            });

            const app = createApp();
            const loginOwner = await app.handle(
                new Request('http://localhost/api/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ identifier: 'owner_g', password: 'password123' }),
                })
            );
            const cookieOwner = loginOwner.headers.get('set-cookie')!;

            const createGroupRes = await app.handle(
                new Request('http://localhost/api/rooms/group', {
                    method: 'POST',
                    headers: { Cookie: cookieOwner, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ name: 'Tim Produk', memberIds: [member.id] }),
                })
            );
            expect(createGroupRes.status).toBe(201);
            const { roomId } = await createGroupRes.json();

            expect(memberSubscribed.has(roomId)).toBe(true);
            expect(memberEvents.some((e) => e.includes('"type":"room:created"'))).toBe(true);

            // Keluarkan anggota -> WS di-unsubscribe & menerima event room:removed
            const removeRes = await app.handle(
                new Request(`http://localhost/api/rooms/${roomId}/members/${member.id}`, {
                    method: 'DELETE',
                    headers: { Cookie: cookieOwner },
                })
            );
            expect(removeRes.status).toBe(200);
            expect(memberSubscribed.has(roomId)).toBe(false);
            expect(memberEvents.some((e) => e.includes('"type":"room:removed"'))).toBe(true);
        });

        it('mencegah duplikasi direct room pada permintaan simultan dan mengosongkan opponent untuk room grup', async () => {
            const userA = await authService.register({
                email: 'racea@example.com',
                username: 'race_a',
                password: 'password123',
            });
            const userB = await authService.register({
                email: 'raceb@example.com',
                username: 'race_b',
                password: 'password123',
            });

            const [res1, res2] = await Promise.all([
                roomService.getOrCreateDirectRoom(userA.id, userB.id),
                roomService.getOrCreateDirectRoom(userB.id, userA.id),
            ]);

            expect(res1.roomId).toBe(res2.roomId);
            expect([res1.created, res2.created].sort()).toEqual([false, true]);
            const allRooms = await db.select().from(roomsTable);
            expect(allRooms).toHaveLength(1);

            const { roomId: groupId } = await roomService.createGroupRoom(userA.id, 'Grup Inti', [
                userB.id,
            ]);
            const groupDetail = await roomService.getRoomAndOpponent(
                groupId,
                userA.id,
                new Set([userB.id])
            );
            expect(groupDetail?.type).toBe('group');
            expect(groupDetail?.opponentId).toBeNull();
            expect(groupDetail?.opponentName).toBeNull();
            expect(groupDetail?.opponentDisplayName).toBeNull();
            expect(groupDetail?.opponentAvatarUrl).toBeNull();
            expect(groupDetail?.isOpponentOnline).toBe(false);
        });

        it('broadcastRoomEvent memakai indeks room dan disconnectSessionSockets menyiarkan status offline', async () => {
            const alice = await authService.register({
                email: 'presa@example.com',
                username: 'pres_a',
                password: 'password123',
            });
            const bob = await authService.register({
                email: 'presb@example.com',
                username: 'pres_b',
                password: 'password123',
            });
            const outsider = await authService.register({
                email: 'presc@example.com',
                username: 'pres_c',
                password: 'password123',
            });

            const aliceEvents: string[] = [];
            const bobEvents: string[] = [];
            const outsiderEvents: string[] = [];

            states.set('ws-alice', {
                ws: { send: (d) => aliceEvents.push(d) },
                user: alice,
                sessionId: 'sess-alice',
                subscribedRooms: new Set(['room-shared']),
            });
            onlineUsers.set(alice.id, new Set(['ws-alice']));

            states.set('ws-bob', {
                ws: { send: (d) => bobEvents.push(d) },
                user: bob,
                sessionId: 'sess-bob',
                subscribedRooms: new Set(['room-shared']),
            });
            onlineUsers.set(bob.id, new Set(['ws-bob']));

            states.set('ws-outsider', {
                ws: { send: (d) => outsiderEvents.push(d) },
                user: outsider,
                sessionId: 'sess-outsider',
                subscribedRooms: new Set(['room-other']),
            });
            onlineUsers.set(outsider.id, new Set(['ws-outsider']));

            broadcastRoomEvent('room-shared', {
                type: 'typing:update',
                roomId: 'room-shared',
                userId: alice.id,
                username: alice.username,
                displayName: null,
                isTyping: true,
            });
            expect(bobEvents.some((e) => e.includes('"type":"typing:update"'))).toBe(true);
            expect(outsiderEvents).toHaveLength(0);

            disconnectSessionSockets('sess-alice', 'Sesi dicabut');
            expect(onlineUsers.has(alice.id)).toBe(false);
            expect(
                bobEvents.some(
                    (e) =>
                        e.includes('"type":"presence:update"') &&
                        e.includes(`"userId":"${alice.id}"`) &&
                        e.includes('"isOnline":false')
                )
            ).toBe(true);
            expect(outsiderEvents).toHaveLength(0);
        });
    });

    describe('Anti-IDOR, Pesan, Reaksi & Unggahan', () => {
        it('menolak non-anggota saat mengakses detail room, riwayat pesan, dan file unggahan', async () => {
            const userA = await authService.register({
                email: 'alice1@example.com',
                username: 'alice_1',
                password: 'password123',
            });
            const userB = await authService.register({
                email: 'bob1@example.com',
                username: 'bob_1',
                password: 'password123',
            });
            await authService.register({
                email: 'eve1@example.com',
                username: 'eve_1',
                password: 'password123',
            });

            const { roomId } = await roomService.getOrCreateDirectRoom(userA.id, userB.id);
            await messageService.createMessage({
                roomId,
                userId: userA.id,
                content: 'Pesan rahasia',
            });

            const app = createApp();
            const login = async (identifier: string) => {
                const res = await app.handle(
                    new Request('http://localhost/api/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ identifier, password: 'password123' }),
                    })
                );
                return res.headers.get('set-cookie')!;
            };

            const cookieA = await login('alice_1');
            const cookieEve = await login('eve_1');

            expect(
                (
                    await app.handle(
                        new Request(`http://localhost/api/rooms/${roomId}`, {
                            headers: { Cookie: cookieEve },
                        })
                    )
                ).status
            ).toBe(403);

            expect(
                (
                    await app.handle(
                        new Request(`http://localhost/api/rooms/${roomId}/messages`, {
                            headers: { Cookie: cookieEve },
                        })
                    )
                ).status
            ).toBe(403);

            // Unggah PNG valid oleh Alice
            const form = new FormData();
            form.append('file', new File([VALID_PNG_BYTES], 'foto.png', { type: 'image/png' }));
            const uploadRes = await app.handle(
                new Request(`http://localhost/api/rooms/${roomId}/upload`, {
                    method: 'POST',
                    headers: { Cookie: cookieA },
                    body: form,
                })
            );
            expect(uploadRes.status).toBe(201);
            const uploadJson = await uploadRes.json();
            const attachmentUrl = uploadJson.message.attachmentUrl as string;
            expect(attachmentUrl).toMatch(/^\/uploads\/[a-f0-9-]+\.png$/);

            expect(
                (
                    await app.handle(
                        new Request(`http://localhost${attachmentUrl}`, {
                            headers: { Cookie: cookieA },
                        })
                    )
                ).status
            ).toBe(200);

            expect(
                (
                    await app.handle(
                        new Request(`http://localhost${attachmentUrl}`, {
                            headers: { Cookie: cookieEve },
                        })
                    )
                ).status
            ).toBe(403);
        });

        it('mendukung pagination cursor, balas, edit, hapus, reaksi emoji, dan mute via JSON API', async () => {
            expect(reactionBodySchema.safeParse({ emoji: '👍' }).success).toBe(true);
            expect(reactionBodySchema.safeParse({ emoji: '💀' }).success).toBe(false);
            expect(editMessageBodySchema.safeParse({ content: '   ' }).success).toBe(false);

            const userA = await authService.register({
                email: 'feata@example.com',
                username: 'feat_a',
                password: 'password123',
            });
            const userB = await authService.register({
                email: 'featb@example.com',
                username: 'feat_b',
                password: 'password123',
            });
            await authService.register({
                email: 'feateve@example.com',
                username: 'feat_eve',
                password: 'password123',
            });

            const { roomId } = await roomService.getOrCreateDirectRoom(userA.id, userB.id);
            const firstMsg = await messageService.createMessage({
                roomId,
                userId: userA.id,
                content: 'Halo pertama',
            });
            const replyMsg = await messageService.createMessage({
                roomId,
                userId: userB.id,
                content: 'Balasan untuk halo',
                replyToId: firstMsg.id,
            });

            const app = createApp();
            const login = async (identifier: string) => {
                const res = await app.handle(
                    new Request('http://localhost/api/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ identifier, password: 'password123' }),
                    })
                );
                return res.headers.get('set-cookie')!;
            };

            const cookieA = await login('feat_a');
            const cookieEve = await login('feat_eve');

            // Cursor pagination limit=1
            const page1Res = await app.handle(
                new Request(`http://localhost/api/rooms/${roomId}/messages?limit=1`, {
                    headers: { Cookie: cookieA },
                })
            );
            expect(page1Res.status).toBe(200);
            const page1 = await page1Res.json();
            expect(page1.messages).toHaveLength(1);
            expect(page1.messages[0].id).toBe(replyMsg.id);
            expect(page1.hasMore).toBe(true);
            expect(page1.nextCursor).toBe(replyMsg.id);

            const page2Res = await app.handle(
                new Request(
                    `http://localhost/api/rooms/${roomId}/messages?limit=1&beforeId=${page1.nextCursor}`,
                    { headers: { Cookie: cookieA } }
                )
            );
            const page2 = await page2Res.json();
            expect(page2.messages[0].id).toBe(firstMsg.id);
            expect(page2.hasMore).toBe(false);

            // Edit pesan sendiri berhasil, non-pemilik ditolak
            const editRes = await app.handle(
                new Request(`http://localhost/api/messages/${firstMsg.id}`, {
                    method: 'PATCH',
                    headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ content: 'Halo pertama (revisi)' }),
                })
            );
            expect(editRes.status).toBe(200);
            const editJson = await editRes.json();
            expect(editJson.message.content).toBe('Halo pertama (revisi)');
            expect(editJson.message.editedAt).not.toBeNull();

            expect(
                (
                    await app.handle(
                        new Request(`http://localhost/api/messages/${firstMsg.id}`, {
                            method: 'PATCH',
                            headers: { Cookie: cookieEve, 'Content-Type': 'application/json' },
                            body: JSON.stringify({ content: 'Diretas' }),
                        })
                    )
                ).status
            ).toBe(403);

            // Reaksi emoji toggle
            const reactOn = await app.handle(
                new Request(`http://localhost/api/messages/${replyMsg.id}/react`, {
                    method: 'POST',
                    headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ emoji: '👍' }),
                })
            );
            expect(reactOn.status).toBe(200);
            expect((await reactOn.json()).message.reactions).toEqual([
                { emoji: '👍', userIds: [userA.id] },
            ]);

            // Mute room
            const muteRes = await app.handle(
                new Request(`http://localhost/api/rooms/${roomId}/mute`, {
                    method: 'POST',
                    headers: { Cookie: cookieA },
                })
            );
            expect(muteRes.status).toBe(200);
            expect((await muteRes.json()).isMuted).toBe(true);

            // Soft delete pesan
            const delRes = await app.handle(
                new Request(`http://localhost/api/messages/${firstMsg.id}`, {
                    method: 'DELETE',
                    headers: { Cookie: cookieA },
                })
            );
            expect(delRes.status).toBe(200);
            expect((await delRes.json()).message.deletedAt).not.toBeNull();
        });
    });

    describe('End-to-End Encryption (E2EE) & Anti-Overwrite', () => {
        it('melindungi distribusi kunci room dari penimpaan (overwrite) oleh anggota lain dan mendukung rotasi + lampiran E2EE', async () => {
            const alice = await authService.register({
                email: 'e2ealice@example.com',
                username: 'e2e_alice',
                password: 'password123',
            });
            const bob = await authService.register({
                email: 'e2ebob@example.com',
                username: 'e2e_bob',
                password: 'password123',
            });
            await authService.register({
                email: 'e2eeve@example.com',
                username: 'e2e_eve',
                password: 'password123',
            });

            const { roomId } = await roomService.getOrCreateDirectRoom(alice.id, bob.id);
            const app = createApp();
            const login = async (identifier: string) => {
                const res = await app.handle(
                    new Request('http://localhost/api/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ identifier, password: 'password123' }),
                    })
                );
                return res.headers.get('set-cookie')!;
            };

            const cookieAlice = await login('e2e_alice');
            const cookieBob = await login('e2e_bob');
            const cookieEve = await login('e2e_eve');

            const dummyPub = JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'abc', y: 'def' });
            for (const cookie of [cookieAlice, cookieBob]) {
                expect(
                    (
                        await app.handle(
                            new Request('http://localhost/api/e2ee/keys', {
                                method: 'POST',
                                headers: { Cookie: cookie, 'Content-Type': 'application/json' },
                                body: JSON.stringify({ publicKey: dummyPub }),
                            })
                        )
                    ).status
                ).toBe(200);
            }

            // Non-member ditolak mengakses bundle kunci ruang
            expect(
                (
                    await app.handle(
                        new Request(`http://localhost/api/e2ee/rooms/${roomId}`, {
                            headers: { Cookie: cookieEve },
                        })
                    )
                ).status
            ).toBe(403);

            // Alice distribusikan kunci versi 1
            const distRes = await app.handle(
                new Request(`http://localhost/api/e2ee/rooms/${roomId}/keys`, {
                    method: 'POST',
                    headers: { Cookie: cookieAlice, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        keys: [
                            {
                                userId: alice.id,
                                encryptedKey: 'ivAlice:originalKeyAlice123',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                            {
                                userId: bob.id,
                                encryptedKey: 'ivBob:originalKeyBob12345',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                        ],
                    }),
                })
            );
            expect(distRes.status).toBe(200);
            expect((await distRes.json()).count).toBe(2);

            // Bob tidak boleh bisa menimpa kunci Alice pada keyVersion 1 yang sudah ada
            const overwriteRes = await app.handle(
                new Request(`http://localhost/api/e2ee/rooms/${roomId}/keys`, {
                    method: 'POST',
                    headers: { Cookie: cookieBob, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        keys: [
                            {
                                userId: alice.id,
                                encryptedKey: 'ivEvil:maliciousOverwriteKey',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                        ],
                    }),
                })
            );
            expect(overwriteRes.status).toBe(200);
            expect((await overwriteRes.json()).count).toBe(0);

            // Simulasikan race condition di grup 3 orang: Alice sudah membuat v1 untuk Alice & Bob,
            // lalu Bob (kalah race) mencoba mengirim batch v1 baru termasuk dirinya & Charlie.
            // Server harus menandai conflict=true dan tidak memasukkan kunci split-brain untuk Charlie.
            const charlie = await authService.register({
                email: 'e2echarlie@example.com',
                username: 'e2e_charlie',
                password: 'password123',
            });
            const { roomId: groupRoomId } = await roomService.createGroupRoom(
                alice.id,
                'Grup E2EE',
                [bob.id, charlie.id]
            );
            const aliceGroupDist = await app.handle(
                new Request(`http://localhost/api/e2ee/rooms/${groupRoomId}/keys`, {
                    method: 'POST',
                    headers: { Cookie: cookieAlice, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        keys: [
                            {
                                userId: alice.id,
                                encryptedKey: 'ivA:keyV1ForAlice',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                            {
                                userId: bob.id,
                                encryptedKey: 'ivB:keyV1ForBob',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                        ],
                    }),
                })
            );
            expect(aliceGroupDist.status).toBe(200);
            expect(await aliceGroupDist.json()).toEqual({ ok: true, count: 2, conflict: false });

            const bobCompetingDist = await app.handle(
                new Request(`http://localhost/api/e2ee/rooms/${groupRoomId}/keys`, {
                    method: 'POST',
                    headers: { Cookie: cookieBob, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        keys: [
                            {
                                userId: bob.id,
                                encryptedKey: 'ivCompete:wrongKeyV1ForBob',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                            {
                                userId: charlie.id,
                                encryptedKey: 'ivCompete:wrongKeyV1ForCharlie',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                        ],
                    }),
                })
            );
            expect(bobCompetingDist.status).toBe(200);
            expect(await bobCompetingDist.json()).toEqual({ ok: true, count: 0, conflict: true });

            const groupKeysInDb = await db
                .select()
                .from(roomKeysTable)
                .where(eq(roomKeysTable.roomId, groupRoomId));
            expect(groupKeysInDb).toHaveLength(2);
            expect(groupKeysInDb.some((k) => k.userId === charlie.id)).toBe(false);

            const aliceBundle = await (
                await app.handle(
                    new Request(`http://localhost/api/e2ee/rooms/${roomId}`, {
                        headers: { Cookie: cookieAlice },
                    })
                )
            ).json();
            expect(aliceBundle.myRoomKey.encryptedKey).toBe('ivAlice:originalKeyAlice123');

            // Upload lampiran E2EE dengan magic header E2E1
            const validBlob = new Uint8Array(40);
            validBlob.set([0x45, 0x32, 0x45, 0x31, 0, 0, 0, 1], 0);
            const okForm = new FormData();
            okForm.set('e2ee', '1');
            okForm.set('e2eeType', 'image');
            okForm.set('e2eeName', 'e2e:v1:AAAA:fotoRahasiaCipher');
            okForm.set(
                'file',
                new File([validBlob], 'encrypted.enc', { type: 'application/octet-stream' })
            );
            const uploadRes = await app.handle(
                new Request(`http://localhost/api/rooms/${roomId}/upload`, {
                    method: 'POST',
                    headers: { Cookie: cookieAlice },
                    body: okForm,
                })
            );
            expect(uploadRes.status).toBe(201);
            const uploadJson = await uploadRes.json();
            expect(uploadJson.message.isEncrypted).toBe(true);
            expect(uploadJson.message.attachmentUrl).toMatch(/^\/uploads\/[a-f0-9-]+\.enc$/);
        });
    });

    describe('WebSocket Security & Config Validation', () => {
        const baseProdEnv = {
            NODE_ENV: 'production',
            DB_URL: './data/prod.db',
            COOKIE_SECRET: 'production-cookie-secret-key-min-32-chars',
            S3_ENDPOINT: 'https://s3.ap-southeast-1.amazonaws.com',
            S3_BUCKET: 'chatify-prod',
            S3_ACCESS_KEY_ID: 'key',
            S3_SECRET_ACCESS_KEY: 'secret',
        };

        it('CSP production ketat tanpa unsafe-eval dan hanya mengizinkan wss:', () => {
            const prodCsp = buildCspHeader('production');
            expect(prodCsp).toContain("connect-src 'self' wss:");
            expect(prodCsp).not.toContain(' ws:');
            expect(prodCsp).not.toContain('unsafe-eval');
            expect(prodCsp).not.toContain('unsafe-inline');
        });

        it('envSchema mengizinkan development tanpa S3 dan mewajibkan S3 serta https:// ALLOWED_ORIGINS di production', () => {
            const devNoS3 = envSchema.safeParse({ NODE_ENV: 'development' });
            expect(devNoS3.success).toBe(true);

            const httpOriginInProd = envSchema.safeParse({
                ...baseProdEnv,
                ALLOWED_ORIGINS: 'http://chat.example.com',
            });
            expect(httpOriginInProd.success).toBe(false);

            const validProd = envSchema.safeParse({
                ...baseProdEnv,
                ALLOWED_ORIGINS: 'https://chat.example.com',
            });
            expect(validProd.success).toBe(true);
        });

        it('isAllowedWsOrigin menolak Origin kosong, null, dan cross-origin', () => {
            const makeReq = (origin?: string, host = 'localhost:3000') =>
                new Request(`http://${host}/ws`, {
                    headers: {
                        Host: host,
                        ...(origin !== undefined ? { Origin: origin } : {}),
                    },
                });

            expect(
                isAllowedWsOrigin(makeReq(undefined), {
                    allowedOrigins: [],
                    nodeEnv: 'development',
                })
            ).toBe(false);
            expect(
                isAllowedWsOrigin(makeReq('null'), { allowedOrigins: [], nodeEnv: 'development' })
            ).toBe(false);
            expect(
                isAllowedWsOrigin(makeReq('https://evil.example'), {
                    allowedOrigins: [],
                    nodeEnv: 'development',
                })
            ).toBe(false);
            expect(
                isAllowedWsOrigin(makeReq('http://localhost:3000'), {
                    allowedOrigins: [],
                    nodeEnv: 'development',
                })
            ).toBe(true);
        });

        it('createWsToken dan verifyWsToken memvalidasi tanda tangan & masa berlaku', () => {
            const token = createWsToken('sess-1', 'user-1', { ttlMs: 1000, nowMs: 5000 });
            expect(verifyWsToken(token, 'sess-1', 'user-1', { nowMs: 5500 })).toBe(true);
            expect(verifyWsToken(token, 'sess-2', 'user-1', { nowMs: 5500 })).toBe(false);
            expect(verifyWsToken(token, 'sess-1', 'user-1', { nowMs: 7000 })).toBe(false);
        });
    });
});
