import { z } from 'zod';

export const avatarFilenameParamsSchema = z.object({
    filename: z.string().regex(/^[a-zA-Z0-9_-]+\.[a-z0-9]+$/i, 'Nama file avatar tidak valid'),
});
export type AvatarFilenameParams = z.infer<typeof avatarFilenameParamsSchema>;
