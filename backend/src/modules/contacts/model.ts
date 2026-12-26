import { z } from 'zod';

export const friendshipStatusSchema = z.enum(['pending', 'accepted', 'rejected', 'blocked']);
export type FriendshipStatus = z.infer<typeof friendshipStatusSchema>;

export const addFriendshipBodySchema = z.object({
    id: z.string().trim().min(1, 'ID pengguna wajib diisi'),
});
export type AddFriendshipBody = z.infer<typeof addFriendshipBodySchema>;

export const updateRequestStatusBodySchema = z.object({
    status: z.enum(['accepted', 'rejected', 'blocked']),
});
export type UpdateRequestStatusBody = z.infer<typeof updateRequestStatusBodySchema>;

export const blockUserBodySchema = z.object({
    id: z.string().trim().min(1, 'ID pengguna wajib diisi'),
});
export type BlockUserBody = z.infer<typeof blockUserBodySchema>;

export const userIdParamsSchema = z.object({
    id: z.string().trim().min(1, 'ID pengguna wajib diisi'),
});

export const inviteCodeParamsSchema = z.object({
    code: z.string().trim().min(1, 'Kode undangan wajib diisi'),
});

export const searchUserQuerySchema = z.object({
    q: z.string().trim().max(100, 'Kata kunci pencarian terlalu panjang').default(''),
});

export const relationStatusSchema = z.enum([
    'none',
    'pending_incoming',
    'pending_outgoing',
    'accepted',
    'blocked',
]);
export type RelationStatus = z.infer<typeof relationStatusSchema>;

export const userSearchResultSchema = z.object({
    id: z.string(),
    friendCode: z.string(),
    username: z.string(),
    displayName: z.string().nullable().optional(),
    avatarUrl: z.string().nullable().optional(),
    bio: z.string().nullable().optional(),
    relationStatus: relationStatusSchema,
});
export type UserSearchResult = z.infer<typeof userSearchResultSchema>;

export const requestFriendshipSchema = z.object({
    oppositeId: z.string(),
    friendCode: z.string(),
    status: friendshipStatusSchema,
    direction: z.enum(['incoming', 'outgoing']),
    username: z.string(),
    displayName: z.string().nullable().optional(),
    avatarUrl: z.string().nullable().optional(),
    customStatus: z.string().nullable().optional(),
    createdAt: z.date(),
});
export type RequestFriendship = z.infer<typeof requestFriendshipSchema>;
