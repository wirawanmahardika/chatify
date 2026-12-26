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
import { useState } from 'react'
import { e2eeEngine } from '../../../lib/crypto/e2ee'
import { ALLOWED_REACTIONS, type ChatMessage, type ReactionEmoji } from '../../../lib/types'
import { useUiStore } from '../../../shared/stores/uiStore'
import { formatMessageTime, getDisplayName } from '../../../shared/utils/format'
import { useMessageDecryption } from '../hooks/useMessageDecryption'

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

  const { resolvedText, decryptFailed, resolvedReplyText, imageLoading, imageObjectUrl } =
    useMessageDecryption(message)

  const handleDownloadFile = async () => {
    if (!message.attachmentUrl) return
    if (!message.attachmentUrl.endsWith('.enc')) {
      window.open(message.attachmentUrl, '_blank', 'noopener,noreferrer')
      return
    }
    try {
      const decrypted = await e2eeEngine.decryptAttachmentBlob(
        message.roomId,
        message.attachmentUrl,
      )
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
