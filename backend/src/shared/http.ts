export interface ApiErrorBody {
    error: string;
    fieldErrors?: Record<string, string[]>;
}

/**
 * Ekstrak pesan validasi berbahasa Indonesia dari error validasi Elysia + Zod.
 */
export function formatValidationError(error: unknown, fallback: string): ApiErrorBody {
    if (error && typeof error === 'object') {
        const candidate = error as {
            all?: Array<{ path?: string; message?: string }>;
            message?: string;
            valueError?: { message?: string };
        };

        if (Array.isArray(candidate.all) && candidate.all.length > 0) {
            const fieldErrors: Record<string, string[]> = {};
            let firstMessage: string | null = null;
            for (const issue of candidate.all) {
                const msg = issue.message?.trim();
                if (!msg) continue;
                if (!firstMessage) firstMessage = msg;
                const rawPath = issue.path?.replace(/^\//, '').replace(/\//g, '.') || '_root';
                fieldErrors[rawPath] = [...(fieldErrors[rawPath] ?? []), msg];
            }
            if (firstMessage) {
                return { error: firstMessage, fieldErrors };
            }
        }

        if (typeof candidate.message === 'string') {
            try {
                const parsed = JSON.parse(candidate.message) as {
                    message?: string;
                    errors?: Array<{ path?: (string | number)[]; message?: string }>;
                };
                if (Array.isArray(parsed.errors) && parsed.errors.length > 0) {
                    const fieldErrors: Record<string, string[]> = {};
                    let firstMessage: string | null = null;
                    for (const err of parsed.errors) {
                        const msg = err.message?.trim();
                        if (!msg) continue;
                        if (!firstMessage) firstMessage = msg;
                        const key = err.path?.length ? err.path.join('.') : '_root';
                        fieldErrors[key] = [...(fieldErrors[key] ?? []), msg];
                    }
                    if (firstMessage) return { error: firstMessage, fieldErrors };
                }
                if (parsed.message?.trim()) {
                    return { error: parsed.message.trim() };
                }
            } catch {
                if (candidate.message.trim() && !candidate.message.startsWith('{')) {
                    return { error: candidate.message.trim() };
                }
            }
        }
    }
    return { error: fallback };
}

/**
 * Validasi magic bytes berkas agar MIME header palsu tidak lolos pada unggahan non-E2EE.
 */
export async function matchesFileMagicBytes(file: File, mime: string): Promise<boolean> {
    const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());

    switch (mime) {
        case 'image/jpeg':
            return (
                header.length >= 3 && header[0] === 0xff && header[1] === 0xd8 && header[2] === 0xff
            );
        case 'image/png':
            return (
                header.length >= 8 &&
                header[0] === 0x89 &&
                header[1] === 0x50 &&
                header[2] === 0x4e &&
                header[3] === 0x47 &&
                header[4] === 0x0d &&
                header[5] === 0x0a &&
                header[6] === 0x1a &&
                header[7] === 0x0a
            );
        case 'image/gif':
            return (
                header.length >= 6 &&
                header[0] === 0x47 &&
                header[1] === 0x49 &&
                header[2] === 0x46 &&
                header[3] === 0x38 &&
                (header[4] === 0x37 || header[4] === 0x39) &&
                header[5] === 0x61
            );
        case 'image/webp':
            return (
                header.length >= 12 &&
                header[0] === 0x52 &&
                header[1] === 0x49 &&
                header[2] === 0x46 &&
                header[3] === 0x46 &&
                header[8] === 0x57 &&
                header[9] === 0x45 &&
                header[10] === 0x42 &&
                header[11] === 0x50
            );
        case 'application/pdf':
            return (
                header.length >= 5 &&
                header[0] === 0x25 &&
                header[1] === 0x50 &&
                header[2] === 0x44 &&
                header[3] === 0x46 &&
                header[4] === 0x2d
            );
        case 'application/zip':
        case 'application/x-zip-compressed':
            return (
                header.length >= 4 &&
                header[0] === 0x50 &&
                header[1] === 0x4b &&
                (header[2] === 0x03 || header[2] === 0x05 || header[2] === 0x07) &&
                (header[3] === 0x04 || header[3] === 0x06 || header[3] === 0x08)
            );
        case 'text/plain': {
            // Pastikan tidak mengandung byte NULL (indikasi file biner)
            const sample = new Uint8Array(await file.slice(0, 512).arrayBuffer());
            for (const byte of sample) {
                if (byte === 0x00) return false;
            }
            return true;
        }
        default:
            return false;
    }
}
