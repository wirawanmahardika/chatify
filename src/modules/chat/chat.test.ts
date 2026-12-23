import { beforeEach, describe, expect, it } from 'bun:test';
import { buildCspHeader, createApp } from '../../app';
import { envSchema } from '../../config';
import {
    db,
    friendshipsTable,
    messageReactionsTable,
    messagesTable,
    roomMembersTable,
    roomsTable,
    sessionsTable,
    usersTable,
} from '../../infra/db';
import { authService } from '../auth/service';
import { createWsToken, verifyWsToken } from '../auth/session';
import { contactService } from '../contacts/service';
import {
    createGroupBodySchema,
    editMessageBodySchema,
    reactionBodySchema,
    sendMessageSchema,
    wsIncomingMessageSchema,
} from './model';
import { ChatServiceError, chatService } from './service';
import { ChatPage } from './views';
import { buildWsConnectUrl, isAllowedWsOrigin } from './wsSecurity';

describe('Chat Module', () => {
    beforeEach(async () => {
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
            const emptyRes = sendMessageSchema.safeParse({ roomId: 'room-1', content: '   ' });
            expect(emptyRes.success).toBe(false);

            const longRes = sendMessageSchema.safeParse({
                roomId: 'room-1',
                content: 'a'.repeat(1001),
            });
            expect(longRes.success).toBe(false);
        });

        it('memvalidasi payload WebSocket chatting', () => {
            const valid = wsIncomingMessageSchema.safeParse({
                type: 'chatting',
                roomId: 'room-1',
                message: 'Halo dunia',
            });
            expect(valid.success).toBe(true);

            const invalid = wsIncomingMessageSchema.safeParse({
                type: 'unknown',
                roomId: 'room-1',
                message: 'Halo',
            });
            expect(invalid.success).toBe(false);
        });

        it('memvalidasi payload typing WebSocket dan pembuatan grup', () => {
            expect(
                wsIncomingMessageSchema.safeParse({
                    type: 'typing',
                    roomId: 'room-1',
                    isTyping: true,
                }).success
            ).toBe(true);

            const invalidGroup = createGroupBodySchema.safeParse({ name: 'A' });
            expect(invalidGroup.success).toBe(false);
        });
    });

    describe('Room & Group Service', () => {
        it('mencegah DM saat pengguna saling memblokir dan membuka kembali setelah unblock', async () => {
            const userA = await authService.register({
                username: 'rani_1',
                password: 'password123',
            });
            const userB = await authService.register({
                username: 'doni_2',
                password: 'password123',
            });

            await contactService.addFriendship(userA.id, userB.id);
            await contactService.updateStatusFriendship(userB.id, userA.id, 'accepted');

            const roomId = await chatService.getOrCreateDirectRoom(userA.id, userB.id);
            expect(await chatService.canSendMessageInRoom(userA.id, roomId)).toBe(true);

            await contactService.blockUser(userA.id, userB.id);
            expect(await chatService.canSendMessageInRoom(userA.id, roomId)).toBe(false);
            expect(await chatService.canSendMessageInRoom(userB.id, roomId)).toBe(false);

            await expect(chatService.getOrCreateDirectRoom(userB.id, userA.id)).rejects.toThrow(
                ChatServiceError
            );

            await contactService.unblockUser(userA.id, userB.id);
            expect(await chatService.canSendMessageInRoom(userA.id, roomId)).toBe(true);
        });

        it('dapat membuat grup, mengelola anggota dengan otorisasi, dan menghitung unread count', async () => {
            const owner = await authService.register({
                username: 'owner_g',
                password: 'password123',
            });
            const member = await authService.register({
                username: 'member_g',
                password: 'password123',
            });
            const extra = await authService.register({
                username: 'extra_g',
                password: 'password123',
            });

            const groupId = await chatService.createGroupRoom(owner.id, 'Grup Belajar', [
                member.id,
            ]);
            const details = await chatService.getGroupDetails(groupId, owner.id);
            expect(details.room.name).toBe('Grup Belajar');
            expect(details.members).toHaveLength(2);

            await expect(chatService.addGroupMember(groupId, member.id, extra.id)).rejects.toThrow(
                ChatServiceError
            );

            await chatService.addGroupMember(groupId, owner.id, extra.id);
            expect((await chatService.getGroupDetails(groupId, owner.id)).members).toHaveLength(3);

            await chatService.createMessage({
                roomId: groupId,
                userId: owner.id,
                content: 'Halo semuanya!',
            });

            const memberRoomsBefore = await chatService.getUserRooms(member.id);
            expect(memberRoomsBefore[0].unreadCount).toBe(1);

            await chatService.markRoomAsRead(groupId, member.id);
            const memberRoomsAfter = await chatService.getUserRooms(member.id);
            expect(memberRoomsAfter[0].unreadCount).toBe(0);

            await chatService.removeGroupMember(groupId, extra.id, extra.id);
            expect((await chatService.getGroupDetails(groupId, owner.id)).members).toHaveLength(2);
        });
    });

    describe('Anti-IDOR Security Regression', () => {
        it('menolak user yang bukan anggota room saat mengakses GET /room/:roomId dan GET /messages/:roomId', async () => {
            const userA = await authService.register({
                username: 'alice_1',
                password: 'password123',
            });
            const userB = await authService.register({
                username: 'bob_1',
                password: 'password123',
            });
            await authService.register({ username: 'eve_1', password: 'password123' });

            const roomId = await chatService.getOrCreateDirectRoom(userA.id, userB.id);
            await chatService.createMessage({
                roomId,
                userId: userA.id,
                content: 'Pesan rahasia',
            });

            const app = createApp();
            const eveLoginRes = await app.handle(
                new Request('http://localhost/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username: 'eve_1', password: 'password123' }),
                })
            );
            const cookieHeader = eveLoginRes.headers.get('set-cookie')!;

            const roomRes = await app.handle(
                new Request(`http://localhost/room/${roomId}`, {
                    headers: { Cookie: cookieHeader },
                })
            );
            expect(roomRes.status).toBe(403);

            const messagesRes = await app.handle(
                new Request(`http://localhost/messages/${roomId}?beforeId=999`, {
                    headers: { Cookie: cookieHeader },
                })
            );
            expect(messagesRes.status).toBe(403);
        });

        it('mengunggah file gambar ke room dan menolak akses file oleh non-anggota (Anti-IDOR)', async () => {
            const userA = await authService.register({ username: 'up_a', password: 'password123' });
            const userB = await authService.register({ username: 'up_b', password: 'password123' });
            await authService.register({ username: 'up_eve', password: 'password123' });

            const roomId = await chatService.getOrCreateDirectRoom(userA.id, userB.id);
            const app = createApp();

            const loginA = await app.handle(
                new Request('http://localhost/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username: 'up_a', password: 'password123' }),
                })
            );
            const cookieA = loginA.headers.get('set-cookie')!;

            const loginEve = await app.handle(
                new Request('http://localhost/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username: 'up_eve', password: 'password123' }),
                })
            );
            const cookieEve = loginEve.headers.get('set-cookie')!;

            const form = new FormData();
            form.append('file', new File(['fake-png-data'], 'foto.png', { type: 'image/png' }));

            const uploadRes = await app.handle(
                new Request(`http://localhost/room/${roomId}/upload`, {
                    method: 'POST',
                    headers: { Cookie: cookieA },
                    body: form,
                })
            );
            expect(uploadRes.status).toBe(204);

            const history = await chatService.getRoomHistory(roomId, 5);
            expect(history[0].type).toBe('image');
            expect(history[0].attachmentUrl).toMatch(/^\/uploads\/[a-f0-9-]+\.png$/);

            const memberDownload = await app.handle(
                new Request(`http://localhost${history[0].attachmentUrl}`, {
                    headers: { Cookie: cookieA },
                })
            );
            expect(memberDownload.status).toBe(200);

            const eveDownload = await app.handle(
                new Request(`http://localhost${history[0].attachmentUrl}`, {
                    headers: { Cookie: cookieEve },
                })
            );
            expect(eveDownload.status).toBe(403);
        });

        it('mendukung balas, edit, hapus, reaksi emoji, pencarian pesan, mute, dan pagination cursor ID', async () => {
            expect(reactionBodySchema.safeParse({ emoji: '👍' }).success).toBe(true);
            expect(reactionBodySchema.safeParse({ emoji: '💀' }).success).toBe(false);
            expect(editMessageBodySchema.safeParse({ content: '   ' }).success).toBe(false);

            const userA = await authService.register({
                username: 'feat_a',
                password: 'password123',
            });
            const userB = await authService.register({
                username: 'feat_b',
                password: 'password123',
            });
            await authService.register({ username: 'feat_eve', password: 'password123' });

            const roomId = await chatService.getOrCreateDirectRoom(userA.id, userB.id);
            const firstMsg = await chatService.createMessage({
                roomId,
                userId: userA.id,
                content: 'Halo pertama',
            });
            const replyMsg = await chatService.createMessage({
                roomId,
                userId: userB.id,
                content: 'Balasan untuk halo',
                replyToId: firstMsg.id,
            });

            const loaded = await chatService.getChatMessages(roomId, { limit: 10 });
            expect(loaded).toHaveLength(2);
            expect(loaded[1].replyTo?.id).toBe(firstMsg.id);
            expect(loaded[1].replyTo?.content).toBe('Halo pertama');

            // Cursor pagination berbasis beforeId
            const older = await chatService.getChatMessages(roomId, {
                limit: 10,
                beforeId: replyMsg.id,
            });
            expect(older.map((m) => m.id)).toEqual([firstMsg.id]);

            const app = createApp();
            const loginA = await app.handle(
                new Request('http://localhost/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username: 'feat_a', password: 'password123' }),
                })
            );
            const cookieA = loginA.headers.get('set-cookie')!;

            const loginEve = await app.handle(
                new Request('http://localhost/auth/login', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({ username: 'feat_eve', password: 'password123' }),
                })
            );
            const cookieEve = loginEve.headers.get('set-cookie')!;

            // Edit pesan sendiri berhasil, non-pemilik ditolak
            const editRes = await app.handle(
                new Request(`http://localhost/message/${firstMsg.id}`, {
                    method: 'PATCH',
                    headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ content: 'Halo pertama (revisi)' }),
                })
            );
            expect(editRes.status).toBe(200);
            const editHtml = await editRes.text();
            expect(editHtml).toContain('Halo pertama (revisi)');
            expect(editHtml).toContain('(diedit)');

            const eveEditRes = await app.handle(
                new Request(`http://localhost/message/${firstMsg.id}`, {
                    method: 'PATCH',
                    headers: { Cookie: cookieEve, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ content: 'Diretas' }),
                })
            );
            expect(eveEditRes.status).toBe(403);

            // Reaksi emoji toggle
            const reactOn = await app.handle(
                new Request(`http://localhost/message/${replyMsg.id}/react`, {
                    method: 'POST',
                    headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ emoji: '👍' }),
                })
            );
            expect(reactOn.status).toBe(200);
            expect(await reactOn.text()).toContain('👍');

            const afterReact = await chatService.getChatMessageById(replyMsg.id);
            expect(afterReact?.reactions).toEqual([{ emoji: '👍', userIds: [userA.id] }]);

            // Toggle ulang emoji sama → terhapus
            await chatService.toggleReaction(replyMsg.id, userA.id, '👍');
            const afterUnreact = await chatService.getChatMessageById(replyMsg.id);
            expect(afterUnreact?.reactions).toEqual([]);

            // Pencarian pesan di dalam room & Anti-IDOR
            const searchRes = await app.handle(
                new Request(`http://localhost/room/${roomId}/search?q=revisi`, {
                    headers: { Cookie: cookieA },
                })
            );
            expect(searchRes.status).toBe(200);
            expect(await searchRes.text()).toContain('Halo pertama (revisi)');

            const eveSearchRes = await app.handle(
                new Request(`http://localhost/room/${roomId}/search?q=revisi`, {
                    headers: { Cookie: cookieEve },
                })
            );
            expect(eveSearchRes.status).toBe(403);

            // Mute room
            const muteRes = await app.handle(
                new Request(`http://localhost/room/${roomId}/mute`, {
                    method: 'POST',
                    headers: { Cookie: cookieA },
                })
            );
            expect(muteRes.status).toBe(200);
            const roomsA = await chatService.getUserRooms(userA.id);
            expect(roomsA[0].isMuted).toBe(true);

            // Hapus pesan (soft delete)
            const delRes = await app.handle(
                new Request(`http://localhost/message/${firstMsg.id}`, {
                    method: 'DELETE',
                    headers: { Cookie: cookieA },
                })
            );
            expect(delRes.status).toBe(200);
            expect(await delRes.text()).toContain('Pesan telah dihapus');

            // Upload non-gambar menyertakan Content-Disposition: attachment
            const txtForm = new FormData();
            txtForm.append('file', new File(['halo teks'], 'catatan.txt', { type: 'text/plain' }));
            const txtUploadRes = await app.handle(
                new Request(`http://localhost/room/${roomId}/upload`, {
                    method: 'POST',
                    headers: { Cookie: cookieA },
                    body: txtForm,
                })
            );
            expect(txtUploadRes.status).toBe(204);
            const latest = await chatService.getRoomHistory(roomId, 1);
            const txtDownload = await app.handle(
                new Request(`http://localhost${latest[0].attachmentUrl}`, {
                    headers: { Cookie: cookieA },
                })
            );
            expect(txtDownload.status).toBe(200);
            expect(txtDownload.headers.get('Content-Disposition')).toContain('attachment');
        });
    });

    describe('End-to-End Encryption (E2EE)', () => {
        it('mengelola kunci identitas, distribusi kunci ruang, anti-IDOR, dan merender ciphertext dengan aman', async () => {
            const alice = await authService.register({
                username: 'e2e_alice',
                password: 'password123',
            });
            const bob = await authService.register({
                username: 'e2e_bob',
                password: 'password123',
            });
            await authService.register({ username: 'e2e_eve', password: 'password123' });

            await contactService.addFriendship(alice.id, bob.id);
            await contactService.updateStatusFriendship(bob.id, alice.id, 'accepted');
            const roomId = await chatService.getOrCreateDirectRoom(alice.id, bob.id);

            const app = createApp();
            const login = async (username: string) => {
                const res = await app.handle(
                    new Request('http://localhost/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ username, password: 'password123' }),
                    })
                );
                return res.headers.get('set-cookie')!;
            };

            const cookieAlice = await login('e2e_alice');
            const cookieBob = await login('e2e_bob');
            const cookieEve = await login('e2e_eve');

            // Generate real ECDH P-256 keys using Web Crypto in Bun
            const aliceKp = await crypto.subtle.generateKey(
                { name: 'ECDH', namedCurve: 'P-256' },
                true,
                ['deriveKey']
            );
            const bobKp = await crypto.subtle.generateKey(
                { name: 'ECDH', namedCurve: 'P-256' },
                true,
                ['deriveKey']
            );
            const alicePubStr = JSON.stringify(
                await crypto.subtle.exportKey('jwk', aliceKp.publicKey)
            );
            const bobPubStr = JSON.stringify(await crypto.subtle.exportKey('jwk', bobKp.publicKey));

            const saveAliceRes = await app.handle(
                new Request('http://localhost/e2ee/keys', {
                    method: 'POST',
                    headers: { Cookie: cookieAlice, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ publicKey: alicePubStr }),
                })
            );
            expect(saveAliceRes.status).toBe(200);

            const saveBobRes = await app.handle(
                new Request('http://localhost/e2ee/keys', {
                    method: 'POST',
                    headers: { Cookie: cookieBob, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ publicKey: bobPubStr }),
                })
            );
            expect(saveBobRes.status).toBe(200);

            // Eve (non-member) ditolak mengakses kunci ruang
            const eveBundleRes = await app.handle(
                new Request(`http://localhost/e2ee/room/${roomId}`, {
                    headers: { Cookie: cookieEve },
                })
            );
            expect(eveBundleRes.status).toBe(403);

            // Alice mendistribusikan kunci ruang untuk Alice & Bob
            const distRes = await app.handle(
                new Request(`http://localhost/e2ee/room/${roomId}/keys`, {
                    method: 'POST',
                    headers: { Cookie: cookieAlice, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        keys: [
                            {
                                userId: alice.id,
                                encryptedKey: 'ivAlice:cipherAliceKey123',
                                senderPublicKey: alicePubStr,
                                keyVersion: 1,
                            },
                            {
                                userId: bob.id,
                                encryptedKey: 'ivBob:cipherBobKey123456',
                                senderPublicKey: alicePubStr,
                                keyVersion: 1,
                            },
                        ],
                    }),
                })
            );
            expect(distRes.status).toBe(200);

            const bobBundleRes = await app.handle(
                new Request(`http://localhost/e2ee/room/${roomId}`, {
                    headers: { Cookie: cookieBob },
                })
            );
            expect(bobBundleRes.status).toBe(200);
            const bobBundle = await bobBundleRes.json();
            expect(bobBundle.myRoomKey?.encryptedKey).toBe('ivBob:cipherBobKey123456');

            // Simpan pesan terenkripsi e2e:v1:...
            const cipherEnvelope = 'e2e:v1:AAAAAAAAAAAAAAAA:BBBBBBBBBBBBBBBBBBBB';
            const created = await chatService.createMessage({
                roomId,
                userId: alice.id,
                content: cipherEnvelope,
            });
            expect(created.isEncrypted).toBe(true);

            // HTML room merender atribut data-e2e-cipher untuk didekripsi di browser
            const roomRes = await app.handle(
                new Request(`http://localhost/room/${roomId}`, {
                    headers: { Cookie: cookieBob },
                })
            );
            expect(roomRes.status).toBe(200);
            const html = await roomRes.text();
            expect(html).toContain(`data-e2e-cipher="${cipherEnvelope}"`);
            expect(html).toContain('🔒 E2EE');

            // Simpan & ambil cadangan kunci terenkripsi (encryptedPrivateKey)
            const backupEnvelope = JSON.stringify({
                v: 1,
                iter: 600000,
                salt: 'c2FsdA==',
                iv: 'aXY=',
                cipher: 'Y2lwaGVy',
            });
            const saveBackupRes = await app.handle(
                new Request('http://localhost/e2ee/keys', {
                    method: 'POST',
                    headers: { Cookie: cookieAlice, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        publicKey: alicePubStr,
                        encryptedPrivateKey: backupEnvelope,
                    }),
                })
            );
            expect(saveBackupRes.status).toBe(200);

            const meRes = await app.handle(
                new Request('http://localhost/e2ee/me', {
                    headers: { Cookie: cookieAlice },
                })
            );
            expect(meRes.status).toBe(200);
            expect((await meRes.json()).hasBackup).toBe(true);

            const backupRes = await app.handle(
                new Request('http://localhost/e2ee/backup', {
                    headers: { Cookie: cookieAlice },
                })
            );
            expect(backupRes.status).toBe(200);
            expect((await backupRes.json()).encryptedPrivateKey).toBe(backupEnvelope);

            // Halaman profil menampilkan status cadangan aktif
            const profileRes = await app.handle(
                new Request('http://localhost/profile', {
                    headers: { Cookie: cookieAlice },
                })
            );
            expect(profileRes.status).toBe(200);
            expect(await profileRes.text()).toContain('Cadangan Aktif');

            // Form edit pesan terenkripsi tidak membocorkan ciphertext ke value input
            const editFormRes = await app.handle(
                new Request(`http://localhost/message/${created.id}/edit`, {
                    headers: { Cookie: cookieAlice },
                })
            );
            expect(editFormRes.status).toBe(200);
            const editFormHtml = await editFormRes.text();
            expect(editFormHtml).toContain('data-e2ee-edit-form="true"');
            expect(editFormHtml).toContain(`data-e2e-room="${roomId}"`);
            expect(editFormHtml).toContain(`data-e2e-input-cipher="${cipherEnvelope}"`);
            expect(editFormHtml).not.toContain(`value="${cipherEnvelope}"`);

            // PATCH edit pesan dengan ciphertext baru (>1000 karakter) tetap diterima & terenkripsi
            const updatedCipher = `e2e:v1:CCCCCCCCCCCCCCCC:${'D'.repeat(1200)}`;
            const patchRes = await app.handle(
                new Request(`http://localhost/message/${created.id}`, {
                    method: 'PATCH',
                    headers: {
                        Cookie: cookieAlice,
                        'Content-Type': 'application/x-www-form-urlencoded',
                    },
                    body: new URLSearchParams({ content: updatedCipher }),
                })
            );
            expect(patchRes.status).toBe(200);
            const patchHtml = await patchRes.text();
            expect(patchHtml).toContain(`data-e2e-cipher="${updatedCipher}"`);
            expect(patchHtml).toContain('(diedit)');

            const updatedMsg = await chatService.getChatMessageById(created.id);
            expect(updatedMsg?.content).toBe(updatedCipher);
            expect(updatedMsg?.editedAt).not.toBeNull();

            // Asset JS E2EE tersaji dengan status 200
            const jsRes = await app.handle(new Request('http://localhost/public/js/e2ee.js'));
            expect(jsRes.status).toBe(200);
            expect(jsRes.headers.get('Content-Type')).toContain('application/javascript');
        });

        it('merotasi versi kunci grup saat anggota keluar serta mendukung lampiran gambar/file E2EE', async () => {
            const alice = await authService.register({
                username: 'rot_alice',
                password: 'password123',
            });
            const bob = await authService.register({
                username: 'rot_bob',
                password: 'password123',
            });
            const eve = await authService.register({
                username: 'rot_eve',
                password: 'password123',
            });

            const app = createApp();
            const login = async (username: string) => {
                const res = await app.handle(
                    new Request('http://localhost/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ username, password: 'password123' }),
                    })
                );
                return res.headers.get('set-cookie')!;
            };

            const cookieAlice = await login('rot_alice');
            const cookieBob = await login('rot_bob');
            const cookieEve = await login('rot_eve');

            await contactService.addFriendship(alice.id, bob.id);
            await contactService.updateStatusFriendship(bob.id, alice.id, 'accepted');
            await contactService.addFriendship(alice.id, eve.id);
            await contactService.updateStatusFriendship(eve.id, alice.id, 'accepted');

            const groupId = await chatService.createGroupRoom(alice.id, 'Grup Rahasia', [
                bob.id,
                eve.id,
            ]);

            const dummyPub = JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'abc', y: 'def' });
            for (const cookie of [cookieAlice, cookieBob, cookieEve]) {
                await app.handle(
                    new Request('http://localhost/e2ee/keys', {
                        method: 'POST',
                        headers: { Cookie: cookie, 'Content-Type': 'application/json' },
                        body: JSON.stringify({ publicKey: dummyPub }),
                    })
                );
            }

            // Distribusi kunci versi 1 untuk Alice, Bob, Eve
            const distV1 = await app.handle(
                new Request(`http://localhost/e2ee/room/${groupId}/keys`, {
                    method: 'POST',
                    headers: { Cookie: cookieAlice, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        keys: [
                            {
                                userId: alice.id,
                                encryptedKey: 'iv1:aliceKeyV1',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                            {
                                userId: bob.id,
                                encryptedKey: 'iv1:bobKeyV1xx',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                            {
                                userId: eve.id,
                                encryptedKey: 'iv1:eveKeyV1xx',
                                senderPublicKey: dummyPub,
                                keyVersion: 1,
                            },
                        ],
                    }),
                })
            );
            expect(distV1.status).toBe(200);

            // Keluarkan Eve -> versi kunci ruang otomatis naik menjadi 2
            const removeRes = await app.handle(
                new Request(`http://localhost/group/${groupId}/members/${eve.id}`, {
                    method: 'DELETE',
                    headers: { Cookie: cookieAlice },
                })
            );
            expect(removeRes.status).toBe(200);

            // Eve tidak bisa lagi mengambil bundle kunci ruang
            const eveBlocked = await app.handle(
                new Request(`http://localhost/e2ee/room/${groupId}`, {
                    headers: { Cookie: cookieEve },
                })
            );
            expect(eveBlocked.status).toBe(403);

            // Alice melihat currentKeyVersion === 2, myRoomKey === null, tetapi myRoomKeys tetap menyimpan v1
            const aliceBundleAfter = await (
                await app.handle(
                    new Request(`http://localhost/e2ee/room/${groupId}`, {
                        headers: { Cookie: cookieAlice },
                    })
                )
            ).json();
            expect(aliceBundleAfter.currentKeyVersion).toBe(2);
            expect(aliceBundleAfter.myRoomKey).toBeNull();
            expect(aliceBundleAfter.myRoomKeys).toHaveLength(1);
            expect(aliceBundleAfter.myRoomKeys[0].keyVersion).toBe(1);

            // Distribusi kunci versi 2 hanya untuk Alice & Bob
            const distV2 = await app.handle(
                new Request(`http://localhost/e2ee/room/${groupId}/keys`, {
                    method: 'POST',
                    headers: { Cookie: cookieAlice, 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        keys: [
                            {
                                userId: alice.id,
                                encryptedKey: 'iv2:aliceKeyV2',
                                senderPublicKey: dummyPub,
                                keyVersion: 2,
                            },
                            {
                                userId: bob.id,
                                encryptedKey: 'iv2:bobKeyV2xx',
                                senderPublicKey: dummyPub,
                                keyVersion: 2,
                            },
                        ],
                    }),
                })
            );
            expect(distV2.status).toBe(200);

            // Bob sekarang memiliki v1 (untuk pesan lama) dan v2 (untuk pesan baru)
            const bobBundleV2 = await (
                await app.handle(
                    new Request(`http://localhost/e2ee/room/${groupId}`, {
                        headers: { Cookie: cookieBob },
                    })
                )
            ).json();
            expect(bobBundleV2.currentKeyVersion).toBe(2);
            expect(bobBundleV2.myRoomKey?.keyVersion).toBe(2);
            expect(bobBundleV2.myRoomKeys).toHaveLength(2);

            // Pesan terenkripsi v2 diterima & tidak muncul di pencarian SQL LIKE server
            const v2Cipher = 'e2e:v2:AAAAAAAAAAAAAAAA:SECRETBASE64TOKEN';
            const msgV2 = await chatService.createMessage({
                roomId: groupId,
                userId: alice.id,
                content: v2Cipher,
            });
            expect(msgV2.isEncrypted).toBe(true);
            const searchRes = await chatService.searchMessages(groupId, 'SECRETBASE64');
            expect(searchRes).toHaveLength(0);

            // Upload lampiran E2EE dengan magic header tidak valid ditolak (400)
            const badForm = new FormData();
            badForm.set('e2ee', '1');
            badForm.set('e2eeType', 'image');
            badForm.set('e2eeName', 'e2e:v2:AAAA:BBBB');
            badForm.set(
                'file',
                new File([new Uint8Array(32)], 'bad.enc', { type: 'application/octet-stream' })
            );
            const badUploadRes = await app.handle(
                new Request(`http://localhost/room/${groupId}/upload`, {
                    method: 'POST',
                    headers: { Cookie: cookieAlice },
                    body: badForm,
                })
            );
            expect(badUploadRes.status).toBe(400);

            // Upload lampiran gambar E2EE valid (header "E2E1" + version + IV + cipher)
            const validBlob = new Uint8Array(40);
            validBlob.set([0x45, 0x32, 0x45, 0x31, 0, 0, 0, 2], 0);
            const okForm = new FormData();
            okForm.set('e2ee', '1');
            okForm.set('e2eeType', 'image');
            okForm.set('e2eeName', 'e2e:v2:AAAA:fotoRahasiaCipher');
            okForm.set(
                'file',
                new File([validBlob], 'encrypted.enc', { type: 'application/octet-stream' })
            );
            const okUploadRes = await app.handle(
                new Request(`http://localhost/room/${groupId}/upload`, {
                    method: 'POST',
                    headers: { Cookie: cookieAlice },
                    body: okForm,
                })
            );
            expect(okUploadRes.status).toBe(204);

            // HTML room merender placeholder lampiran terenkripsi (.enc)
            const roomHtml = await (
                await app.handle(
                    new Request(`http://localhost/room/${groupId}`, {
                        headers: { Cookie: cookieBob },
                    })
                )
            ).text();
            expect(roomHtml).toContain('data-e2e-attachment-type="image"');
            const matchUrl = roomHtml.match(/data-e2e-attachment-url="(\/uploads\/[^"]+\.enc)"/);
            expect(matchUrl).not.toBeNull();
            const encUrl = matchUrl![1];

            // Bob (anggota) boleh mengunduh .enc; Eve (sudah keluar) ditolak 403
            const bobFetchEnc = await app.handle(
                new Request(`http://localhost${encUrl}`, { headers: { Cookie: cookieBob } })
            );
            expect(bobFetchEnc.status).toBe(200);

            const eveFetchEnc = await app.handle(
                new Request(`http://localhost${encUrl}`, { headers: { Cookie: cookieEve } })
            );
            expect(eveFetchEnc.status).toBe(403);

            // Reset kunci E2EE Alice: ganti publicKey, hapus cadangan & room_keys lama, naikkan versi ruang
            const newAlicePub = JSON.stringify({ kty: 'EC', crv: 'P-256', x: 'newX', y: 'newY' });
            const resetRes = await app.handle(
                new Request('http://localhost/e2ee/reset', {
                    method: 'POST',
                    headers: { Cookie: cookieAlice, 'Content-Type': 'application/json' },
                    body: JSON.stringify({ publicKey: newAlicePub }),
                })
            );
            expect(resetRes.status).toBe(200);
            const resetJson = await resetRes.json();
            expect(resetJson.ok).toBe(true);
            expect(resetJson.rotatedRooms).toBeGreaterThanOrEqual(1);

            const aliceMeAfterReset = await (
                await app.handle(
                    new Request('http://localhost/e2ee/me', { headers: { Cookie: cookieAlice } })
                )
            ).json();
            expect(aliceMeAfterReset.publicKey).toBe(newAlicePub);
            expect(aliceMeAfterReset.hasBackup).toBe(false);

            const aliceBundleAfterReset = await (
                await app.handle(
                    new Request(`http://localhost/e2ee/room/${groupId}`, {
                        headers: { Cookie: cookieAlice },
                    })
                )
            ).json();
            expect(aliceBundleAfterReset.currentKeyVersion).toBe(3);
            expect(aliceBundleAfterReset.myRoomKeys).toHaveLength(0);

            // Bob tetap menyimpan kunci lama (v1 & v2) untuk membaca riwayat lama
            const bobBundleAfterReset = await (
                await app.handle(
                    new Request(`http://localhost/e2ee/room/${groupId}`, {
                        headers: { Cookie: cookieBob },
                    })
                )
            ).json();
            expect(bobBundleAfterReset.currentKeyVersion).toBe(3);
            expect(bobBundleAfterReset.myRoomKeys).toHaveLength(2);

            // Halaman obrolan & profil menyediakan tombol reset kunci E2EE
            const homeHtml = await (
                await app.handle(
                    new Request('http://localhost/', { headers: { Cookie: cookieAlice } })
                )
            ).text();
            expect(homeHtml).toContain('data-e2ee-reset-btn="true"');
            expect(roomHtml).toContain('data-msg-body="true"');
        });
    });

    describe('WebSocket Security (WSS in Production)', () => {
        const baseProdEnv = {
            NODE_ENV: 'production',
            DB_URL: './data/prod.db',
            COOKIE_SECRET: 'production-cookie-secret-key-min-32-chars',
            S3_ENDPOINT: 'https://s3.ap-southeast-1.amazonaws.com',
            S3_BUCKET: 'chatify-prod',
            S3_ACCESS_KEY_ID: 'key',
            S3_SECRET_ACCESS_KEY: 'secret',
        };

        it('CSP hanya mengizinkan wss: pada production dan tetap mengizinkan ws: wss: di development', () => {
            const prodCsp = buildCspHeader('production');
            expect(prodCsp).toContain("connect-src 'self' wss:");
            expect(prodCsp).not.toContain(' ws:');

            const devCsp = buildCspHeader('development');
            expect(devCsp).toContain("connect-src 'self' ws: wss:");
        });

        it('envSchema menolak WS_URL non-wss pada production dan menerima wss:// yang valid', () => {
            const wsInProd = envSchema.safeParse({
                ...baseProdEnv,
                WS_URL: 'ws://chat.example.com/ws',
            });
            expect(wsInProd.success).toBe(false);
            if (!wsInProd.success) {
                expect(wsInProd.error.issues[0]?.message).toContain('wss://');
            }

            const invalidScheme = envSchema.safeParse({
                ...baseProdEnv,
                WS_URL: 'https://chat.example.com/ws',
            });
            expect(invalidScheme.success).toBe(false);

            const validWss = envSchema.safeParse({
                ...baseProdEnv,
                WS_URL: 'wss://chat.example.com/ws',
            });
            expect(validWss.success).toBe(true);
            if (validWss.success) {
                expect(validWss.data.WS_URL).toBe('wss://chat.example.com/ws');
            }
        });

        it('ChatPage merender hx-ws:connect secara eksplisit saat wsUrl diberikan', async () => {
            const dummyUser = {
                id: 'user-1',
                username: 'alice',
                passwordHash: 'hash',
                presenceStatus: 'online' as const,
                email: null,
                bio: null,
                avatarUrl: null,
                friendCode: 'ALICE123',
                lastSeenAt: null,
                createdAt: new Date(),
                updatedAt: new Date(),
            };

            const defaultHtml = await ChatPage({
                user: dummyUser,
                userRooms: [],
                availableUsers: [],
            });
            expect(defaultHtml).toContain('hx-ws:connect="/ws"');

            const explicitHtml = await ChatPage({
                user: dummyUser,
                userRooms: [],
                availableUsers: [],
                wsUrl: 'wss://chat.example.com/ws',
            });
            expect(explicitHtml).toContain('hx-ws:connect="wss://chat.example.com/ws"');
        });
    });

    describe('CSWSH Prevention (Origin, SameSite Cookie, Explicit WS Token)', () => {
        const baseProdEnv = {
            NODE_ENV: 'production',
            DB_URL: './data/prod.db',
            COOKIE_SECRET: 'production-cookie-secret-key-min-32-chars',
            S3_ENDPOINT: 'https://s3.ap-southeast-1.amazonaws.com',
            S3_BUCKET: 'chatify-prod',
            S3_ACCESS_KEY_ID: 'key',
            S3_SECRET_ACCESS_KEY: 'secret',
        };

        it('envSchema memvalidasi ALLOWED_ORIGINS dan mewajibkan https:// di production', () => {
            const invalidPath = envSchema.safeParse({
                ...baseProdEnv,
                ALLOWED_ORIGINS: 'https://chat.example.com/ws',
            });
            expect(invalidPath.success).toBe(false);

            const httpInProd = envSchema.safeParse({
                ...baseProdEnv,
                ALLOWED_ORIGINS: 'http://chat.example.com',
            });
            expect(httpInProd.success).toBe(false);
            if (!httpInProd.success) {
                expect(httpInProd.error.issues[0]?.message).toContain('https://');
            }

            const validOrigins = envSchema.safeParse({
                ...baseProdEnv,
                ALLOWED_ORIGINS: 'https://chat.example.com, https://app.example.com',
            });
            expect(validOrigins.success).toBe(true);
            if (validOrigins.success) {
                expect(validOrigins.data.ALLOWED_ORIGINS).toEqual([
                    'https://chat.example.com',
                    'https://app.example.com',
                ]);
            }
        });

        it('isAllowedWsOrigin menolak Origin kosong, null, cross-origin, dan http di production', () => {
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
                isAllowedWsOrigin(makeReq('http://localhost:3000.evil.example'), {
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

            // Production wajib https://
            expect(
                isAllowedWsOrigin(makeReq('http://chat.example.com', 'chat.example.com'), {
                    allowedOrigins: [],
                    nodeEnv: 'production',
                })
            ).toBe(false);
            expect(
                isAllowedWsOrigin(makeReq('https://chat.example.com', 'chat.example.com'), {
                    allowedOrigins: [],
                    nodeEnv: 'production',
                })
            ).toBe(true);

            // Allowlist eksplisit
            expect(
                isAllowedWsOrigin(makeReq('https://app.example.com', 'ws.example.com'), {
                    allowedOrigins: ['https://app.example.com'],
                    nodeEnv: 'production',
                })
            ).toBe(true);
            expect(
                isAllowedWsOrigin(makeReq('https://evil.example.com', 'ws.example.com'), {
                    allowedOrigins: ['https://app.example.com'],
                    nodeEnv: 'production',
                })
            ).toBe(false);
        });

        it('createWsToken dan verifyWsToken mengikat token ke sessionId, userId, dan kedaluwarsa tanpa membocorkan sessionId', () => {
            const now = 1_700_000_000_000;
            const sessionId = 'secret-session-id-123456';
            const userId = 'user-abc';
            const token = createWsToken(sessionId, userId, { nowMs: now, ttlMs: 60_000 });

            expect(token).not.toContain(sessionId);
            expect(verifyWsToken(token, sessionId, userId, { nowMs: now + 1_000 })).toBe(true);
            expect(verifyWsToken(token, 'other-session', userId, { nowMs: now + 1_000 })).toBe(
                false
            );
            expect(verifyWsToken(token, sessionId, 'other-user', { nowMs: now + 1_000 })).toBe(
                false
            );
            expect(verifyWsToken(`${token}a`, sessionId, userId, { nowMs: now + 1_000 })).toBe(
                false
            );
            expect(verifyWsToken(token, sessionId, userId, { nowMs: now + 61_000 })).toBe(false);
            expect(buildWsConnectUrl('/ws', token)).toBe(`/ws?token=${encodeURIComponent(token)}`);
            expect(buildWsConnectUrl('wss://chat.example.com/ws?v=1', token)).toBe(
                `wss://chat.example.com/ws?v=1&token=${encodeURIComponent(token)}`
            );
        });

        it('GET /ws menolak handshake CSWSH (Origin asing, tanpa token, token sesi lain) dan meloloskan Origin + sesi + token valid', async () => {
            await authService.register({ username: 'cswsh_alice', password: 'password123' });
            await authService.register({ username: 'cswsh_bob', password: 'password123' });

            const app = createApp();
            const login = async (username: string) => {
                const res = await app.handle(
                    new Request('http://localhost/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ username, password: 'password123' }),
                    })
                );
                return res.headers.get('set-cookie')!;
            };

            const cookieAlice = await login('cswsh_alice');
            const cookieBob = await login('cswsh_bob');

            const getTokenFromHome = async (cookie: string) => {
                const res = await app.handle(
                    new Request('http://localhost/', { headers: { Cookie: cookie } })
                );
                const html = await res.text();
                const match = html.match(/hx-ws:connect="[^"]*[?&]token=([^"&]+)"/);
                expect(match).not.toBeNull();
                return decodeURIComponent(match![1]);
            };

            const aliceToken = await getTokenFromHome(cookieAlice);
            const bobToken = await getTokenFromHome(cookieBob);

            // 1. Tanpa header Origin -> 403
            const noOriginRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: { Cookie: cookieAlice, Upgrade: 'websocket' },
                })
            );
            expect(noOriginRes.status).toBe(403);

            // 2. Origin lintas situs (serangan CSWSH) meski cookie & token valid -> 403
            const evilOriginRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'https://evil.example',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(evilOriginRes.status).toBe(403);

            // 3. Origin null (sandboxed iframe) -> 403
            const nullOriginRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'null',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(nullOriginRes.status).toBe(403);

            // 4. Origin valid tetapi tanpa cookie sesi -> 401
            const noSessionRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'http://localhost',
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(noSessionRes.status).toBe(401);

            // 5. Origin valid + sesi valid tetapi tanpa token eksplisit -> 403
            const noTokenRes = await app.handle(
                new Request('http://localhost/ws', {
                    headers: {
                        Origin: 'http://localhost',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(noTokenRes.status).toBe(403);

            // 6. Origin valid + sesi Alice tetapi memakai token milik Bob -> 403
            const wrongSessionTokenRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(bobToken)}`, {
                    headers: {
                        Origin: 'http://localhost',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(wrongSessionTokenRes.status).toBe(403);

            // 7. Origin valid + sesi Alice + token Alice -> lolos guard CSWSH menuju proses upgrade WS
            const validWsRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'http://localhost',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(validWsRes.status).toBe(400);

            // 8. Setelah logout, token lama + cookie lama ditolak (401)
            await app.handle(
                new Request('http://localhost/auth/logout', {
                    method: 'POST',
                    headers: { Cookie: cookieAlice },
                })
            );
            const afterLogoutRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'http://localhost',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(afterLogoutRes.status).toBe(401);
        });
    });

    describe('CSWSH Prevention (Origin, SameSite Cookie, Explicit WS Token)', () => {
        const baseProdEnv = {
            NODE_ENV: 'production',
            DB_URL: './data/prod.db',
            COOKIE_SECRET: 'production-cookie-secret-key-min-32-chars',
            S3_ENDPOINT: 'https://s3.ap-southeast-1.amazonaws.com',
            S3_BUCKET: 'chatify-prod',
            S3_ACCESS_KEY_ID: 'key',
            S3_SECRET_ACCESS_KEY: 'secret',
        };

        it('envSchema memvalidasi ALLOWED_ORIGINS dan mewajibkan https:// di production', () => {
            const invalidPath = envSchema.safeParse({
                ...baseProdEnv,
                ALLOWED_ORIGINS: 'https://chat.example.com/ws',
            });
            expect(invalidPath.success).toBe(false);

            const httpInProd = envSchema.safeParse({
                ...baseProdEnv,
                ALLOWED_ORIGINS: 'http://chat.example.com',
            });
            expect(httpInProd.success).toBe(false);
            if (!httpInProd.success) {
                expect(httpInProd.error.issues[0]?.message).toContain('https://');
            }

            const validOrigins = envSchema.safeParse({
                ...baseProdEnv,
                ALLOWED_ORIGINS: 'https://chat.example.com, https://app.example.com',
            });
            expect(validOrigins.success).toBe(true);
            if (validOrigins.success) {
                expect(validOrigins.data.ALLOWED_ORIGINS).toEqual([
                    'https://chat.example.com',
                    'https://app.example.com',
                ]);
            }
        });

        it('isAllowedWsOrigin menolak Origin kosong, null, cross-origin, dan http di production', () => {
            const makeReq = (origin?: string, host = 'localhost:3000') =>
                new Request(`http://${host}/ws`, {
                    headers: {
                        Host: host,
                        ...(origin !== undefined ? { Origin: origin } : {}),
                    },
                });

            expect(isAllowedWsOrigin(makeReq(undefined), { allowedOrigins: [], nodeEnv: 'development' })).toBe(false);
            expect(isAllowedWsOrigin(makeReq('null'), { allowedOrigins: [], nodeEnv: 'development' })).toBe(false);
            expect(
                isAllowedWsOrigin(makeReq('https://evil.example'), {
                    allowedOrigins: [],
                    nodeEnv: 'development',
                })
            ).toBe(false);
            expect(
                isAllowedWsOrigin(makeReq('http://localhost:3000.evil.example'), {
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

            // Production wajib https://
            expect(
                isAllowedWsOrigin(makeReq('http://chat.example.com', 'chat.example.com'), {
                    allowedOrigins: [],
                    nodeEnv: 'production',
                })
            ).toBe(false);
            expect(
                isAllowedWsOrigin(makeReq('https://chat.example.com', 'chat.example.com'), {
                    allowedOrigins: [],
                    nodeEnv: 'production',
                })
            ).toBe(true);

            // Allowlist eksplisit
            expect(
                isAllowedWsOrigin(makeReq('https://app.example.com', 'ws.example.com'), {
                    allowedOrigins: ['https://app.example.com'],
                    nodeEnv: 'production',
                })
            ).toBe(true);
            expect(
                isAllowedWsOrigin(makeReq('https://evil.example.com', 'ws.example.com'), {
                    allowedOrigins: ['https://app.example.com'],
                    nodeEnv: 'production',
                })
            ).toBe(false);
        });

        it('createWsToken dan verifyWsToken mengikat token ke sessionId, userId, dan kedaluwarsa tanpa membocorkan sessionId', () => {
            const now = 1_700_000_000_000;
            const sessionId = 'secret-session-id-123456';
            const userId = 'user-abc';
            const token = createWsToken(sessionId, userId, { nowMs: now, ttlMs: 60_000 });

            expect(token).not.toContain(sessionId);
            expect(verifyWsToken(token, sessionId, userId, { nowMs: now + 1_000 })).toBe(true);
            expect(verifyWsToken(token, 'other-session', userId, { nowMs: now + 1_000 })).toBe(
                false
            );
            expect(verifyWsToken(token, sessionId, 'other-user', { nowMs: now + 1_000 })).toBe(
                false
            );
            expect(verifyWsToken(`${token}a`, sessionId, userId, { nowMs: now + 1_000 })).toBe(
                false
            );
            expect(verifyWsToken(token, sessionId, userId, { nowMs: now + 61_000 })).toBe(false);
            expect(buildWsConnectUrl('/ws', token)).toBe(
                `/ws?token=${encodeURIComponent(token)}`
            );
            expect(buildWsConnectUrl('wss://chat.example.com/ws?v=1', token)).toBe(
                `wss://chat.example.com/ws?v=1&token=${encodeURIComponent(token)}`
            );
        });

        it('GET /ws menolak handshake CSWSH (Origin asing, tanpa token, token sesi lain) dan meloloskan Origin + sesi + token valid', async () => {
            await authService.register({ username: 'cswsh_alice', password: 'password123' });
            await authService.register({ username: 'cswsh_bob', password: 'password123' });

            const app = createApp();
            const login = async (username: string) => {
                const res = await app.handle(
                    new Request('http://localhost/auth/login', {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        body: JSON.stringify({ username, password: 'password123' }),
                    })
                );
                return res.headers.get('set-cookie')!;
            };

            const cookieAlice = await login('cswsh_alice');
            const cookieBob = await login('cswsh_bob');

            const getTokenFromHome = async (cookie: string) => {
                const res = await app.handle(
                    new Request('http://localhost/', { headers: { Cookie: cookie } })
                );
                const html = await res.text();
                const match = html.match(/hx-ws:connect="[^"]*[?&]token=([^"&]+)"/);
                expect(match).not.toBeNull();
                return decodeURIComponent(match![1]);
            };

            const aliceToken = await getTokenFromHome(cookieAlice);
            const bobToken = await getTokenFromHome(cookieBob);

            // 1. Tanpa header Origin -> 403
            const noOriginRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: { Cookie: cookieAlice, Upgrade: 'websocket' },
                })
            );
            expect(noOriginRes.status).toBe(403);

            // 2. Origin lintas situs (serangan CSWSH) meski cookie & token valid -> 403
            const evilOriginRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'https://evil.example',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(evilOriginRes.status).toBe(403);

            // 3. Origin null (sandboxed iframe) -> 403
            const nullOriginRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'null',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(nullOriginRes.status).toBe(403);

            // 4. Origin valid tetapi tanpa cookie sesi -> 401
            const noSessionRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'http://localhost',
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(noSessionRes.status).toBe(401);

            // 5. Origin valid + sesi valid tetapi tanpa token eksplisit -> 403
            const noTokenRes = await app.handle(
                new Request('http://localhost/ws', {
                    headers: {
                        Origin: 'http://localhost',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(noTokenRes.status).toBe(403);

            // 6. Origin valid + sesi Alice tetapi memakai token milik Bob -> 403
            const wrongSessionTokenRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(bobToken)}`, {
                    headers: {
                        Origin: 'http://localhost',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(wrongSessionTokenRes.status).toBe(403);

            // 7. Origin valid + sesi Alice + token Alice -> lolos guard CSWSH menuju proses upgrade WS
            const validWsRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'http://localhost',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(validWsRes.status).toBe(400);

            // 8. Setelah logout, token lama + cookie lama ditolak (401)
            await app.handle(
                new Request('http://localhost/auth/logout', {
                    method: 'POST',
                    headers: { Cookie: cookieAlice },
                })
            );
            const afterLogoutRes = await app.handle(
                new Request(`http://localhost/ws?token=${encodeURIComponent(aliceToken)}`, {
                    headers: {
                        Origin: 'http://localhost',
                        Cookie: cookieAlice,
                        Upgrade: 'websocket',
                    },
                })
            );
            expect(afterLogoutRes.status).toBe(401);
        });
    });
});
