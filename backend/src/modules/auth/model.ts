import { z } from 'zod';

export const presenceStatusSchema = z.enum(['online', 'idle', 'dnd', 'offline']);
export type PresenceStatus = z.infer<typeof presenceStatusSchema>;

export const userSchema = z.object({
    id: z.string(),
    friendCode: z.string(),
    username: z.string(),
    displayName: z.string().nullable().optional(),
    bio: z.string().nullable().optional(),
    email: z.string().nullable().optional(),
    emailVerifiedAt: z.date().nullable().optional(),
    passwordHash: z.string(),
    passwordChangedAt: z.date().nullable().optional(),
    publicKey: z.string().nullable().optional(),
    encryptedPrivateKey: z.string().nullable().optional(),
    avatarUrl: z.string().nullable().optional(),
    presenceStatus: presenceStatusSchema,
    customStatus: z.string().nullable().optional(),
    lastSeenAt: z.date().nullable().optional(),
    deletedAt: z.date().nullable().optional(),
    createdAt: z.date(),
    updatedAt: z.date(),
});

export type User = z.infer<typeof userSchema>;

export const authUserSchema = z.object({
    id: z.string(),
    friendCode: z.string(),
    username: z.string(),
    displayName: z.string().nullable(),
    bio: z.string().nullable(),
    email: z.string().nullable(),
    emailVerifiedAt: z.date().nullable(),
    avatarUrl: z.string().nullable(),
    presenceStatus: presenceStatusSchema,
    customStatus: z.string().nullable(),
    lastSeenAt: z.date().nullable(),
    hasE2eeKeys: z.boolean(),
    hasE2eeBackup: z.boolean(),
    createdAt: z.date(),
});

export type AuthUser = z.infer<typeof authUserSchema>;

export function toAuthUser(user: User): AuthUser {
    return {
        id: user.id,
        friendCode: user.friendCode,
        username: user.username,
        displayName: user.displayName ?? null,
        bio: user.bio ?? null,
        email: user.email ?? null,
        emailVerifiedAt: user.emailVerifiedAt ?? null,
        avatarUrl: user.avatarUrl ?? null,
        presenceStatus: user.presenceStatus,
        customStatus: user.customStatus ?? null,
        lastSeenAt: user.lastSeenAt ?? null,
        hasE2eeKeys: Boolean(user.publicKey),
        hasE2eeBackup: Boolean(user.encryptedPrivateKey),
        createdAt: user.createdAt,
    };
}

export const sessionSchema = z.object({
    id: z.string(),
    userId: z.string(),
    userAgent: z.string().nullable().optional(),
    ipAddress: z.string().nullable().optional(),
    lastActiveAt: z.date(),
    createdAt: z.date(),
    expiresAt: z.date(),
});

export type Session = z.infer<typeof sessionSchema>;

export const registerBodySchema = z.object({
    email: z
        .string()
        .trim()
        .email('Format email tidak valid')
        .max(100, 'Email maksimal 100 karakter')
        .transform((val) => val.toLowerCase()),
    username: z
        .string()
        .trim()
        .min(3, 'Username minimal 3 karakter')
        .max(30, 'Username maksimal 30 karakter')
        .regex(/^[a-zA-Z0-9_]+$/, 'Username hanya boleh berisi huruf, angka, dan garis bawah'),
    displayName: z.string().trim().max(50, 'Nama tampilan maksimal 50 karakter').optional(),
    password: z
        .string()
        .min(8, 'Kata sandi minimal 8 karakter')
        .max(128, 'Kata sandi terlalu panjang'),
});

export type RegisterBody = z.infer<typeof registerBodySchema>;

export const loginBodySchema = z.object({
    identifier: z.string().trim().min(1, 'Email atau username wajib diisi'),
    password: z.string().min(1, 'Kata sandi wajib diisi'),
});

export type LoginBody = z.infer<typeof loginBodySchema>;
