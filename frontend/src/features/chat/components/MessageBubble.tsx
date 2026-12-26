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
import { useEffect, useState } from 'react'
import { e2eeEngine, isE2EECiphertext } from '../../../lib/crypto/e2ee'
import { cacheDecryptedMessage } from '../../../lib/db'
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
  const [decryptedReply, setDecryptedReply] = useState<{ cipher: string; text: string } | null>(
    null,
  )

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

  // Dekripsi teks / nama file pesan + cache ke Dexie untuk pencarian lokal
  useEffect(() => {
    if (isDeleted || message.plaintextPreview) return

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

    let cancelled = false
    const cipher = message.content
    void e2eeEngine
      .decryptForRoom(message.roomId, cipher)
      .then((plain) => {
        if (cancelled) return
        if (plain !== null) {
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
  ])

  // Dekripsi cuplikan balasan jika terenkripsi
  useEffect(() => {
    if (!replyCipher) return
    let cancelled = false
    void e2eeEngine
      .decryptForRoom(message.roomId, replyCipher)
      .then((plain) => {
        if (!cancelled) {
          setDecryptedReply({ cipher: replyCipher, text: plain ?? '🔒 Pesan terenkripsi' })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDecryptedReply({ cipher: replyCipher, text: '🔒 Pesan terenkripsi' })
        }
      })
    return () => {
      cancelled = true
    }
  }, [message.roomId, replyCipher])

  // Dekripsi gambar E2EE + bersihkan ObjectURL saat unmount (anti memory leak)
  useEffect(() => {
    if (!encryptedImageUrl) return
    let cancelled = false
    let createdBlobUrl: string | null = null

    void e2eeEngine
      .decryptAttachmentBlob(message.roomId, encryptedImageUrl)
      .then((result) => {
        if (cancelled) return
        if (result) {
          createdBlobUrl = URL.createObjectURL(result.blob)
          setDecryptedImage({ sourceUrl: encryptedImageUrl, blobUrl: createdBlobUrl, done: true })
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
      if (createdBlobUrl) {
        URL.revokeObjectURL(createdBlobUrl)
      }
    }
  }, [message.roomId, encryptedImageUrl])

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

  return (
    <div
      id={`msg-${message.id}`}
      className={`group flex w-full flex-col ${isOwn ? 'items-end' : 'items-start'} ${
        isHighlighted ? 'rounded-xl bg-primary/15 p-1 transition-colors' : ''
      }`}
    >
      <div className={`flex max-w-[85%] items-end gap-1.5 sm:max-w-[72%] ${isOwn ? 'flex-row-reverse' : 'flex-row'}`}>
        <div
          className={`relative rounded-2xl px-3.5 py-2 shadow-xs ${
            isOwn
              ? 'rounded-br-sm bg-primary text-primary-content'
              : 'rounded-bl-sm border border-base-300/70 bg-base-100 text-base-content'
          }`}
        >
          {isGroup && !isOwn && (
            <p className="mb-0.5 text-xs font-semibold text-primary">{senderLabel}</p>
          )}

          {message.replyTo && !isDeleted && (
            <a
              href={`#msg-${message.replyTo.id}`}
              className={`mb-1.5 block rounded-lg border-l-2 px-2.5 py-1 text-xs ${
                isOwn
                  ? 'border-primary-content/60 bg-primary-content/10 text-primary-content/90'
                  : 'border-primary bg-base-200/80 text-base-content/80'
              }`}
            >
              <p className="font-semibold">
                {getDisplayName(message.replyTo.displayName, message.replyTo.username)}
              </p>
              <p className="truncate">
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
                <div className="flex h-40 w-56 items-center justify-center rounded-xl bg-base-300/40 text-xs">
                  <span className="loading loading-spinner loading-sm mr-2" />
                  Mendekripsi gambar...
                </div>
              ) : imageObjectUrl ? (
                <a href={imageObjectUrl} target="_blank" rel="noopener noreferrer" className="block">
                  <img
                    src={imageObjectUrl}
                    alt={resolvedText || 'Gambar'}
                    className="max-h-72 max-w-xs rounded-xl object-cover"
                    loading="lazy"
                  />
                </a>
              ) : (
                <div className="rounded-xl bg-base-300/40 px-3 py-2 text-xs">
                  🔒 Gambar terenkripsi tidak dapat dibuka
                </div>
              )}
              {resolvedText && !decryptFailed && (
                <p className="text-xs opacity-80">{resolvedText}</p>
              )}
            </div>
          ) : message.type === 'file' && message.attachmentUrl ? (
            <button
              type="button"
              onClick={handleDownloadFile}
              className={`flex items-center gap-2.5 rounded-xl px-3 py-2 text-left text-sm transition ${
                isOwn ? 'bg-primary-content/15 hover:bg-primary-content/25' : 'bg-base-200 hover:bg-base-300/70'
              }`}
            >
              <FileText className="size-5 shrink-0" />
              <span className="max-w-52 truncate font-medium">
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
            className={`mt-1 flex items-center justify-end gap-1 text-[11px] ${
              isOwn ? 'text-primary-content/75' : 'text-base-content/55'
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
                  <AlertCircle className="size-3.5 text-error" />
                ) : isRead ? (
                  <CheckCheck className="size-3.5 text-sky-300" />
                ) : (
                  <Check className="size-3.5 opacity-80" />
                )}
              </span>
            )}
          </div>
        </div>

        {!isDeleted && message.id > 0 && (
          <div className="relative flex items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 focus-within:opacity-100">
            <button
              type="button"
              onClick={() => setShowReactions((v) => !v)}
              className="btn btn-ghost btn-xs btn-circle"
              title="Beri reaksi"
            >
              <SmilePlus className="size-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onReply(message, resolvedText)}
              className="btn btn-ghost btn-xs btn-circle"
              title="Balas"
            >
              <Reply className="size-3.5" />
            </button>
            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(message, resolvedText)}
                className="btn btn-ghost btn-xs btn-circle"
                title="Edit pesan"
              >
                <Pencil className="size-3.5" />
              </button>
            )}
            {canDelete && (
              <button
                type="button"
                onClick={() => onDelete(message)}
                className="btn btn-ghost btn-xs btn-circle text-error"
                title="Hapus pesan"
              >
                <Trash2 className="size-3.5" />
              </button>
            )}

            {showReactions && (
              <div
                className={`absolute bottom-8 z-20 flex items-center gap-1 rounded-full border border-base-300 bg-base-100 px-2 py-1 shadow-lg ${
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
        <p className="mt-0.5 text-xs text-error">{message.optimisticError}</p>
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
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs transition ${
                  reactedByMe
                    ? 'border-primary/40 bg-primary/15 text-primary'
                    : 'border-base-300 bg-base-100 text-base-content/80 hover:bg-base-200'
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
