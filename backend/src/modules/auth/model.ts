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

export const publicUserSchema = userSchema.omit({
    passwordHash: true,
    passwordChangedAt: true,
    encryptedPrivateKey: true,
    email: true,
    emailVerifiedAt: true,
});
export type PublicUser = z.infer<typeof publicUserSchema>;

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
    username: z
        .string()
        .trim()
        .min(3, 'Username minimal 3 karakter')
        .max(30, 'Username maksimal 30 karakter')
        .regex(/^[a-zA-Z0-9_]+$/, 'Username hanya boleh berisi huruf, angka, dan garis bawah'),
    displayName: z.string().trim().max(50, 'Nama tampilan maksimal 50 karakter').optional(),
    password: z
        .string()
        .min(6, 'Kata sandi minimal 6 karakter')
        .max(128, 'Kata sandi terlalu panjang'),
});

export type RegisterBody = z.infer<typeof registerBodySchema>;

export const loginBodySchema = z.object({
    username: z.string().trim().min(1, 'Username wajib diisi'),
    password: z.string().min(1, 'Kata sandi wajib diisi'),
});

export type LoginBody = z.infer<typeof loginBodySchema>;
