import { beforeEach, describe, expect, it } from 'bun:test';
import { createApp } from '../../app';
import { db, friendshipsTable, sessionsTable, usersTable } from '../../infra/db';
import { authService } from '../auth/service';
import { profileService } from '../profile/service';
import { addFriendshipBodySchema } from './model';
import { ContactError, contactService } from './service';

describe('Contacts Module', () => {
    beforeEach(async () => {
        await db.delete(friendshipsTable);
        await db.delete(sessionsTable);
        await db.delete(usersTable);
    });

    it('menolak add friendship dengan ID kosong', () => {
        const res = addFriendshipBodySchema.safeParse({ id: '  ' });
        expect(res.success).toBe(false);
    });

    it('mencegah tambah diri sendiri dan menampilkan kontak dua arah setelah diterima', async () => {
        const userA = await authService.register({
            email: 'a@example.com',
            username: 'user_a',
            password: 'password123',
        });
        const userB = await authService.register({
            email: 'b@example.com',
            username: 'user_b',
            password: 'password123',
        });

        await expect(contactService.addFriendship(userA.id, userA.id)).rejects.toThrow(
            ContactError
        );

        await contactService.addFriendship(userA.id, userB.id);

        await expect(contactService.addFriendship(userA.id, userB.id)).rejects.toThrow(
            ContactError
        );

        await contactService.updateStatusFriendship(userB.id, userA.id, 'accepted');

        const contactsA = await contactService.getContacts(userA.id);
        const contactsB = await contactService.getContacts(userB.id);

        expect(contactsA).toEqual([
            { id: userB.id, username: 'user_b', displayName: null, avatarUrl: null },
        ]);
        expect(contactsB).toEqual([
            { id: userA.id, username: 'user_a', displayName: null, avatarUrl: null },
        ]);
    });

    it('dapat mencari teman via username, email, atau Kode Pertemanan dan mengecualikan akun soft-deleted', async () => {
        const userA = await authService.register({
            email: 'andi@example.com',
            username: 'andi_satu',
            password: 'password123',
        });
        const userB = await authService.register({
            email: 'budi@example.com',
            username: 'budi_dua',
            displayName: 'Budi Wijaya',
            password: 'password123',
        });
        const deletedUser = await authService.register({
            email: 'budi.hapus@example.com',
            username: 'budi_hapus',
            password: 'password123',
        });
        await profileService.softDeleteAccount(deletedUser.id, 'password123');

        await expect(contactService.searchUsers(userA.id, 'bu')).rejects.toThrow(ContactError);

        const byUsername = await contactService.searchUsers(userA.id, 'BUDI');
        expect(byUsername).toEqual([
            {
                id: userB.id,
                friendCode: userB.friendCode,
                username: 'budi_dua',
                displayName: 'Budi Wijaya',
                avatarUrl: null,
                bio: null,
                relationStatus: 'none',
            },
        ]);

        const byEmail = await contactService.searchUsers(userA.id, 'BUDI@Example.com');
        expect(byEmail).toHaveLength(1);
        expect(byEmail[0].id).toBe(userB.id);

        const byFriendCode = await contactService.searchUsers(
            userA.id,
            userB.friendCode.toLowerCase().replace('-', '')
        );
        expect(byFriendCode).toHaveLength(1);
        expect(byFriendCode[0].id).toBe(userB.id);

        // User yang sudah dihapus tidak dapat diundang atau ditambahkan
        expect(await contactService.getInvitePreview(userA.id, deletedUser.friendCode)).toBeNull();
        await expect(contactService.addFriendship(userA.id, deletedUser.id)).rejects.toThrow(
            ContactError
        );

        await contactService.addFriendship(userA.id, userB.id);
        const afterRequest = await contactService.searchUsers(userA.id, 'budi');
        expect(afterRequest[0].relationStatus).toBe('pending_outgoing');

        await contactService.cancelFriendRequest(userA.id, userB.id);
        const afterCancel = await contactService.searchUsers(userA.id, 'budi');
        expect(afterCancel[0].relationStatus).toBe('none');
    });

    it('dapat memblokir dan membuka blokir hanya oleh pelaku blokir', async () => {
        const userA = await authService.register({
            email: 'blka@example.com',
            username: 'blk_a',
            password: 'password123',
        });
        const userB = await authService.register({
            email: 'blkb@example.com',
            username: 'blk_b',
            password: 'password123',
        });

        await contactService.addFriendship(userA.id, userB.id);
        await contactService.updateStatusFriendship(userB.id, userA.id, 'accepted');
        await contactService.blockUser(userA.id, userB.id);

        expect(await contactService.getContacts(userA.id)).toEqual([]);
        expect(await contactService.getContacts(userB.id)).toEqual([]);
        expect(await contactService.searchUsers(userA.id, 'blk_b')).toEqual([]);
        expect(await contactService.getInvitePreview(userB.id, userA.friendCode)).toBeNull();
        expect(await contactService.isBlockedBetween(userA.id, userB.id)).toBe(true);

        await expect(contactService.unblockUser(userB.id, userA.id)).rejects.toThrow(ContactError);

        await contactService.unblockUser(userA.id, userB.id);
        expect(await contactService.isBlockedBetween(userA.id, userB.id)).toBe(false);
    });

    it('mencegah duplikasi relasi pertemanan dan blokir pada permintaan simultan dua arah', async () => {
        const userA = await authService.register({
            email: 'synca@example.com',
            username: 'sync_a',
            password: 'password123',
        });
        const userB = await authService.register({
            email: 'syncb@example.com',
            username: 'sync_b',
            password: 'password123',
        });

        const addResults = await Promise.allSettled([
            contactService.addFriendship(userA.id, userB.id),
            contactService.addFriendship(userB.id, userA.id),
        ]);
        const fulfilled = addResults.filter((r) => r.status === 'fulfilled');
        const rejected = addResults.filter((r) => r.status === 'rejected');
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect(await db.select().from(friendshipsTable)).toHaveLength(1);

        await Promise.all([
            contactService.blockUser(userA.id, userB.id),
            contactService.blockUser(userB.id, userA.id),
        ]);
        const rowsAfterBlock = await db.select().from(friendshipsTable);
        expect(rowsAfterBlock).toHaveLength(1);
        expect(rowsAfterBlock[0].status).toBe('blocked');
    });

    it('Endpoint JSON /api/contacts/* bekerja end-to-end', async () => {
        const userA = await authService.register({
            email: 'taro@example.com',
            username: 'taro_1',
            password: 'password123',
        });
        const userB = await authService.register({
            email: 'sinta@example.com',
            username: 'sinta_2',
            password: 'password123',
        });

        const app = createApp();
        const loginB = await app.handle(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ identifier: 'sinta@example.com', password: 'password123' }),
            })
        );
        const cookieB = loginB.headers.get('set-cookie')!;

        const loginA = await app.handle(
            new Request('http://localhost/api/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ identifier: 'taro_1', password: 'password123' }),
            })
        );
        const cookieA = loginA.headers.get('set-cookie')!;

        const searchRes = await app.handle(
            new Request('http://localhost/api/contacts/search?q=taro', {
                headers: { Cookie: cookieB },
            })
        );
        expect(searchRes.status).toBe(200);
        const searchJson = await searchRes.json();
        expect(searchJson.results[0].username).toBe('taro_1');

        const inviteRes = await app.handle(
            new Request(`http://localhost/api/contacts/invite/${userA.friendCode}`, {
                headers: { Cookie: cookieB },
            })
        );
        expect(inviteRes.status).toBe(200);
        const inviteJson = await inviteRes.json();
        expect(inviteJson.isSelf).toBe(false);
        expect(inviteJson.target.id).toBe(userA.id);

        const sendReq = await app.handle(
            new Request('http://localhost/api/contacts/requests', {
                method: 'POST',
                headers: { Cookie: cookieB, 'Content-Type': 'application/json' },
                body: JSON.stringify({ id: userA.id }),
            })
        );
        expect(sendReq.status).toBe(201);

        const acceptReq = await app.handle(
            new Request(`http://localhost/api/contacts/requests/${userB.id}`, {
                method: 'PATCH',
                headers: { Cookie: cookieA, 'Content-Type': 'application/json' },
                body: JSON.stringify({ status: 'accepted' }),
            })
        );
        expect(acceptReq.status).toBe(200);

        const listRes = await app.handle(
            new Request('http://localhost/api/contacts', {
                headers: { Cookie: cookieB },
            })
        );
        expect(listRes.status).toBe(200);
        const listJson = await listRes.json();
        expect(listJson.contacts).toHaveLength(1);
        expect(listJson.contacts[0].oppositeId).toBe(userA.id);
    });
});
