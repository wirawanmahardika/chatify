import { useQueryClient } from '@tanstack/react-query'
import { Paperclip, SendHorizontal, X } from 'lucide-react'
import { type ChangeEvent, type KeyboardEvent, useEffect, useRef, useState } from 'react'
import { ApiError, messagesApi, roomsApi } from '../../../lib/api'
import { E2EEError, e2eeEngine } from '../../../lib/crypto/e2ee'
import type { ChatMessage } from '../../../lib/types'
import { wsClient } from '../../../lib/ws'
import { useUiStore } from '../../../shared/stores/uiStore'
import { getDisplayName } from '../../../shared/utils/format'

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const ALLOWED_UPLOAD_MIMES = new Set([
  'image/jpeg',
  'image/png',
  'image/gif',
  'image/webp',
  'application/pdf',
  'text/plain',
  'application/zip',
  'application/x-zip-compressed',
])

export interface MessageActionTarget {
  message: ChatMessage
  text: string
}

interface ChatComposerProps {
  roomId: string
  currentUserId: string
  currentUsername: string
  currentDisplayName: string | null
  replyTarget: MessageActionTarget | null
  editTarget: MessageActionTarget | null
  onClearReply: () => void
  onClearEdit: () => void
}

export function ChatComposer({
  roomId,
  currentUserId,
  currentUsername,
  currentDisplayName,
  replyTarget,
  editTarget,
  onClearReply,
  onClearEdit,
}: ChatComposerProps) {
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)
  const draft = useUiStore((s) => s.drafts[roomId] ?? '')
  const setDraft = useUiStore((s) => s.setDraft)

  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [sending, setSending] = useState(false)

  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastTypingSentRef = useRef<boolean>(false)

  useEffect(() => {
    if (replyTarget || editTarget) {
      textareaRef.current?.focus()
    }
  }, [replyTarget, editTarget])

  useEffect(() => {
    return () => {
      if (typingTimeoutRef.current) {
        clearTimeout(typingTimeoutRef.current)
      }
      if (lastTypingSentRef.current) {
        lastTypingSentRef.current = false
        wsClient.send({ type: 'typing:update', roomId, isTyping: false })
      }
    }
  }, [roomId])

  const emitTyping = (isTyping: boolean) => {
    if (lastTypingSentRef.current === isTyping) return
    lastTypingSentRef.current = isTyping
    wsClient.send({ type: 'typing:update', roomId, isTyping })
  }

  const handleInputChange = (value: string) => {
    setDraft(roomId, value)
    if (value.trim().length > 0) {
      emitTyping(true)
      if (typingTimeoutRef.current) clearTimeout(typingTimeoutRef.current)
      typingTimeoutRef.current = setTimeout(() => emitTyping(false), 3000)
    } else {
      emitTyping(false)
    }
  }

  const handleSend = async () => {
    const rawText = draft.trim()
    if (!rawText || sending) return

    setSending(true)
    try {
      // Enkripsi wajib E2EE (tidak pernah diam-diam downgrade ke plaintext!)
      const cipher = await e2eeEngine.encryptForRoom(roomId, rawText)

      if (editTarget) {
        await messagesApi.edit(editTarget.message.id, cipher)
        onClearEdit()
        setDraft(roomId, '')
        return
      }

      const clientTempId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`
      const optimisticMsg: ChatMessage = {
        id: -Date.now(),
        roomId,
        userId: currentUserId,
        username: currentUsername,
        displayName: currentDisplayName,
        type: 'text',
        content: cipher,
        plaintextPreview: rawText,
        isEncrypted: true,
        createdAt: new Date().toISOString(),
        editedAt: null,
        deletedAt: null,
        replyTo: replyTarget
          ? {
              id: replyTarget.message.id,
              username: replyTarget.message.username,
              displayName: replyTarget.message.displayName,
              type: replyTarget.message.type,
              content: replyTarget.text,
              isEncrypted: false,
              isDeleted: false,
            }
          : null,
        reactions: [],
        clientTempId,
        optimisticStatus: 'sending',
      }

      const sent = wsClient.send({
        type: 'message:send',
        roomId,
        content: cipher,
        replyToId: replyTarget?.message.id,
        clientTempId,
      })

      if (!sent) {
        pushToast('error', 'Koneksi real-time sedang terputus. Coba kirim ulang sebentar lagi.')
        return
      }

      queryClient.setQueryData<{
        pages: Array<{ messages: ChatMessage[]; hasMore: boolean; nextCursor: number | null }>
        pageParams: Array<number | undefined>
      }>(['messages', roomId], (old) => {
        if (!old) return old
        return {
          ...old,
          pages: old.pages.map((p, idx) =>
            idx === 0 ? { ...p, messages: [...p.messages, optimisticMsg] } : p,
          ),
        }
      })

      setDraft(roomId, '')
      onClearReply()
      emitTyping(false)
    } catch (err) {
      if (err instanceof E2EEError) {
        pushToast('warning', err.message)
      } else if (err instanceof ApiError) {
        pushToast('error', err.message)
      } else {
        pushToast('error', 'Gagal mengenkripsi atau mengirim pesan')
      }
    } finally {
      setSending(false)
    }
  }

  const handleKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      void handleSend()
    }
  }

  const handleFileSelected = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    const normalizedMime = (file.type || '').split(';')[0].trim().toLowerCase()
    if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
      pushToast('error', 'Ukuran berkas maksimal 5 MB')
      return
    }
    if (!ALLOWED_UPLOAD_MIMES.has(normalizedMime)) {
      pushToast('error', 'Format berkas tidak didukung (JPG, PNG, GIF, WEBP, PDF, TXT, ZIP)')
      return
    }

    setUploadProgress(5)
    try {
      const [encryptedBytes, encryptedName] = await Promise.all([
        e2eeEngine.encryptAttachmentForRoom(roomId, file),
        e2eeEngine.encryptForRoom(roomId, file.name || 'lampiran'),
      ])
      const formData = new FormData()
      formData.set('e2ee', '1')
      formData.set('e2eeType', normalizedMime.startsWith('image/') ? 'image' : 'file')
      formData.set('e2eeName', encryptedName)
      formData.set(
        'file',
        new File([encryptedBytes], 'encrypted.enc', { type: 'application/octet-stream' }),
      )

      await roomsApi.uploadAttachment(roomId, formData, (pct) => setUploadProgress(pct))
      pushToast('success', 'Lampiran terenkripsi berhasil dikirim')
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Gagal mengunggah lampiran terenkripsi',
      )
    } finally {
      setUploadProgress(null)
    }
  }

  return (
    <>
      {uploadProgress !== null && (
        <div className="border-t border-base-300/80 bg-base-100/95 px-4 py-2.5 backdrop-blur-md">
          <div className="w-full">
            <div className="flex items-center justify-between text-xs font-medium text-base-content/75">
              <span>Mengenkripsi & mengunggah lampiran...</span>
              <span className="font-mono text-primary">{uploadProgress}%</span>
            </div>
            <progress
              className="progress progress-primary mt-1.5 h-1.5 w-full"
              value={uploadProgress}
              max={100}
            />
          </div>
        </div>
      )}

      <footer className="shrink-0 border-t border-base-300/75 bg-base-100/90 px-3 py-3 backdrop-blur-md sm:px-5">
        <div className="w-full">
          {(replyTarget || editTarget) && (
            <div className="animate-fade-up mb-2 flex items-center justify-between gap-2 rounded-2xl border border-primary/25 bg-primary/8 px-3.5 py-2 text-xs">
              <div className="min-w-0 border-l-2 border-primary pl-2.5">
                <p className="font-bold text-primary">
                  {editTarget
                    ? 'Mengedit pesan'
                    : `Membalas ${getDisplayName(replyTarget?.message.displayName, replyTarget?.message.username)}`}
                </p>
                <p className="truncate text-base-content/75">
                  {editTarget ? editTarget.text : replyTarget?.text}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  onClearReply()
                  if (editTarget) {
                    onClearEdit()
                    setDraft(roomId, '')
                  }
                }}
                className="flex size-6 shrink-0 items-center justify-center rounded-full text-base-content/60 hover:bg-base-100 hover:text-base-content"
                aria-label="Batal"
              >
                <X className="size-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2 rounded-2xl border border-base-300/90 bg-base-200/55 p-1.5 shadow-2xs transition focus-within:border-primary/55 focus-within:bg-base-100 focus-within:ring-2 focus-within:ring-primary/15">
            <input
              ref={fileInputRef}
              type="file"
              onChange={handleFileSelected}
              accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,text/plain,application/zip"
              className="hidden"
            />
            <button
              type="button"
              disabled={uploadProgress !== null}
              onClick={() => fileInputRef.current?.click()}
              className="flex size-9.5 shrink-0 items-center justify-center rounded-xl text-base-content/65 transition hover:bg-base-200 hover:text-primary disabled:opacity-40"
              title="Kirim gambar atau berkas terenkripsi (maks. 5 MB)"
            >
              <Paperclip className="size-4.5" />
            </button>

            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => handleInputChange(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Ketik pesan terenkripsi... (Enter kirim, Shift+Enter baris baru)"
              rows={1}
              className="max-h-32 min-h-9.5 grow resize-none bg-transparent py-2 text-sm leading-snug outline-none placeholder:text-base-content/45"
            />

            <button
              type="button"
              disabled={!draft.trim() || sending}
              onClick={() => void handleSend()}
              className="flex size-9.5 shrink-0 items-center justify-center rounded-xl bg-linear-to-r from-primary to-secondary text-primary-content shadow-sm shadow-primary/25 transition hover:brightness-105 disabled:opacity-40 disabled:shadow-none"
              aria-label="Kirim pesan"
            >
              {sending ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <SendHorizontal className="size-4" />
              )}
            </button>
          </div>
        </div>
      </footer>
    </>
  )
}
