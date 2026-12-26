import { z } from 'zod';
import { presenceStatusSchema } from '../auth/model';

export const avatarFilenameParamsSchema = z.object({
    filename: z.string().regex(/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/i, 'Nama file avatar tidak valid'),
});
export type AvatarFilenameParams = z.infer<typeof avatarFilenameParamsSchema>;

export const updateProfileBodySchema = z.object({
    displayName: z
        .string()
        .trim()
        .max(50, 'Nama tampilan maksimal 50 karakter')
        .nullable()
        .optional()
        .transform((val) => (val && val.length > 0 ? val : null)),
    bio: z
        .string()
        .trim()
        .max(200, 'Bio maksimal 200 karakter')
        .nullable()
        .optional()
        .transform((val) => (val && val.length > 0 ? val : null)),
    email: z
        .union([
            z.literal(''),
            z.null(),
            z
                .string()
                .trim()
                .email('Format email tidak valid')
                .max(100, 'Email maksimal 100 karakter'),
        ])
        .optional()
        .transform((val) => (val && val.length > 0 ? val.toLowerCase() : null)),
    presenceStatus: presenceStatusSchema.default('online'),
    customStatus: z
        .string()
        .trim()
        .max(80, 'Status kustom maksimal 80 karakter')
        .nullable()
        .optional()
        .transform((val) => (val && val.length > 0 ? val : null)),
});
export type UpdateProfileBody = z.infer<typeof updateProfileBodySchema>;

export const changePasswordBodySchema = z
    .object({
        currentPassword: z.string().min(1, 'Kata sandi saat ini wajib diisi'),
        newPassword: z
            .string()
            .min(8, 'Kata sandi baru minimal 8 karakter')
            .max(128, 'Kata sandi terlalu panjang'),
        confirmPassword: z.string().min(1, 'Konfirmasi kata sandi wajib diisi'),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
        message: 'Konfirmasi kata sandi tidak cocok',
        path: ['confirmPassword'],
    });
export type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;

export const sessionIdParamsSchema = z.object({
    sessionId: z.string().regex(/^[a-f0-9]{32}$/i, 'ID sesi tidak valid'),
});
export type SessionIdParams = z.infer<typeof sessionIdParamsSchema>;

export const deleteAccountBodySchema = z.object({
    password: z.string().min(1, 'Kata sandi wajib diisi untuk menghapus akun'),
});
export type DeleteAccountBody = z.infer<typeof deleteAccountBodySchema>;
