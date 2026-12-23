import { z } from 'zod';

const DEV_DB_URL = './data/chatify.db';
const DEV_COOKIE_SECRET = 'dev-only-cookie-secret-key-minimum-32-chars';

const envSchema = z
    .object({
        NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
        PORT: z.string().default('3000'),
        DB_URL: z.string().optional(),
        TEST_DB_URL: z.string().optional(),
        COOKIE_SECRET: z.string().optional(),
        WS_URL: z.string().optional(),
        ALLOWED_ORIGINS: z.string().optional(),
        S3_ENDPOINT: z.string().optional(),
        S3_REGION: z.string().default('us-east-1'),
        S3_BUCKET: z.string().optional(),
        S3_ACCESS_KEY_ID: z.string().optional(),
        S3_SECRET_ACCESS_KEY: z.string().optional(),
    })
    .superRefine((data, ctx) => {
        if (data.NODE_ENV !== 'test') {
            if (!data.S3_ENDPOINT?.trim()) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['S3_ENDPOINT'],
                    message: 'S3_ENDPOINT wajib diisi',
                });
            }
            if (!data.S3_BUCKET?.trim()) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['S3_BUCKET'],
                    message: 'S3_BUCKET wajib diisi',
                });
            }
            if (!data.S3_ACCESS_KEY_ID?.trim()) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['S3_ACCESS_KEY_ID'],
                    message: 'S3_ACCESS_KEY_ID wajib diisi',
                });
            }
            if (!data.S3_SECRET_ACCESS_KEY?.trim()) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['S3_SECRET_ACCESS_KEY'],
                    message: 'S3_SECRET_ACCESS_KEY wajib diisi',
                });
            }
        }

        const wsUrl = data.WS_URL?.trim();
        if (wsUrl) {
            let parsedWsUrl: URL | null = null;
            try {
                parsedWsUrl = new URL(wsUrl);
            } catch {
                parsedWsUrl = null;
            }

            if (
                !parsedWsUrl ||
                (parsedWsUrl.protocol !== 'ws:' && parsedWsUrl.protocol !== 'wss:')
            ) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['WS_URL'],
                    message: 'WS_URL harus berupa URL WebSocket yang valid (ws:// atau wss://)',
                });
            } else if (data.NODE_ENV === 'production' && parsedWsUrl.protocol !== 'wss:') {
                ctx.addIssue({
                    code: 'custom',
                    path: ['WS_URL'],
                    message: 'WS_URL wajib menggunakan protokol wss:// saat production',
                });
            }
        }

        const allowedOriginsRaw = data.ALLOWED_ORIGINS?.trim();
        if (allowedOriginsRaw) {
            const entries = allowedOriginsRaw
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean);

            for (const entry of entries) {
                let parsedOrigin: URL | null = null;
                try {
                    parsedOrigin = new URL(entry);
                } catch {
                    parsedOrigin = null;
                }

                if (
                    !parsedOrigin ||
                    (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') ||
                    parsedOrigin.origin !== entry
                ) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['ALLOWED_ORIGINS'],
                        message:
                            'ALLOWED_ORIGINS harus berisi daftar origin http:// atau https:// yang valid tanpa path',
                    });
                    break;
                }

                if (data.NODE_ENV === 'production' && parsedOrigin.protocol !== 'https:') {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['ALLOWED_ORIGINS'],
                        message:
                            'ALLOWED_ORIGINS wajib menggunakan protokol https:// saat production',
                    });
                    break;
                }
            }
        }

        const allowedOriginsRaw = data.ALLOWED_ORIGINS?.trim();
        if (allowedOriginsRaw) {
            const entries = allowedOriginsRaw
                .split(',')
                .map((item) => item.trim())
                .filter(Boolean);

            for (const entry of entries) {
                let parsedOrigin: URL | null = null;
                try {
                    parsedOrigin = new URL(entry);
                } catch {
                    parsedOrigin = null;
                }

                if (
                    !parsedOrigin ||
                    (parsedOrigin.protocol !== 'http:' && parsedOrigin.protocol !== 'https:') ||
                    parsedOrigin.origin !== entry
                ) {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['ALLOWED_ORIGINS'],
                        message:
                            'ALLOWED_ORIGINS harus berisi daftar origin http:// atau https:// yang valid tanpa path',
                    });
                    break;
                }

                if (data.NODE_ENV === 'production' && parsedOrigin.protocol !== 'https:') {
                    ctx.addIssue({
                        code: 'custom',
                        path: ['ALLOWED_ORIGINS'],
                        message: 'ALLOWED_ORIGINS wajib menggunakan protokol https:// saat production',
                    });
                    break;
                }
            }
        }

        if (data.NODE_ENV === 'production') {
            if (!data.DB_URL) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['DB_URL'],
                    message: 'DB_URL wajib diisi saat production',
                });
            }
            if (!data.COOKIE_SECRET || data.COOKIE_SECRET.length < 32) {
                ctx.addIssue({
                    code: 'custom',
                    path: ['COOKIE_SECRET'],
                    message: 'COOKIE_SECRET wajib diisi minimal 32 karakter saat production',
                });
            }
        }
    })
    .transform((data) => {
        return {
            NODE_ENV: data.NODE_ENV,
            PORT: data.PORT,
            DB_URL: data.DB_URL || DEV_DB_URL,
            TEST_DB_URL: data.TEST_DB_URL || ':memory:',
            COOKIE_SECRET: data.COOKIE_SECRET || DEV_COOKIE_SECRET,
            WS_URL: data.WS_URL?.trim() || undefined,
            ALLOWED_ORIGINS: data.ALLOWED_ORIGINS?.trim()
                ? data.ALLOWED_ORIGINS.split(',')
                      .map((item) => item.trim())
                      .filter(Boolean)
                : [],
            S3_ENDPOINT: data.S3_ENDPOINT?.trim() || undefined,
            S3_REGION: data.S3_REGION.trim() || 'us-east-1',
            S3_BUCKET: data.S3_BUCKET?.trim() || undefined,
            S3_ACCESS_KEY_ID: data.S3_ACCESS_KEY_ID?.trim() || undefined,
            S3_SECRET_ACCESS_KEY: data.S3_SECRET_ACCESS_KEY?.trim() || undefined,
        };
    });

export { envSchema };

const parsedEnv = envSchema.safeParse(process.env);

if (!parsedEnv.success) {
    console.error('Konfigurasi environment tidak valid:', z.treeifyError(parsedEnv.error));
    process.exit(1);
}

export const config = parsedEnv.data;
export const env = config;
