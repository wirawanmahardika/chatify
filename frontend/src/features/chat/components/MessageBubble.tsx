import {
  AlertCircle,
  Check,
  CheckCheck,
  Clock,
  Download,
  FileText,
  Lock,
  Pencil,
  Reply,
  SmilePlus,
  Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { e2eeEngine, isE2EECiphertext } from '../../../lib/crypto/e2ee'
import { cacheDecryptedMessage, removeDecryptedMessage } from '../../../lib/db'
import { ALLOWED_REACTIONS, type ChatMessage, type ReactionEmoji } from '../../../lib/types'
import { useUiStore } from '../../../shared/stores/uiStore'
import { formatMessageTime, getDisplayName } from '../../../shared/utils/format'

const EDIT_WINDOW_MS = 15 * 60 * 1000

interface MessageBubbleProps {
  message: ChatMessage
  currentUserId: string
  isGroup: boolean
  canModerate: boolean
  isRead: boolean
  isHighlighted?: boolean
  isGroupedWithPrev?: boolean
  isGroupedWithNext?: boolean
  onReply: (message: ChatMessage, resolvedText: string) => void
  onEdit: (message: ChatMessage, resolvedText: string) => void
  onDelete: (message: ChatMessage) => void
  onReact: (messageId: number, emoji: ReactionEmoji) => void
}

export function MessageBubble({
  message,
  currentUserId,
  isGroup,
  canModerate,
  isRead,
  isHighlighted,
  isGroupedWithPrev = false,
  isGroupedWithNext = false,
  onReply,
  onEdit,
  onDelete,
  onReact,
}: MessageBubbleProps) {
  const pushToast = useUiStore((s) => s.pushToast)
  const isOwn = message.userId === currentUserId
  const isDeleted = Boolean(message.deletedAt)
  const [renderedAt] = useState(() => Date.now())
  const [showReactions, setShowReactions] = useState(false)
  const keyGen = useSyncExternalStore(
    e2eeEngine.subscribeKeyGeneration,
    e2eeEngine.getKeyGeneration,
  )

  const needsTextDecrypt =
    !isDeleted && !message.plaintextPreview && isE2EECiphertext(message.content)
  const [decryptedBody, setDecryptedBody] = useState<{
    cipher: string
    text: string
    failed: boolean
  } | null>(null)

  const replyCipher =
    message.replyTo && !message.replyTo.isDeleted && isE2EECiphertext(message.replyTo.content)
      ? message.replyTo.content
      : null
  const [decryptedReply, setDecryptedReply] = useState<{
    cipher: string
    text: string
    failed: boolean
  } | null>(null)

  const encryptedImageUrl =
    !isDeleted &&
    message.type === 'image' &&
    message.attachmentUrl &&
    message.attachmentUrl.endsWith('.enc')
      ? message.attachmentUrl
      : null
  const [decryptedImage, setDecryptedImage] = useState<{
    sourceUrl: string
    blobUrl: string | null
    done: boolean
  } | null>(null)

  const decryptedTextCipherRef = useRef<string | null>(null)
  const decryptedReplyCipherRef = useRef<string | null>(null)
  const resolvedImageRef = useRef<{ url: string; blobUrl: string } | null>(null)

  // Dekripsi teks / nama file pesan + cache ke Dexie untuk pencarian lokal
  useEffect(() => {
    if (isDeleted) {
      if (message.id > 0) {
        void removeDecryptedMessage(message.id)
      }
      return
    }
    if (message.plaintextPreview) return

    if (!needsTextDecrypt) {
      if (message.id > 0 && message.type === 'text') {
        void cacheDecryptedMessage({
          id: message.id,
          roomId: message.roomId,
          userId: message.userId,
          username: message.username,
          plaintext: message.content,
          createdAt: message.createdAt,
        })
      }
      return
    }

    if (decryptedTextCipherRef.current === message.content) {
      return
    }

    let cancelled = false
    const cipher = message.content
    void e2eeEngine
      .decryptForRoom(message.roomId, cipher)
      .then((plain) => {
        if (cancelled) return
        if (plain !== null) {
          decryptedTextCipherRef.current = cipher
          setDecryptedBody({ cipher, text: plain, failed: false })
          if (message.id > 0) {
            void cacheDecryptedMessage({
              id: message.id,
              roomId: message.roomId,
              userId: message.userId,
              username: message.username,
              plaintext: plain,
              createdAt: message.createdAt,
            })
          }
        } else {
          setDecryptedBody({
            cipher,
            text: '🔒 Pesan terenkripsi (kunci belum tersedia di perangkat ini)',
            failed: true,
          })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDecryptedBody({
            cipher,
            text: '🔒 Gagal mendekripsi pesan',
            failed: true,
          })
        }
      })

    return () => {
      cancelled = true
    }
  }, [
    isDeleted,
    needsTextDecrypt,
    message.id,
    message.roomId,
    message.userId,
    message.username,
    message.content,
    message.type,
    message.createdAt,
    message.plaintextPreview,
    keyGen,
  ])

  // Dekripsi cuplikan balasan jika terenkripsi
  useEffect(() => {
    if (!replyCipher) return
    if (decryptedReplyCipherRef.current === replyCipher) return
    let cancelled = false
    void e2eeEngine
      .decryptForRoom(message.roomId, replyCipher)
      .then((plain) => {
        if (!cancelled) {
          if (plain !== null) {
            decryptedReplyCipherRef.current = replyCipher
          }
          setDecryptedReply({
            cipher: replyCipher,
            text: plain ?? '🔒 Pesan terenkripsi',
            failed: plain === null,
          })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDecryptedReply({ cipher: replyCipher, text: '🔒 Pesan terenkripsi', failed: true })
        }
      })
    return () => {
      cancelled = true
    }
  }, [message.roomId, replyCipher, keyGen])

  // Bersihkan ObjectURL saat unmount atau URL lampiran berubah (anti memory leak)
  useEffect(() => {
    return () => {
      if (resolvedImageRef.current) {
        URL.revokeObjectURL(resolvedImageRef.current.blobUrl)
        resolvedImageRef.current = null
      }
    }
  }, [encryptedImageUrl])

  // Dekripsi gambar E2EE (otomatis coba ulang jika kunci baru dipulihkan)
  useEffect(() => {
    if (!encryptedImageUrl) return
    if (resolvedImageRef.current?.url === encryptedImageUrl) return
    let cancelled = false

    void e2eeEngine
      .decryptAttachmentBlob(message.roomId, encryptedImageUrl)
      .then((result) => {
        if (cancelled) return
        if (result) {
          const blobUrl = URL.createObjectURL(result.blob)
          if (resolvedImageRef.current) {
            URL.revokeObjectURL(resolvedImageRef.current.blobUrl)
          }
          resolvedImageRef.current = { url: encryptedImageUrl, blobUrl }
          setDecryptedImage({ sourceUrl: encryptedImageUrl, blobUrl, done: true })
        } else {
          setDecryptedImage({ sourceUrl: encryptedImageUrl, blobUrl: null, done: true })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDecryptedImage({ sourceUrl: encryptedImageUrl, blobUrl: null, done: true })
        }
      })

    return () => {
      cancelled = true
    }
  }, [message.roomId, encryptedImageUrl, keyGen])

  const resolvedText = isDeleted
    ? ''
    : message.plaintextPreview
      ? message.plaintextPreview
      : needsTextDecrypt
        ? decryptedBody?.cipher === message.content
          ? decryptedBody.text
          : '🔒 Mendekripsi pesan...'
        : message.content

  const decryptFailed =
    needsTextDecrypt &&
    (decryptedBody?.cipher !== message.content || decryptedBody.failed)

  const resolvedReplyText = replyCipher
    ? decryptedReply?.cipher === replyCipher
      ? decryptedReply.text
      : '🔒 Pesan terenkripsi'
    : (message.replyTo?.content ?? '')

  const imageLoading =
    Boolean(encryptedImageUrl) && decryptedImage?.sourceUrl !== encryptedImageUrl
  const imageObjectUrl = encryptedImageUrl
    ? decryptedImage?.sourceUrl === encryptedImageUrl
      ? decryptedImage.blobUrl
      : null
    : message.type === 'image' && !isDeleted
      ? (message.attachmentUrl ?? null)
      : null

  const handleDownloadFile = async () => {
    if (!message.attachmentUrl) return
    if (!message.attachmentUrl.endsWith('.enc')) {
      window.open(message.attachmentUrl, '_blank', 'noopener,noreferrer')
      return
    }
    try {
      const decrypted = await e2eeEngine.decryptAttachmentBlob(message.roomId, message.attachmentUrl)
      if (!decrypted) {
        pushToast('error', 'Kunci E2EE tidak tersedia untuk membuka berkas ini')
        return
      }
      const url = URL.createObjectURL(decrypted.blob)
      const a = document.createElement('a')
      a.href = url
      a.download = decrypted.name
      document.body.appendChild(a)
      a.click()
      a.remove()
      setTimeout(() => URL.revokeObjectURL(url), 5000)
    } catch {
      pushToast('error', 'Gagal mendekripsi dan mengunduh berkas')
    }
  }

  const canEdit =
    isOwn &&
    !isDeleted &&
    message.type === 'text' &&
    !decryptFailed &&
    message.id > 0 &&
    renderedAt - new Date(message.createdAt).getTime() <= EDIT_WINDOW_MS
  const canDelete = !isDeleted && message.id > 0 && (isOwn || canModerate)
  const senderLabel = getDisplayName(message.displayName, message.username)

  // Sudut gelembung menyesuaikan pengelompokan pesan berurutan
  const bubbleRadius = isOwn
    ? isGroupedWithPrev && isGroupedWithNext
      ? 'rounded-2xl rounded-r-md'
      : isGroupedWithPrev
        ? 'rounded-2xl rounded-tr-md rounded-br-sm'
        : isGroupedWithNext
          ? 'rounded-2xl rounded-br-md'
          : 'rounded-2xl rounded-br-sm'
    : isGroupedWithPrev && isGroupedWithNext
      ? 'rounded-2xl rounded-l-md'
      : isGroupedWithPrev
        ? 'rounded-2xl rounded-tl-md rounded-bl-sm'
        : isGroupedWithNext
          ? 'rounded-2xl rounded-bl-md'
          : 'rounded-2xl rounded-bl-sm'

  return (
    <div
      id={`msg-${message.id}`}
      className={`group flex w-full flex-col ${isOwn ? 'items-end' : 'items-start'} ${
        isHighlighted ? 'rounded-2xl bg-primary/15 p-1.5 ring-1 ring-primary/30 transition-all' : ''
      }`}
    >
      <div
        className={`flex max-w-[86%] items-end gap-2 sm:max-w-[72%] ${
          isOwn ? 'flex-row-reverse' : 'flex-row'
        }`}
      >
        <div
          className={`relative px-3.5 py-2.5 transition-shadow ${bubbleRadius} ${
            isOwn
              ? 'bg-linear-to-br from-primary to-secondary text-primary-content shadow-sm shadow-primary/15'
              : 'border border-base-300/80 bg-base-100 text-base-content shadow-2xs'
          }`}
        >
          {isGroup && !isOwn && !isGroupedWithPrev && (
            <p className="mb-1 text-xs font-bold text-primary">{senderLabel}</p>
          )}

          {message.replyTo && !isDeleted && (
            <a
              href={`#msg-${message.replyTo.id}`}
              className={`mb-2 block rounded-xl border-l-2 px-2.5 py-1.5 text-xs transition ${
                isOwn
                  ? 'border-white/70 bg-white/12 text-white/95 hover:bg-white/18'
                  : 'border-primary bg-base-200/80 text-base-content/80 hover:bg-base-200'
              }`}
            >
              <p className="font-bold">
                {getDisplayName(message.replyTo.displayName, message.replyTo.username)}
              </p>
              <p className="truncate opacity-85">
                {message.replyTo.isDeleted
                  ? 'Pesan telah dihapus'
                  : message.replyTo.type === 'image'
                    ? '📷 Gambar'
                    : resolvedReplyText}
              </p>
            </a>
          )}

          {isDeleted ? (
            <p className="text-sm italic opacity-70">🚫 Pesan ini telah dihapus</p>
          ) : message.type === 'image' && message.attachmentUrl ? (
            <div className="flex flex-col gap-1.5">
              {imageLoading ? (
                <div className="flex h-44 w-60 items-center justify-center rounded-xl bg-base-300/35 text-xs">
                  <span className="loading loading-spinner loading-sm mr-2" />
                  Mendekripsi gambar...
                </div>
              ) : imageObjectUrl ? (
                <a
                  href={imageObjectUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block overflow-hidden rounded-xl ring-1 ring-black/10"
                >
                  <img
                    src={imageObjectUrl}
                    alt={resolvedText || 'Gambar'}
                    className="max-h-72 max-w-xs object-cover transition duration-200 hover:scale-[1.01]"
                    loading="lazy"
                  />
                </a>
              ) : (
                <div className="rounded-xl bg-base-300/35 px-3 py-2 text-xs">
                  🔒 Gambar terenkripsi tidak dapat dibuka
                </div>
              )}
              {resolvedText && !decryptFailed && (
                <p className="text-xs opacity-85">{resolvedText}</p>
              )}
            </div>
          ) : message.type === 'file' && message.attachmentUrl ? (
            <button
              type="button"
              onClick={handleDownloadFile}
              className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
                isOwn
                  ? 'bg-white/15 hover:bg-white/25'
                  : 'border border-base-300/70 bg-base-200/70 hover:bg-base-200'
              }`}
            >
              <span
                className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${
                  isOwn ? 'bg-white/20 text-white' : 'bg-primary/12 text-primary'
                }`}
              >
                <FileText className="size-4.5" />
              </span>
              <span className="max-w-50 truncate font-semibold">
                {resolvedText || 'Lampiran berkas'}
              </span>
              <Download className="size-4 shrink-0 opacity-80" />
            </button>
          ) : (
            <p className="whitespace-pre-wrap wrap-break-word text-sm leading-relaxed">
              {resolvedText}
            </p>
          )}

          <div
            className={`mt-1 flex items-center justify-end gap-1 text-[10px] font-medium ${
              isOwn ? 'text-white/75' : 'text-base-content/50'
            }`}
          >
            {message.isEncrypted && !isDeleted && (
              <span title="Terenkripsi End-to-End">
                <Lock className="size-2.5" />
              </span>
            )}
            {message.editedAt && !isDeleted && <span>diedit</span>}
            <span>{formatMessageTime(message.createdAt)}</span>
            {isOwn && !isDeleted && (
              <span className="ml-0.5 inline-flex items-center">
                {message.optimisticStatus === 'sending' ? (
                  <Clock className="size-3 opacity-75" />
                ) : message.optimisticStatus === 'failed' ? (
                  <AlertCircle className="size-3.5 text-rose-200" />
                ) : isRead ? (
                  <CheckCheck className="size-3.5 text-sky-200" />
                ) : (
                  <Check className="size-3.5 opacity-80" />
                )}
              </span>
            )}
          </div>
        </div>

        {/* Bilah Aksi Mengambang saat Hover */}
        {!isDeleted && message.id > 0 && (
          <div className="relative flex items-center gap-0.5 rounded-full border border-base-300/80 bg-base-100/95 px-1 py-0.5 opacity-0 shadow-md backdrop-blur-xs transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={() => setShowReactions((v) => !v)}
              className="flex size-7 items-center justify-center rounded-full text-base-content/70 transition hover:bg-base-200 hover:text-primary"
              title="Beri reaksi"
            >
              <SmilePlus className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onReply(message, resolvedText)}
              className="flex size-7 items-center justify-center rounded-full text-base-content/70 transition hover:bg-base-200 hover:text-primary"
              title="Balas"
            >
              <Reply className="size-3.5" />
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(message, resolvedText)}
                className="flex size-7 items-center justify-center rounded-full text-base-content/70 transition hover:bg-base-200 hover:text-primary"
                title="Edit pesan"
              >
                <Pencil className="size-3.5" />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => onDelete(message)}
                className="flex size-7 items-center justify-center rounded-full text-error/80 transition hover:bg-error/10 hover:text-error"
                title="Hapus pesan"
              >
                <Trash2 className="size-3.5" />
              </button>
            )}

            {showReactions && (
              <div
                className={`animate-fade-up absolute bottom-9 z-20 flex items-center gap-0.5 rounded-full border border-base-300/90 bg-base-100 px-2 py-1 shadow-xl ${
                  isOwn ? 'right-0' : 'left-0'
                }`}
              >
                {ALLOWED_REACTIONS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    onClick={() => {
                      onReact(message.id, emoji)
                      setShowReactions(false)
                    }}
                    className="rounded-full p-1 text-base transition hover:scale-125 hover:bg-base-200"
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {message.optimisticStatus === 'failed' && message.optimisticError && (
        <p className="mt-1 text-xs font-medium text-error">{message.optimisticError}</p>
      )}

      {!isDeleted && message.reactions.length > 0 && (
        <div className="mt-1 flex flex-wrap gap-1 px-1">
          {message.reactions.map((r) => {
            const reactedByMe = r.userIds.includes(currentUserId)
            return (
              <button
                key={r.emoji}
                type="button"
                onClick={() => onReact(message.id, r.emoji as ReactionEmoji)}
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium shadow-2xs transition hover:-translate-y-0.5 ${
                  reactedByMe
                    ? 'border-primary/40 bg-primary/14 text-primary'
                    : 'border-base-300/80 bg-base-100 text-base-content/80 hover:bg-base-200'
                }`}
              >
                <span>{r.emoji}</span>
                <span>{r.userIds.length}</span>
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
