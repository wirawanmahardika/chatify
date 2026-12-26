import { basename, extname } from 'node:path';
import { Elysia } from 'elysia';
import { logger } from '../../../infra/logger';
import { uploadRateLimiter } from '../../../infra/rateLimit';
import { storage } from '../../../infra/storage';
import { ModalAlert } from '../../../shared/components/modal-alert';
import { sessionPlugin } from '../../auth/session';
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
    .use(sessionPlugin)
    .post(
        '/room/:roomId/upload',
        async ({ params: { roomId }, request, user, set }) => {
            if (!user) {
                set.status = 401;
                return ModalAlert({ status: 'error', msg: 'Silakan masuk terlebih dahulu' });
            }

            const limit = uploadRateLimiter.check(user.id);
            if (!limit.allowed) {
                set.status = 429;
                set.headers['Retry-After'] = String(limit.retryAfterSeconds);
                return ModalAlert({
                    status: 'error',
                    msg: `Terlalu banyak unggahan. Coba lagi dalam ${limit.retryAfterSeconds} detik.`,
                });
            }

            const canSend = await messageService.canSendMessageInRoom(user.id, roomId);
            if (!canSend) {
                set.status = 403;
                return ModalAlert({
                    status: 'error',
                    msg: 'Anda tidak memiliki izin mengirim lampiran di ruang ini',
                });
            }

            try {
                const formData = await request.formData();
                const file = formData.get('file');
                if (!(file instanceof File)) {
                    set.status = 400;
                    return ModalAlert({ status: 'error', msg: 'File wajib dipilih' });
                }

                const isE2eeUpload = formData.get('e2ee') === '1';

                let storedFilename: string;
                let messageType: MessageType;
                let messageContent: string;
                let attachmentName: string;

                if (isE2eeUpload) {
                    if (
                        file.size <= 20 ||
                        file.size > MAX_UPLOAD_BYTES + MAX_E2EE_UPLOAD_OVERHEAD
                    ) {
                        set.status = 400;
                        return ModalAlert({
                            status: 'error',
                            msg: 'Ukuran file maksimal 5 MB',
                        });
                    }

                    const parsedMeta = e2eeUploadMetaSchema.safeParse({
                        e2eeType: formData.get('e2eeType'),
                        e2eeName: formData.get('e2eeName'),
                    });
                    if (!parsedMeta.success) {
                        set.status = 400;
                        return ModalAlert({
                            status: 'error',
                            msg:
                                parsedMeta.error.issues[0]?.message ||
                                'Metadata lampiran terenkripsi tidak valid',
                        });
                    }

                    const headerBytes = new Uint8Array(await file.slice(0, 4).arrayBuffer());
                    const hasValidMagic = E2EE_BLOB_MAGIC.every(
                        (byte, idx) => headerBytes[idx] === byte
                    );
                    if (!hasValidMagic) {
                        set.status = 400;
                        return ModalAlert({
                            status: 'error',
                            msg: 'Format berkas terenkripsi tidak valid',
                        });
                    }

                    storedFilename = `${crypto.randomUUID()}.enc`;
                    await storage.upload(`uploads/${storedFilename}`, file);
                    messageType = parsedMeta.data.e2eeType;
                    messageContent = parsedMeta.data.e2eeName;
                    attachmentName = parsedMeta.data.e2eeName;
                } else {
                    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
                        set.status = 400;
                        return ModalAlert({
                            status: 'error',
                            msg: 'Ukuran file maksimal 5 MB',
                        });
                    }

                    const normalizedMime = file.type.split(';')[0]?.trim().toLowerCase() || '';
                    const mimeRule = ALLOWED_UPLOAD_MIME[normalizedMime];
                    if (!mimeRule) {
                        set.status = 400;
                        return ModalAlert({
                            status: 'error',
                            msg: 'Format file tidak didukung (gunakan JPG, PNG, GIF, WEBP, PDF, TXT, atau ZIP)',
                        });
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
                    await broadcastNewMessage(hydrated);
                }

                return new Response(null, { status: 204 });
            } catch (error) {
                logger.error('Gagal mengunggah file', { module: 'chat', roomId, error });
                set.status = 500;
                return ModalAlert({ status: 'error', msg: 'Gagal mengunggah file' });
            }
        },
        { params: roomParamsSchema }
    )
    .get(
        '/uploads/:filename',
        async ({ params: { filename }, user, set }) => {
            if (!user) {
                set.status = 401;
                return 'Silakan masuk terlebih dahulu';
            }

            const attachmentUrl = `/uploads/${filename}`;
            const allowed = await messageService.canAccessUpload(user.id, attachmentUrl);
            if (!allowed) {
                set.status = 403;
                return 'Akses ditolak';
            }

            const safeName = basename(filename);
            const response = await storage.getResponse(`uploads/${safeName}`);
            if (!response) {
                set.status = 404;
                return 'File tidak ditemukan';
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
