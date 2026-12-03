import { describe, it, expect, beforeEach } from 'bun:test';
import {
    db,
    friendshipsTable,
    sessionsTable,
    usersTable,
} from '../../infra/db';
import { createApp } from '../../app';
import { authService } from '../auth/service';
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
        const userA = await authService.register({ username: 'user_a', password: 'password123' });
        const userB = await authService.register({ username: 'user_b', password: 'password123' });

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

        expect(contactsA).toEqual([{ id: userB.id, username: 'user_b' }]);
        expect(contactsB).toEqual([{ id: userA.id, username: 'user_a' }]);
    });

    it('dapat mencari teman via username (>=3 karakter) atau Kode Pertemanan dan membatalkan permintaan', async () => {
        const userA = await authService.register({
            username: 'andi_satu',
            password: 'password123',
        });
        const userB = await authService.register({ username: 'budi_dua', password: 'password123' });

        await expect(contactService.searchUsers(userA.id, 'bu')).rejects.toThrow(ContactError);

        const byUsername = await contactService.searchUsers(userA.id, 'BUDI');
        expect(byUsername).toEqual([
            {
                id: userB.id,
                friendCode: userB.friendCode,
                username: 'budi_dua',
                avatarUrl: null,
                relationStatus: 'none',
            },
        ]);

        const byFriendCode = await contactService.searchUsers(
            userA.id,
            userB.friendCode.toLowerCase().replace('-', '')
        );
        expect(byFriendCode).toEqual([
            {
                id: userB.id,
                friendCode: userB.friendCode,
                username: 'budi_dua',
                avatarUrl: null,
                relationStatus: 'none',
            },
        ]);

        await contactService.addFriendship(userA.id, userB.id);
        const afterRequest = await contactService.searchUsers(userA.id, 'budi');
        expect(afterRequest[0].relationStatus).toBe('pending_outgoing');

        await contactService.cancelFriendRequest(userA.id, userB.id);
        const afterCancel = await contactService.searchUsers(userA.id, 'budi');
        expect(afterCancel[0].relationStatus).toBe('none');
    });

    it('dapat memblokir dan membuka blokir hanya oleh pelaku blokir', async () => {
        const userA = await authService.register({ username: 'blk_a', password: 'password123' });
        const userB = await authService.register({ username: 'blk_b', password: 'password123' });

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

    it('GET /contact/invite/:code dan GET /contact/search merender halaman dan hasil pencarian dengan aman', async () => {
        const userA = await authService.register({ username: 'taro_1', password: 'password123' });
        await authService.register({ username: 'sinta_2', password: 'password123' });

        const app = createApp();
        const loginRes = await app.handle(
            new Request('http://localhost/auth/login', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ username: 'sinta_2', password: 'password123' }),
            })
        );
        const cookieHeader = loginRes.headers.get('set-cookie')!;

        const searchRes = await app.handle(
            new Request('http://localhost/contact/search?q=taro', {
                headers: { Cookie: cookieHeader },
            })
        );
        const searchHtml = await searchRes.text();
        expect(searchRes.status).toBe(200);
        expect(searchHtml).toContain('taro_1');

        const inviteRes = await app.handle(
            new Request(`http://localhost/contact/invite/${userA.friendCode}`, {
                headers: { Cookie: cookieHeader },
            })
        );
        const inviteHtml = await inviteRes.text();
        expect(inviteRes.status).toBe(200);
        expect(inviteHtml).toContain('taro_1');
        expect(inviteHtml).toContain('Kirim Permintaan Pertemanan');
    });
});
