import { S3Client } from 'bun';
import { config } from '../config';
import { logger } from './logger';

interface MemoryObject {
    bytes: Uint8Array;
    type: string;
}

const isTestEnv = config.NODE_ENV === 'test';
const memoryStore = new Map<string, MemoryObject>();

const s3Client = isTestEnv
    ? null
    : new S3Client({
          endpoint: config.S3_ENDPOINT,
          region: config.S3_REGION,
          bucket: config.S3_BUCKET,
          accessKeyId: config.S3_ACCESS_KEY_ID,
          secretAccessKey: config.S3_SECRET_ACCESS_KEY,
      });

if (s3Client) {
    logger.info('Menggunakan S3-compatible object storage', {
        module: 'storage',
        endpoint: config.S3_ENDPOINT,
        bucket: config.S3_BUCKET,
        region: config.S3_REGION,
    });
}

export const storage = {
    async upload(key: string, file: File): Promise<void> {
        const contentType = file.type || 'application/octet-stream';
        if (s3Client) {
            await s3Client.write(key, file, { type: contentType });
            return;
        }

        const bytes = new Uint8Array(await file.arrayBuffer());
        memoryStore.set(key, { bytes, type: contentType });
    },

    async getResponse(key: string, options?: { cacheControl?: string }): Promise<Response | null> {
        if (s3Client) {
            const s3File = s3Client.file(key);
            if (!(await s3File.exists())) {
                return null;
            }
            const stat = await s3File.stat().catch(() => null);
            const headers: Record<string, string> = {
                'Content-Type': stat?.type || 'application/octet-stream',
            };
            if (options?.cacheControl) {
                headers['Cache-Control'] = options.cacheControl;
            }
            return new Response(s3File.stream(), { headers });
        }

        const item = memoryStore.get(key);
        if (!item) {
            return null;
        }
        const headers: Record<string, string> = {
            'Content-Type': item.type,
        };
        if (options?.cacheControl) {
            headers['Cache-Control'] = options.cacheControl;
        }
        return new Response(item.bytes.slice(), { headers });
    },

    async remove(key: string): Promise<void> {
        if (s3Client) {
            await s3Client.delete(key).catch(() => {
                // Ignore if object already missing
            });
            return;
        }

        memoryStore.delete(key);
    },
};
