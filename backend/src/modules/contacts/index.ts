import { Elysia } from 'elysia';
import { normalizeFriendCode } from '../../shared/idGenerator';
import { requireAuthPlugin } from '../auth/session';
import {
    addFriendshipBodySchema,
    blockUserBodySchema,
    inviteCodeParamsSchema,
    searchUserQuerySchema,
    updateRequestStatusBodySchema,
    userIdParamsSchema,
} from './model';
import { ContactError, contactService } from './service';

export const contactsModule = new Elysia({ prefix: '/api/contacts' })
    .use(requireAuthPlugin)
    .get('/', async ({ user }) => {
        const [friendships, blockedUsers] = await Promise.all([
            contactService.getFriendship(user.id),
            contactService.getBlockedUsers(user.id),
        ]);

        return {
            contacts: friendships.filter((f) => f.status === 'accepted'),
            incomingRequests: friendships.filter(
                (f) => f.status === 'pending' && f.direction === 'incoming'
            ),
            outgoingRequests: friendships.filter(
                (f) => f.status === 'pending' && f.direction === 'outgoing'
            ),
            blockedUsers,
        };
    })
    .get(
        '/search',
        async ({ query: { q }, user }) => {
            if (!q) {
                return {
                    results: [],
                    hint: 'Ketik minimal 3 karakter username, alamat email, atau Kode Pertemanan (contoh: K7M9-P4X2).',
                };
            }

            try {
                const results = await contactService.searchUsers(user.id, q);
                return { results };
            } catch (error) {
                if (error instanceof ContactError) {
                    return { results: [], hint: error.message };
                }
                throw error;
            }
        },
        { query: searchUserQuerySchema }
    )
    .get(
        '/invite/:code',
        async ({ params: { code }, user }) => {
            const normalized = normalizeFriendCode(code);
            const isSelf = normalized !== null && normalized === user.friendCode;
            const target = isSelf ? null : await contactService.getInvitePreview(user.id, code);
            return { target, isSelf };
        },
        { params: inviteCodeParamsSchema }
    )
    .post(
        '/requests',
        async ({ body, user, set }) => {
            await contactService.addFriendship(user.id, body.id);
            set.status = 201;
            return {
                ok: true,
                message:
                    'Berhasil mengirim permintaan pertemanan, mohon tunggu konfirmasi penerima',
            };
        },
        { body: addFriendshipBodySchema }
    )
    .patch(
        '/requests/:id',
        async ({ params: { id }, body, user }) => {
            await contactService.updateStatusFriendship(user.id, id, body.status);
            return { ok: true };
        },
        {
            params: userIdParamsSchema,
            body: updateRequestStatusBodySchema,
        }
    )
    .delete(
        '/requests/:id',
        async ({ params: { id }, user }) => {
            await contactService.cancelFriendRequest(user.id, id);
            return { ok: true };
        },
        { params: userIdParamsSchema }
    )
    .post(
        '/block',
        async ({ body, user }) => {
            await contactService.blockUser(user.id, body.id);
            return { ok: true };
        },
        { body: blockUserBodySchema }
    )
    .delete(
        '/block/:id',
        async ({ params: { id }, user }) => {
            await contactService.unblockUser(user.id, id);
            return { ok: true };
        },
        { params: userIdParamsSchema }
    );

export default contactsModule;
