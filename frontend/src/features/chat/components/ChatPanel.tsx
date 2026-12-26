import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  ArrowLeft,
  Bell,
  BellOff,
  Lock,
  Paperclip,
  Search,
  SendHorizontal,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react'
import {
  type ChangeEvent,
  type KeyboardEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ApiError, messagesApi, roomsApi } from '../../../lib/api'
import { E2EEError, e2eeEngine } from '../../../lib/crypto/e2ee'
import {
  type DecryptedMessageRecord,
  removeDecryptedMessage,
  searchDecryptedRoomMessages,
} from '../../../lib/db'
import type { ChatMessage, ReactionEmoji, RoomSummary } from '../../../lib/types'
import { wsClient } from '../../../lib/ws'
import { Avatar } from '../../../shared/components/Avatar'
import { useUiStore } from '../../../shared/stores/uiStore'
import {
  formatDateDivider,
  formatLastSeen,
  formatMessageTime,
  getDisplayName,
} from '../../../shared/utils/format'
import { GroupMembersModal } from './GroupModals'
import { MessageBubble } from './MessageBubble'

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024
const GROUP_WINDOW_MS = 5 * 60 * 1000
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

function isSameMessageCluster(a: ChatMessage | undefined, b: ChatMessage | undefined): boolean {
  if (!a || !b) return false
  if (a.userId !== b.userId) return false
  if (a.deletedAt || b.deletedAt) return false
  const dateA = new Date(a.createdAt)
  const dateB = new Date(b.createdAt)
  if (dateA.toDateString() !== dateB.toDateString()) return false
  return Math.abs(dateB.getTime() - dateA.getTime()) <= GROUP_WINDOW_MS
}

interface ChatPanelProps {
  roomId: string
  currentUserId: string
  currentUsername: string
  currentDisplayName: string | null
  onBack: () => void
  onRoomRemoved: () => void
}

export function ChatPanel({
  roomId,
  currentUserId,
  currentUsername,
  currentDisplayName,
  onBack,
  onRoomRemoved,
}: ChatPanelProps) {
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)
  const draft = useUiStore((s) => s.drafts[roomId] ?? '')
  const setDraft = useUiStore((s) => s.setDraft)
  const typingUsersMap = useUiStore((s) => s.typingByRoom[roomId])

  const [replyTarget, setReplyTarget] = useState<{ message: ChatMessage; text: string } | null>(
    null,
  )
  const [editTarget, setEditTarget] = useState<{ message: ChatMessage; text: string } | null>(null)
  const [showGroupModal, setShowGroupModal] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState<DecryptedMessageRecord[]>([])
  const [highlightedMsgId, setHighlightedMsgId] = useState<number | null>(null)
  const [uploadProgress, setUploadProgress] = useState<number | null>(null)
  const [sending, setSending] = useState(false)

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const typingTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const lastTypingSentRef = useRef<boolean>(false)
  const prevLastMsgKeyRef = useRef<string | null>(null)
  const preserveScrollRef = useRef<{ prevHeight: number; prevTop: number } | null>(null)

  const roomQuery = useQuery({
    queryKey: ['room', roomId],
    queryFn: () => roomsApi.get(roomId),
    enabled: Boolean(roomId),
  })

  const messagesQuery = useInfiniteQuery({
    queryKey: ['messages', roomId],
    queryFn: ({ pageParam }) =>
      roomsApi.getMessages(roomId, { beforeId: pageParam, limit: 30 }),
    initialPageParam: undefined as number | undefined,
    getNextPageParam: (lastPage) =>
      lastPage.hasMore ? (lastPage.nextCursor ?? undefined) : undefined,
    enabled: Boolean(roomId),
  })

  const allMessages = useMemo(() => {
    if (!messagesQuery.data) return []
    // Pages[0] adalah terbaru, pages[1+] lebih lama -> balik urutan halaman agar kronologis
    const pages = [...messagesQuery.data.pages].reverse()
    return pages.flatMap((p) => p.messages)
  }, [messagesQuery.data])

  const lastMessage = allMessages.length > 0 ? allMessages[allMessages.length - 1] : null
  const lastMsgKey = lastMessage ? (lastMessage.clientTempId || String(lastMessage.id)) : null
  const latestIncomingMsgId = useMemo(() => {
    for (let i = allMessages.length - 1; i >= 0; i--) {
      const m = allMessages[i]
      if (m.id > 0 && m.userId !== currentUserId) return m.id
    }
    return null
  }, [allMessages, currentUserId])

  // Tandai sudah dibaca saat membuka room atau saat pesan masuk baru tiba di room aktif
  useEffect(() => {
    if (!roomId) return
    const sentViaWs = wsClient.send({ type: 'room:read', roomId })
    if (!sentViaWs) {
      void roomsApi.markRead(roomId).catch(() => {})
    }
    queryClient.setQueryData<{ rooms: RoomSummary[] }>(['rooms'], (old) => {
      if (!old) return old
      return {
        rooms: old.rooms.map((r) => (r.id === roomId ? { ...r, unreadCount: 0 } : r)),
      }
    })
  }, [roomId, latestIncomingMsgId, queryClient])

  // Pertahankan posisi scroll saat pesan lama selesai dimuat di bagian atas
  useLayoutEffect(() => {
    const saved = preserveScrollRef.current
    const container = scrollContainerRef.current
    if (!saved || !container) return
    const delta = container.scrollHeight - saved.prevHeight
    container.scrollTop = saved.prevTop + Math.max(0, delta)
    preserveScrollRef.current = null
  }, [allMessages.length])

  // Auto-scroll ke bawah hanya saat membuka room atau ada pesan baru di bagian bawah
  useEffect(() => {
    if (lastMsgKey && lastMsgKey !== prevLastMsgKeyRef.current) {
      bottomRef.current?.scrollIntoView({
        behavior: prevLastMsgKeyRef.current === null ? 'auto' : 'smooth',
      })
    }
    prevLastMsgKeyRef.current = lastMsgKey
  }, [lastMsgKey, roomId])

  const handleLoadOlder = () => {
    const container = scrollContainerRef.current
    if (container) {
      preserveScrollRef.current = {
        prevHeight: container.scrollHeight,
        prevTop: container.scrollTop,
      }
    }
    void messagesQuery.fetchNextPage()
  }

  // Pencarian pesan terenkripsi secara lokal di Dexie IndexedDB
  useEffect(() => {
    if (!showSearch || searchTerm.trim().length < 2) return
    let cancelled = false
    void searchDecryptedRoomMessages(roomId, searchTerm).then((rows) => {
      if (!cancelled) setSearchResults(rows)
    })
    return () => {
      cancelled = true
    }
  }, [roomId, searchTerm, showSearch])

  const muteMutation = useMutation({
    mutationFn: () => roomsApi.toggleMute(roomId),
    onSuccess: (res) => {
      queryClient.setQueryData(['room', roomId], (old: typeof roomQuery.data) =>
        old ? { room: { ...old.room, isMuted: res.isMuted } } : old,
      )
      void queryClient.invalidateQueries({ queryKey: ['rooms'] })
      pushToast('info', res.isMuted ? 'Notifikasi obrolan dibisukan' : 'Notifikasi obrolan diaktifkan')
    },
  })

  const deleteMsgMutation = useMutation({
    mutationFn: (messageId: number) => messagesApi.remove(messageId),
    onSuccess: (_, messageId) => {
      void removeDecryptedMessage(messageId)
      setSearchResults((prev) => prev.filter((item) => item.id !== messageId))
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus pesan'),
  })

  const reactMutation = useMutation({
    mutationFn: ({ messageId, emoji }: { messageId: number; emoji: ReactionEmoji }) =>
      messagesApi.react(messageId, emoji),
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal memberi reaksi'),
  })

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
        setEditTarget(null)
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
      setReplyTarget(null)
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

  const room = roomQuery.data?.room
  const roomTitle = room
    ? room.type === 'group'
      ? room.name || 'Grup'
      : getDisplayName(room.opponentDisplayName, room.opponentName)
    : 'Memuat...'

  const typingList = typingUsersMap ? Object.values(typingUsersMap) : []
  const subtitle =
    typingList.length > 0
      ? `${typingList.map((t) => t.name).join(', ')} sedang mengetik...`
      : room?.type === 'group'
        ? `${room.memberCount} anggota`
        : room?.isOpponentOnline
          ? 'Online'
          : formatLastSeen(room?.opponentLastSeenAt)

  const readUpToMs = room?.readUpTo ? new Date(room.readUpTo).getTime() : null

  return (
    <div className="flex h-full flex-col bg-base-200">
      {/* Header Obrolan */}
      <header className="z-10 flex h-16 shrink-0 items-center justify-between gap-2 border-b border-base-300/80 bg-base-100/90 px-3 shadow-2xs backdrop-blur-md sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="flex size-9 items-center justify-center rounded-xl text-base-content/75 transition hover:bg-base-200 md:hidden"
            aria-label="Kembali ke daftar obrolan"
          >
            <ArrowLeft className="size-5" />
          </button>
          <Avatar
            name={roomTitle}
            src={room?.opponentAvatarUrl}
            size="md"
            isGroup={room?.type === 'group'}
            online={room?.type === 'direct' ? room.isOpponentOnline : undefined}
          />
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h2 className="truncate text-sm font-bold tracking-tight sm:text-base">{roomTitle}</h2>
              <span
                className="inline-flex shrink-0 items-center gap-1 rounded-full border border-success/25 bg-success/10 px-2 py-0.5 text-[10px] font-semibold text-success"
                title="Pesan dienkripsi ujung-ke-ujung"
              >
                <Lock className="size-2.5" />
                E2EE
              </span>
            </div>
            <p
              className={`truncate text-xs ${
                typingList.length > 0
                  ? 'font-semibold text-primary'
                  : room?.isOpponentOnline
                    ? 'font-medium text-success'
                    : 'text-base-content/55'
              }`}
            >
              {subtitle}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={() => setShowSearch((v) => !v)}
            className={`flex size-9 items-center justify-center rounded-xl transition ${
              showSearch
                ? 'bg-primary/14 text-primary'
                : 'text-base-content/70 hover:bg-base-200 hover:text-base-content'
            }`}
            title="Cari pesan (mendukung pesan terenkripsi)"
          >
            <Search className="size-4.5" />
          </button>
          <button
            type="button"
            onClick={() => muteMutation.mutate()}
            className={`flex size-9 items-center justify-center rounded-xl transition ${
              room?.isMuted
                ? 'bg-warning/15 text-warning'
                : 'text-base-content/70 hover:bg-base-200 hover:text-base-content'
            }`}
            title={room?.isMuted ? 'Aktifkan notifikasi' : 'Bisukan notifikasi'}
          >
            {room?.isMuted ? <BellOff className="size-4.5" /> : <Bell className="size-4.5" />}
          </button>
          {room?.type === 'group' && (
            <button
              type="button"
              onClick={() => setShowGroupModal(true)}
              className="flex size-9 items-center justify-center rounded-xl text-base-content/70 transition hover:bg-base-200 hover:text-base-content"
              title="Info & Anggota Grup"
            >
              <Users className="size-4.5" />
            </button>
          )}
        </div>
      </header>

      {/* Panel Pencarian Lokal (mendukung pesan terenkripsi!) */}
      {showSearch && (
        <div className="animate-fade-up border-b border-base-300/80 bg-base-100/95 px-4 py-3 shadow-xs backdrop-blur-md">
          <div className="w-full">
            <div className="flex items-center gap-2">
              <div className="flex h-10 grow items-center gap-2 rounded-xl border border-base-300 bg-base-200/60 px-3 focus-within:border-primary focus-within:bg-base-100">
                <Search className="size-4 shrink-0 text-base-content/45" />
                <input
                  type="text"
                  value={searchTerm}
                  onChange={(e) => setSearchTerm(e.target.value)}
                  placeholder="Cari pesan terenkripsi yang sudah dimuat di perangkat ini..."
                  className="grow bg-transparent text-sm outline-none"
                  autoFocus
                />
                {searchTerm.trim().length >= 2 && (
                  <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-semibold text-primary">
                    {searchResults.length} hasil
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={() => {
                  setShowSearch(false)
                  setSearchTerm('')
                }}
                className="flex size-9 items-center justify-center rounded-xl text-base-content/65 hover:bg-base-200"
                aria-label="Tutup pencarian"
              >
                <X className="size-4" />
              </button>
            </div>
            {searchTerm.trim().length >= 2 && (
              <div className="mt-2.5 max-h-48 divide-y divide-base-200 overflow-y-auto rounded-xl border border-base-300/80 bg-base-100">
                {searchResults.length === 0 ? (
                  <p className="p-3.5 text-center text-xs text-base-content/55">
                    Tidak ada pesan cocok dalam cache lokal ruang ini.
                  </p>
                ) : (
                  searchResults.map((res) => (
                    <button
                      key={res.id}
                      type="button"
                      onClick={() => {
                        setHighlightedMsgId(res.id)
                        document
                          .getElementById(`msg-${res.id}`)
                          ?.scrollIntoView({ behavior: 'smooth', block: 'center' })
                        setTimeout(() => setHighlightedMsgId(null), 2500)
                      }}
                      className="flex w-full flex-col gap-0.5 px-3.5 py-2.5 text-left text-xs transition hover:bg-primary/8"
                    >
                      <div className="flex justify-between text-base-content/55">
                        <span className="font-semibold text-primary">@{res.username}</span>
                        <span>{formatMessageTime(res.createdAt)}</span>
                      </div>
                      <p className="truncate text-base-content/85">{res.plaintext}</p>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Daftar Pesan */}
      <div
        ref={scrollContainerRef}
        className="chat-canvas-pattern flex-1 overflow-y-auto px-3 py-5 sm:px-6"
      >
        {messagesQuery.hasNextPage && (
          <div className="mb-5 flex justify-center">
            <button
              type="button"
              disabled={messagesQuery.isFetchingNextPage}
              onClick={handleLoadOlder}
              className="rounded-full border border-base-300/80 bg-base-100/90 px-4 py-1.5 text-xs font-semibold text-base-content/75 shadow-xs backdrop-blur-xs transition hover:border-primary/40 hover:text-primary"
            >
              {messagesQuery.isFetchingNextPage ? 'Memuat pesan...' : 'Muat pesan lebih lama'}
            </button>
          </div>
        )}

        {messagesQuery.isLoading && (
          <div className="flex h-full items-center justify-center">
            <span className="loading loading-spinner loading-md text-primary" />
          </div>
        )}

        {!messagesQuery.isLoading && allMessages.length === 0 && (
          <div className="animate-fade-up mx-auto my-12 max-w-sm rounded-3xl border border-base-300/75 bg-base-100/90 p-6 text-center shadow-sm backdrop-blur-xs">
            <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-success/12 text-success">
              <ShieldCheck className="size-6" />
            </div>
            <p className="text-sm font-bold">Obrolan Terenkripsi End-to-End</p>
            <p className="mt-1.5 text-xs leading-relaxed text-base-content/65">
              Pesan dan lampiran di ruang ini dienkripsi langsung di perangkat Anda. Mulai
              percakapan pertama sekarang!
            </p>
          </div>
        )}

        <div className="flex w-full flex-col">
          {allMessages.map((msg, idx) => {
            const prev = allMessages[idx - 1]
            const next = allMessages[idx + 1]
            const showDivider =
              !prev || new Date(prev.createdAt).toDateString() !== new Date(msg.createdAt).toDateString()
            const groupedWithPrev = !showDivider && isSameMessageCluster(prev, msg)
            const groupedWithNext = isSameMessageCluster(msg, next)
            const isRead =
              msg.userId === currentUserId &&
              readUpToMs !== null &&
              new Date(msg.createdAt).getTime() <= readUpToMs

            return (
              <div
                key={msg.clientTempId || msg.id}
                className={showDivider ? 'mt-1' : groupedWithPrev ? 'mt-1' : 'mt-3'}
              >
                {showDivider && (
                  <div className="my-3.5 flex justify-center">
                    <span className="rounded-full border border-base-300/80 bg-base-100/90 px-3.5 py-1 text-[11px] font-semibold text-base-content/65 shadow-2xs backdrop-blur-xs">
                      {formatDateDivider(msg.createdAt)}
                    </span>
                  </div>
                )}
                <MessageBubble
                  message={msg}
                  currentUserId={currentUserId}
                  isGroup={room?.type === 'group'}
                  canModerate={Boolean(room?.canModerate)}
                  isRead={isRead}
                  isHighlighted={highlightedMsgId === msg.id}
                  isGroupedWithPrev={groupedWithPrev}
                  isGroupedWithNext={groupedWithNext}
                  onReply={(m, text) => {
                    setEditTarget(null)
                    setReplyTarget({ message: m, text })
                    textareaRef.current?.focus()
                  }}
                  onEdit={(m, text) => {
                    setReplyTarget(null)
                    setEditTarget({ message: m, text })
                    setDraft(roomId, text)
                    textareaRef.current?.focus()
                  }}
                  onDelete={(m) => deleteMsgMutation.mutate(m.id)}
                  onReact={(messageId, emoji) => reactMutation.mutate({ messageId, emoji })}
                />
              </div>
            )
          })}

          {typingList.length > 0 && (
            <div className="animate-fade-up mt-3 flex items-center gap-2 self-start rounded-2xl rounded-bl-sm border border-base-300/80 bg-base-100 px-3.5 py-2.5 text-xs text-base-content/65 shadow-2xs">
              <span className="flex items-center gap-1" aria-hidden="true">
                <span className="typing-dot size-1.5 rounded-full bg-primary" />
                <span className="typing-dot size-1.5 rounded-full bg-primary" />
                <span className="typing-dot size-1.5 rounded-full bg-primary" />
              </span>
              <span>{typingList.map((t) => t.name).join(', ')} mengetik</span>
            </div>
          )}

          <div ref={bottomRef} />
        </div>
      </div>

      {/* Indikator progres unggah */}
      {uploadProgress !== null && (
        <div className="border-t border-base-300/80 bg-base-100/95 px-4 py-2.5 backdrop-blur-md">
          <div className="w-full">
            <div className="flex items-center justify-between text-xs font-medium text-base-content/75">
              <span>Mengenkripsi & mengunggah lampiran...</span>
              <span className="font-mono text-primary">{uploadProgress}%</span>
            </div>
            <progress className="progress progress-primary mt-1.5 h-1.5 w-full" value={uploadProgress} max={100} />
          </div>
        </div>
      )}

      {/* Composer Mengambang */}
      <footer className="shrink-0 border-t border-base-300/75 bg-base-100/90 px-3 py-3 backdrop-blur-md sm:px-5">
        <div className="w-full">
          {/* Bar Balas / Edit */}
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
                  setReplyTarget(null)
                  if (editTarget) {
                    setEditTarget(null)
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

      {room?.type === 'group' && (
        <GroupMembersModal
          roomId={roomId}
          currentUserId={currentUserId}
          open={showGroupModal}
          onClose={() => setShowGroupModal(false)}
          onLeftGroup={onRoomRemoved}
        />
      )}
    </div>
  )
}
