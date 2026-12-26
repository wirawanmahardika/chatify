import { basename, extname } from 'node:path';
import { Elysia } from 'elysia';
import { uploadRateLimiter } from '../../../infra/rateLimit';
import { storage } from '../../../infra/storage';
import { AppError } from '../../../shared/errors';
import { matchesFileMagicBytes } from '../../../shared/http';
import { requireAuthPlugin } from '../../auth/session';
import {
    e2eeUploadMetaSchema,
    type MessageType,
    roomParamsSchema,
    uploadFilenameParamsSchema,
} from '../model';
import { broadcastNewMessage } from '../presence';
import { messageService } from '../services/message.service';

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
const MAX_E2EE_UPLOAD_OVERHEAD = 4096;
const E2EE_BLOB_MAGIC = [0x45, 0x32, 0x45, 0x31]; // "E2E1"
const INLINE_IMAGE_EXTS = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp']);

const ALLOWED_UPLOAD_MIME: Record<string, { ext: string; type: MessageType }> = {
    'image/jpeg': { ext: 'jpg', type: 'image' },
    'image/png': { ext: 'png', type: 'image' },
    'image/gif': { ext: 'gif', type: 'image' },
    'image/webp': { ext: 'webp', type: 'image' },
    'application/pdf': { ext: 'pdf', type: 'file' },
    'text/plain': { ext: 'txt', type: 'file' },
    'application/zip': { ext: 'zip', type: 'file' },
    'application/x-zip-compressed': { ext: 'zip', type: 'file' },
};

export const uploadRoutes = new Elysia()
    .use(requireAuthPlugin)
    .post(
        '/api/rooms/:roomId/upload',
        async ({ params: { roomId }, request, user, set }) => {
            const limit = uploadRateLimiter.check(user.id);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return {
                    error: `Terlalu banyak unggahan. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                };
            }

            const canSend = await messageService.canSendMessageInRoom(user.id, roomId);
            if (!canSend) {
                throw new AppError('Anda tidak memiliki izin mengirim lampiran di ruang ini', 403);
            }

            const formData = await request.formData();
            const file = formData.get('file');
            if (!(file instanceof File)) {
                throw new AppError('File wajib dipilih', 400);
            }

            const isE2eeUpload = formData.get('e2ee') === '1';

            let storedFilename: string;
            let messageType: MessageType;
            let messageContent: string;
            let attachmentName: string;

            if (isE2eeUpload) {
                if (file.size <= 20 || file.size > MAX_UPLOAD_BYTES + MAX_E2EE_UPLOAD_OVERHEAD) {
                    throw new AppError('Ukuran file maksimal 5 MB', 400);
                }

                const parsedMeta = e2eeUploadMetaSchema.safeParse({
                    e2eeType: formData.get('e2eeType'),
                    e2eeName: formData.get('e2eeName'),
                });
                if (!parsedMeta.success) {
                    throw new AppError(
                        parsedMeta.error.issues[0]?.message ||
                            'Metadata lampiran terenkripsi tidak valid',
                        400
                    );
                }

                const headerBytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
                const hasValidMagic = E2EE_BLOB_MAGIC.every(
                    (byte, idx) => headerBytes[idx] === byte
                );
                if (!hasValidMagic) {
                    throw new AppError('Format berkas terenkripsi tidak valid', 400);
                }

                storedFilename = `${crypto.randomUUID()}.enc`;
                await storage.upload(`uploads/${storedFilename}`, file);
                messageType = parsedMeta.data.e2eeType;
                messageContent = parsedMeta.data.e2eeName;
                attachmentName = parsedMeta.data.e2eeName;
            } else {
                if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
                    throw new AppError('Ukuran file maksimal 5 MB', 400);
                }

                const normalizedMime = file.type.split(';')[0]?.trim().toLowerCase() || '';
                const mimeRule = ALLOWED_UPLOAD_MIME[normalizedMime];
                if (!mimeRule) {
                    throw new AppError(
                        'Format file tidak didukung (gunakan JPG, PNG, GIF, WEBP, PDF, TXT, atau ZIP)',
                        400
                    );
                }

                const validMagic = await matchesFileMagicBytes(file, normalizedMime);
                if (!validMagic) {
                    throw new AppError('Isi berkas tidak sesuai dengan format yang dipilih', 400);
                }

                storedFilename = `${crypto.randomUUID()}.${mimeRule.ext}`;
                await storage.upload(`uploads/${storedFilename}`, file);

                const safeOriginalName =
                    file.name.replace(/[^\w.\-\s]/g, '_').slice(0, 100) || storedFilename;
                messageType = mimeRule.type;
                messageContent = safeOriginalName;
                attachmentName = safeOriginalName;
            }

            const attachmentUrl = `/uploads/${storedFilename}`;

            const created = await messageService.createMessage({
                roomId,
                userId: user.id,
                type: messageType,
                content: messageContent,
                attachmentUrl,
                attachmentName,
            });

            const hydrated = await messageService.getChatMessageById(created.id);
            if (hydrated) {
                broadcastNewMessage(hydrated);
            }

            set.status = 201;
            return { message: hydrated };
        },
        { params: roomParamsSchema }
    )
    .get(
        '/uploads/:filename',
        async ({ params: { filename }, user }) => {
            const attachmentUrl = `/uploads/${filename}`;
            const allowed = await messageService.canAccessUpload(user.id, attachmentUrl);
            if (!allowed) {
                throw new AppError('Akses ditolak', 403);
            }

            const safeName = basename(filename);
            const response = await storage.getResponse(`uploads/${safeName}`, {
                cacheControl: 'private, max-age=86400',
            });
            if (!response) {
                throw new AppError('File tidak ditemukan', 404);
            }

            const headers = new Headers(response.headers);
            headers.set('X-Content-Type-Options', 'nosniff');
            if (!INLINE_IMAGE_EXTS.has(extname(safeName).toLowerCase())) {
                headers.set('Content-Disposition', `attachment; filename="${safeName}"`);
            }
            return new Response(response.body, {
                status: response.status,
                headers,
            });
        },
        { params: uploadFilenameParamsSchema }
    );
