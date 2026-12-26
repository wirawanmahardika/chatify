import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ShieldCheck } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ApiError, messagesApi, roomsApi } from '../../../lib/api'
import { removeDecryptedMessage } from '../../../lib/db'
import type { ChatMessage, ReactionEmoji, RoomSummary } from '../../../lib/types'
import { wsClient } from '../../../lib/ws'
import { useUiStore } from '../../../shared/stores/uiStore'
import { formatDateDivider, formatLastSeen, getDisplayName } from '../../../shared/utils/format'
import { ChatComposer, type MessageActionTarget } from './ChatComposer'
import { ChatHeader } from './ChatHeader'
import { ChatSearchBar } from './ChatSearchBar'
import { GroupMembersModal } from './GroupModals'
import { MessageBubble } from './MessageBubble'

const GROUP_WINDOW_MS = 5 * 60 * 1000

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
  initialJumpMsgId?: number | null
  onJumpHandled?: () => void
  onBack: () => void
  onRoomRemoved: () => void
}

const MAX_JUMP_FETCH_PAGES = 30

export function ChatPanel({
  roomId,
  currentUserId,
  currentUsername,
  currentDisplayName,
  initialJumpMsgId,
  onJumpHandled,
  onBack,
  onRoomRemoved,
}: ChatPanelProps) {
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)
  const setDraft = useUiStore((s) => s.setDraft)
  const typingUsersMap = useUiStore((s) => s.typingByRoom[roomId])

  const [replyTarget, setReplyTarget] = useState<MessageActionTarget | null>(null)
  const [editTarget, setEditTarget] = useState<MessageActionTarget | null>(null)
  const [showGroupModal, setShowGroupModal] = useState(false)
  const [showSearch, setShowSearch] = useState(false)
  const [searchRevision, setSearchRevision] = useState(0)
  const [highlightedMsgId, setHighlightedMsgId] = useState<number | null>(null)
  const [pendingScrollMsgId, setPendingScrollMsgId] = useState<number | null>(null)
  const [isJumping, setIsJumping] = useState(false)

  const scrollContainerRef = useRef<HTMLDivElement>(null)
  const bottomRef = useRef<HTMLDivElement>(null)
  const prevLastMsgKeyRef = useRef<string | null>(null)
  const preserveScrollRef = useRef<{ prevHeight: number; prevTop: number } | null>(null)
  const highlightTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const handledInitialJumpRef = useRef<number | null>(null)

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

  const triggerHighlight = useCallback((msgId: number) => {
    if (highlightTimerRef.current) {
      clearTimeout(highlightTimerRef.current)
    }
    setHighlightedMsgId(msgId)
    highlightTimerRef.current = setTimeout(() => {
      setHighlightedMsgId(null)
      highlightTimerRef.current = null
    }, 2500)
  }, [])

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current) {
        clearTimeout(highlightTimerRef.current)
      }
    }
  }, [])

  const scrollToMessageElement = useCallback(
    (msgId: number): boolean => {
      const el = document.getElementById(`msg-${msgId}`)
      if (!el) return false
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
      triggerHighlight(msgId)
      return true
    },
    [triggerHighlight],
  )

  const jumpToMessage = useCallback(
    async (msgId: number) => {
      if (scrollToMessageElement(msgId)) return

      setIsJumping(true)
      try {
        let found = false
        for (let attempt = 0; attempt < MAX_JUMP_FETCH_PAGES; attempt++) {
          const currentData = queryClient.getQueryData<{
            pages: Array<{ messages: ChatMessage[]; hasMore: boolean; nextCursor: number | null }>
          }>(['messages', roomId])

          if (currentData?.pages.some((p) => p.messages.some((m) => m.id === msgId))) {
            found = true
            break
          }

          const lastPage = currentData?.pages[currentData.pages.length - 1]
          if (!lastPage || !lastPage.hasMore || lastPage.nextCursor === null) {
            break
          }

          const result = await messagesQuery.fetchNextPage()
          if (result.data?.pages.some((p) => p.messages.some((m) => m.id === msgId))) {
            found = true
            break
          }
          const latestLastPage = result.data?.pages[result.data.pages.length - 1]
          if (!latestLastPage?.hasMore) {
            break
          }
        }

        if (found) {
          setPendingScrollMsgId(msgId)
        } else {
          pushToast('info', 'Pesan tidak ditemukan di riwayat ruang ini atau sudah dihapus')
        }
      } catch {
        pushToast('error', 'Gagal memuat halaman pesan yang dicari')
      } finally {
        setIsJumping(false)
      }
    },
    [messagesQuery, pushToast, queryClient, roomId, scrollToMessageElement],
  )

  // Setelah halaman pesan lama selesai dirender, gulir ke pesan target
  useEffect(() => {
    if (pendingScrollMsgId === null) return
    const targetId = pendingScrollMsgId
    const frame = requestAnimationFrame(() => {
      if (scrollToMessageElement(targetId)) {
        setPendingScrollMsgId(null)
      }
    })
    return () => cancelAnimationFrame(frame)
  }, [pendingScrollMsgId, allMessages.length, scrollToMessageElement])

  // Tangani loncatan pesan dari pencarian global di sidebar
  useEffect(() => {
    if (!initialJumpMsgId || !messagesQuery.isSuccess) return
    if (handledInitialJumpRef.current === initialJumpMsgId) return
    handledInitialJumpRef.current = initialJumpMsgId
    void jumpToMessage(initialJumpMsgId).finally(() => {
      onJumpHandled?.()
    })
  }, [initialJumpMsgId, messagesQuery.isSuccess, jumpToMessage, onJumpHandled])

  const muteMutation = useMutation({
    mutationFn: () => roomsApi.toggleMute(roomId),
    onSuccess: (res) => {
      queryClient.setQueryData(['room', roomId], (old: typeof roomQuery.data) =>
        old ? { room: { ...old.room, isMuted: res.isMuted } } : old,
      )
      void queryClient.invalidateQueries({ queryKey: ['rooms'] })
      pushToast(
        'info',
        res.isMuted ? 'Notifikasi obrolan dibisukan' : 'Notifikasi obrolan diaktifkan',
      )
    },
  })

  const deleteMsgMutation = useMutation({
    mutationFn: (messageId: number) => messagesApi.remove(messageId),
    onSuccess: async (_, messageId) => {
      await removeDecryptedMessage(messageId)
      setSearchRevision((r) => r + 1)
    },
    onError: (err) =>
      pushToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus pesan'),
  })

  const reactMutation = useMutation({
    mutationFn: ({ messageId, emoji }: { messageId: number; emoji: ReactionEmoji }) =>
      messagesApi.react(messageId, emoji),
    onError: (err) =>
      pushToast('error', err instanceof ApiError ? err.message : 'Gagal memberi reaksi'),
  })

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
      <ChatHeader
        room={room}
        roomTitle={roomTitle}
        subtitle={subtitle}
        hasTyping={typingList.length > 0}
        showSearch={showSearch}
        onBack={onBack}
        onToggleSearch={() => setShowSearch((v) => !v)}
        onToggleMute={() => muteMutation.mutate()}
        onOpenGroupModal={() => setShowGroupModal(true)}
      />

      {showSearch && (
        <ChatSearchBar
          roomId={roomId}
          revision={searchRevision}
          isJumping={isJumping}
          onSelectMessage={(msgId) => void jumpToMessage(msgId)}
          onClose={() => setShowSearch(false)}
        />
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
              !prev ||
              new Date(prev.createdAt).toDateString() !== new Date(msg.createdAt).toDateString()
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
                  }}
                  onEdit={(m, text) => {
                    setReplyTarget(null)
                    setEditTarget({ message: m, text })
                    setDraft(roomId, text)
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

      <ChatComposer
        roomId={roomId}
        currentUserId={currentUserId}
        currentUsername={currentUsername}
        currentDisplayName={currentDisplayName}
        replyTarget={replyTarget}
        editTarget={editTarget}
        onClearReply={() => setReplyTarget(null)}
        onClearEdit={() => setEditTarget(null)}
      />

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
