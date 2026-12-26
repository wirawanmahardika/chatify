import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BellOff,
  Lock,
  MessageSquarePlus,
  Search,
  ShieldCheck,
  Users,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router'
import { useAuthSession } from '../../app/authQuery'
import { roomsApi } from '../../lib/api'
import { e2eeEngine, isE2EECiphertext } from '../../lib/crypto/e2ee'
import { type DecryptedMessageRecord, searchAllDecryptedMessages } from '../../lib/db'
import type { RoomSummary } from '../../lib/types'
import { Avatar } from '../../shared/components/Avatar'
import { formatMessageTime, formatRoomTime, getDisplayName } from '../../shared/utils/format'
import { ChatPanel } from './components/ChatPanel'
import { HighlightMatch } from './components/ChatSearchBar'
import { E2EEBackupPrompt } from './components/E2EEBackupPrompt'
import { E2EERecoveryBanner } from './components/E2EERecoveryBanner'
import { NewDirectModal, NewGroupModal } from './components/GroupModals'

function RoomListItem({
  room,
  active,
  onSelect,
}: {
  room: RoomSummary
  active: boolean
  onSelect: () => void
}) {
  const title =
    room.type === 'group'
      ? room.name || 'Grup'
      : getDisplayName(room.opponentDisplayName, room.opponentName)

  const last = room.lastMessage
  const cipherToDecrypt =
    last && !last.isDeleted && last.type !== 'image' && isE2EECiphertext(last.content)
      ? last.content
      : null

  const [decrypted, setDecrypted] = useState<{ cipher: string; text: string } | null>(null)
  const decryptedCipherRef = useRef<string | null>(null)
  const keyGen = useSyncExternalStore(
    e2eeEngine.subscribeKeyGeneration,
    e2eeEngine.getKeyGeneration,
  )

  useEffect(() => {
    if (!cipherToDecrypt) return
    if (decryptedCipherRef.current === cipherToDecrypt) return
    let cancelled = false
    void e2eeEngine
      .decryptForRoom(room.id, cipherToDecrypt)
      .then((plain) => {
        if (!cancelled && plain !== null) {
          decryptedCipherRef.current = cipherToDecrypt
          setDecrypted({ cipher: cipherToDecrypt, text: plain })
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [room.id, cipherToDecrypt, keyGen])

  let preview = 'Belum ada pesan'
  if (last) {
    if (last.isDeleted) {
      preview = 'Pesan telah dihapus'
    } else if (last.type === 'image') {
      preview = '📷 Gambar terenkripsi'
    } else if (cipherToDecrypt) {
      const resolved = decrypted?.cipher === cipherToDecrypt ? decrypted.text : null
      preview = resolved
        ? last.type === 'file'
          ? `📎 ${resolved}`
          : resolved
        : '🔒 Pesan terenkripsi'
    } else {
      preview = last.type === 'file' ? `📎 ${last.content}` : last.content
    }
  }

  const hasUnread = room.unreadCount > 0

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`group relative flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-all ${
        active
          ? 'bg-primary/12 shadow-2xs ring-1 ring-primary/20'
          : 'hover:bg-base-200/80'
      }`}
    >
      {active && (
        <span className="absolute left-0 h-7 w-1 rounded-r-full bg-primary" aria-hidden="true" />
      )}

      <Avatar
        name={title}
        src={room.opponentAvatarUrl}
        size="md"
        isGroup={room.type === 'group'}
        online={room.type === 'direct' ? room.isOpponentOnline : undefined}
      />

      <div className="min-w-0 grow">
        <div className="flex items-center justify-between gap-2">
          <p
            className={`truncate text-sm ${
              active
                ? 'font-bold text-primary'
                : hasUnread
                  ? 'font-bold text-base-content'
                  : 'font-semibold text-base-content/90'
            }`}
          >
            {title}
          </p>
          {room.lastMessage && (
            <span
              className={`shrink-0 text-[11px] ${
                hasUnread ? 'font-semibold text-primary' : 'text-base-content/50'
              }`}
            >
              {formatRoomTime(room.lastMessage.createdAt)}
            </span>
          )}
        </div>

        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p
            className={`truncate text-xs ${
              last?.isDeleted
                ? 'italic text-base-content/45'
                : hasUnread
                  ? 'font-medium text-base-content/85'
                  : 'text-base-content/60'
            }`}
          >
            {room.type === 'group' && room.lastMessage && !room.lastMessage.isDeleted
              ? `${room.lastMessage.senderName}: ${preview}`
              : preview}
          </p>
          <div className="flex shrink-0 items-center gap-1.5">
            {room.isMuted && <BellOff className="size-3.5 text-base-content/40" />}
            {hasUnread && (
              <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-linear-to-r from-primary to-secondary px-1.5 text-[10px] font-bold text-primary-content shadow-xs">
                {room.unreadCount > 99 ? '99+' : room.unreadCount}
              </span>
            )}
          </div>
        </div>
      </div>
    </button>
  )
}

export function ChatWorkspace() {
  const queryClient = useQueryClient()
  const { data: session } = useAuthSession()
  const [searchParams, setSearchParams] = useSearchParams()
  const [filter, setFilter] = useState('')
  const [globalSearchState, setGlobalSearchState] = useState<{
    query: string
    rows: DecryptedMessageRecord[]
  }>({ query: '', rows: [] })
  const [pendingJump, setPendingJump] = useState<{ roomId: string; msgId: number } | null>(null)
  const [showNewDirect, setShowNewDirect] = useState(false)
  const [showNewGroup, setShowNewGroup] = useState(false)

  const activeRoomId = searchParams.get('room')
  const trimmedFilter = filter.trim()

  useEffect(() => {
    if (trimmedFilter.length < 2) return
    let cancelled = false
    const timer = setTimeout(() => {
      void searchAllDecryptedMessages(trimmedFilter, 20).then((rows) => {
        if (!cancelled) {
          setGlobalSearchState({ query: trimmedFilter, rows })
        }
      })
    }, 180)
    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [trimmedFilter])

  const globalMessageResults =
    trimmedFilter.length >= 2 && globalSearchState.query === trimmedFilter
      ? globalSearchState.rows
      : []

  const roomsQuery = useQuery({
    queryKey: ['rooms'],
    queryFn: () => roomsApi.list(),
  })

  const selectRoom = (roomId: string | null) => {
    if (roomId) {
      setSearchParams({ room: roomId }, { replace: true })
    } else {
      setSearchParams({}, { replace: true })
    }
  }

  const allRooms = roomsQuery.data?.rooms ?? []
  const roomTitleById = new Map<string, string>()
  for (const r of allRooms) {
    roomTitleById.set(
      r.id,
      r.type === 'group' ? r.name || 'Grup' : getDisplayName(r.opponentDisplayName, r.opponentName),
    )
  }
  const visibleGlobalMessages = globalMessageResults.filter((m) => roomTitleById.has(m.roomId))

  const rooms = allRooms.filter((room) => {
    const q = trimmedFilter.toLowerCase()
    if (!q) return true
    const title =
      room.type === 'group'
        ? (room.name ?? '').toLowerCase()
        : `${room.opponentDisplayName ?? ''} ${room.opponentName ?? ''}`.toLowerCase()
    return title.includes(q)
  })

  const user = session?.user
  if (!user) return null

  return (
    <div className="flex h-full flex-col">
      <E2EERecoveryBanner
        onRestored={() => {
          void queryClient.invalidateQueries({ queryKey: ['rooms'] })
          if (activeRoomId) {
            void queryClient.invalidateQueries({ queryKey: ['messages', activeRoomId] })
          }
        }}
      />
      <E2EEBackupPrompt key={user.id} userId={user.id} hasE2eeBackup={user.hasE2eeBackup} />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Kolom Kiri: Daftar Obrolan */}
        <aside
          className={`flex w-full shrink-0 flex-col border-r border-base-300/80 bg-base-100 md:w-85 lg:w-95 ${
            activeRoomId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="flex h-16 shrink-0 items-center justify-between px-4">
            <div className="flex items-center gap-2">
              <h1 className="text-lg font-extrabold tracking-tight">Obrolan</h1>
              {allRooms.length > 0 && (
                <span className="rounded-full bg-base-200 px-2 py-0.5 text-[11px] font-semibold text-base-content/65">
                  {allRooms.length}
                </span>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowNewDirect(true)}
                className="flex size-9 items-center justify-center rounded-xl text-base-content/75 transition hover:bg-primary/10 hover:text-primary"
                title="Obrolan baru"
              >
                <MessageSquarePlus className="size-4.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowNewGroup(true)}
                className="flex size-9 items-center justify-center rounded-xl text-base-content/75 transition hover:bg-primary/10 hover:text-primary"
                title="Buat grup baru"
              >
                <Users className="size-4.5" />
              </button>
            </div>
          </div>

          <div className="px-3 pb-3">
            <label className="flex h-10 w-full items-center gap-2 rounded-2xl border border-base-300/80 bg-base-200/70 px-3 text-sm transition focus-within:border-primary/50 focus-within:bg-base-100 focus-within:ring-2 focus-within:ring-primary/15">
              <Search className="size-4 shrink-0 text-base-content/45" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Cari obrolan, grup, atau pesan..."
                className="grow bg-transparent text-sm outline-none placeholder:text-base-content/45"
              />
              {filter && (
                <button
                  type="button"
                  onClick={() => setFilter('')}
                  className="text-base-content/45 hover:text-base-content"
                  aria-label="Hapus pencarian"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </label>
          </div>

          <div className="flex-1 space-y-1 overflow-y-auto px-2 pb-3">
            {roomsQuery.isLoading && (
              <div className="space-y-2 p-2">
                {[1, 2, 3, 4].map((i) => (
                  <div key={i} className="flex items-center gap-3 rounded-2xl p-2.5">
                    <div className="skeleton size-11 shrink-0 rounded-full" />
                    <div className="grow space-y-2">
                      <div className="skeleton h-3.5 w-2/3 rounded-md" />
                      <div className="skeleton h-3 w-4/5 rounded-md" />
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!roomsQuery.isLoading && rooms.length === 0 && visibleGlobalMessages.length === 0 && (
              <div className="mx-2 mt-6 rounded-2xl border border-dashed border-base-300 bg-base-200/40 px-5 py-10 text-center">
                <div className="mx-auto mb-3 flex size-11 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                  <MessageSquarePlus className="size-5" />
                </div>
                <p className="text-sm font-semibold text-base-content/85">
                  {filter ? 'Obrolan atau pesan tidak ditemukan' : 'Belum ada obrolan'}
                </p>
                <p className="mt-1 text-xs leading-relaxed text-base-content/55">
                  {filter
                    ? 'Coba kata kunci lain atau sinkronkan riwayat lama di dalam ruang obrolan.'
                    : 'Mulai obrolan baru atau tambahkan teman terlebih dahulu di menu Kontak.'}
                </p>
                {!filter && (
                  <button
                    type="button"
                    onClick={() => setShowNewDirect(true)}
                    className="btn btn-primary btn-sm mt-4 rounded-xl border-0 bg-linear-to-r from-primary to-secondary shadow-sm"
                  >
                    Mulai Obrolan
                  </button>
                )}
              </div>
            )}

            {rooms.map((room) => (
              <RoomListItem
                key={room.id}
                room={room}
                active={room.id === activeRoomId}
                onSelect={() => selectRoom(room.id)}
              />
            ))}

            {trimmedFilter.length >= 2 && visibleGlobalMessages.length > 0 && (
              <div className="mt-3 border-t border-base-300/70 pt-3">
                <div className="mb-1.5 flex items-center justify-between px-2.5 text-[11px] font-bold tracking-wide text-base-content/55 uppercase">
                  <span>Pesan Terenkripsi (Perangkat Ini)</span>
                  <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[10px] text-primary">
                    {visibleGlobalMessages.length}
                  </span>
                </div>
                <div className="space-y-1">
                  {visibleGlobalMessages.map((msg) => (
                    <button
                      key={`${msg.roomId}:${msg.id}`}
                      type="button"
                      onClick={() => {
                        setPendingJump({ roomId: msg.roomId, msgId: msg.id })
                        selectRoom(msg.roomId)
                      }}
                      className="flex w-full flex-col gap-0.5 rounded-xl px-3 py-2 text-left text-xs transition hover:bg-primary/8"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate font-semibold text-base-content">
                          {roomTitleById.get(msg.roomId) ?? 'Obrolan'}
                        </span>
                        <span className="shrink-0 text-[10px] text-base-content/50">
                          {formatMessageTime(msg.createdAt)}
                        </span>
                      </div>
                      <p className="truncate text-base-content/75">
                        <span className="font-medium text-primary">@{msg.username}: </span>
                        <HighlightMatch text={msg.plaintext} query={trimmedFilter} />
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Kolom Kanan: Panel Chat Aktif atau Empty State */}
        <section className={`min-w-0 flex-1 ${activeRoomId ? 'block' : 'hidden md:block'}`}>
          {activeRoomId ? (
            <ChatPanel
              key={activeRoomId}
              roomId={activeRoomId}
              currentUserId={user.id}
              currentUsername={user.username}
              currentDisplayName={user.displayName}
              initialJumpMsgId={
                pendingJump && pendingJump.roomId === activeRoomId ? pendingJump.msgId : null
              }
              onJumpHandled={() => setPendingJump(null)}
              onBack={() => selectRoom(null)}
              onRoomRemoved={() => selectRoom(null)}
            />
          ) : (
            <div className="chat-canvas-pattern flex h-full flex-col items-center justify-center p-8 text-center">
              <div className="animate-fade-up max-w-md rounded-3xl border border-base-300/75 bg-base-100/85 p-8 shadow-xl backdrop-blur-md">
                <div className="relative mx-auto mb-5 flex size-16 items-center justify-center">
                  <span
                    className="absolute inset-0 rounded-3xl bg-primary/20 blur-xl"
                    aria-hidden="true"
                  />
                  <img
                    src="/favicon.svg"
                    alt="Chatify"
                    className="relative size-16 rounded-2xl shadow-lg"
                  />
                </div>
                <h2 className="text-2xl font-extrabold tracking-tight">Chatify Web</h2>
                <p className="mt-2 text-sm leading-relaxed text-base-content/65">
                  Pilih percakapan di sisi kiri atau mulai obrolan baru bersama teman & tim tanpa
                  perlu membagikan nomor handphone.
                </p>

                <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => setShowNewDirect(true)}
                    className="btn btn-primary btn-sm gap-2 rounded-xl border-0 bg-linear-to-r from-primary to-secondary px-4 shadow-md shadow-primary/20"
                  >
                    <MessageSquarePlus className="size-4" />
                    Obrolan Baru
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowNewGroup(true)}
                    className="btn btn-outline btn-sm gap-2 rounded-xl border-base-300 px-4 hover:border-primary/40 hover:bg-primary/5 hover:text-primary"
                  >
                    <Users className="size-4" />
                    Buat Grup
                  </button>
                </div>

                <div className="mt-6 inline-flex items-center gap-1.5 rounded-full border border-success/25 bg-success/10 px-3.5 py-1.5 text-xs font-medium text-success">
                  <ShieldCheck className="size-3.5" />
                  Dilindungi Enkripsi End-to-End (E2EE)
                </div>
              </div>
              <p className="mt-5 inline-flex items-center gap-1.5 text-xs text-base-content/50">
                <Lock className="size-3" />
                Pesan pribadi Anda hanya bisa dibaca oleh Anda dan penerima
              </p>
            </div>
          )}
        </section>
      </div>

      <NewDirectModal
        open={showNewDirect}
        onClose={() => setShowNewDirect(false)}
        onSelectRoom={(id) => selectRoom(id)}
      />
      <NewGroupModal
        open={showNewGroup}
        onClose={() => setShowNewGroup(false)}
        onCreated={(id) => selectRoom(id)}
      />
    </div>
  )
}
