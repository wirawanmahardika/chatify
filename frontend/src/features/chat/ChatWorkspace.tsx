import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  BellOff,
  Lock,
  MessageSquarePlus,
  MessageSquareText,
  Search,
  Users,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuthSession } from '../../app/authQuery'
import { roomsApi } from '../../lib/api'
import { e2eeEngine, isE2EECiphertext } from '../../lib/crypto/e2ee'
import type { RoomSummary } from '../../lib/types'
import { Avatar } from '../../shared/components/Avatar'
import { formatRoomTime, getDisplayName } from '../../shared/utils/format'
import { ChatPanel } from './components/ChatPanel'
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

  useEffect(() => {
    if (!cipherToDecrypt) return
    let cancelled = false
    void e2eeEngine
      .decryptForRoom(room.id, cipherToDecrypt)
      .then((plain) => {
        if (!cancelled && plain !== null) {
          setDecrypted({ cipher: cipherToDecrypt, text: plain })
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [room.id, cipherToDecrypt])

  let preview = 'Belum ada pesan'
  if (last) {
    if (last.isDeleted) {
      preview = '🚫 Pesan telah dihapus'
    } else if (last.type === 'image') {
      preview = '📷 Gambar'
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

  return (
    <button
      type="button"
      onClick={onSelect}
      className={`flex w-full items-center gap-3 px-3.5 py-3 text-left transition ${
        active ? 'bg-primary/10' : 'hover:bg-base-200/70'
      }`}
    >
      <Avatar
        name={title}
        src={room.opponentAvatarUrl}
        size="md"
        isGroup={room.type === 'group'}
        online={room.type === 'direct' ? room.isOpponentOnline : undefined}
      />

      <div className="min-w-0 grow">
        <div className="flex items-center justify-between gap-2">
          <p className={`truncate text-sm ${active || room.unreadCount > 0 ? 'font-bold' : 'font-semibold'}`}>
            {title}
          </p>
          {room.lastMessage && (
            <span className="shrink-0 text-[11px] text-base-content/55">
              {formatRoomTime(room.lastMessage.createdAt)}
            </span>
          )}
        </div>

        <div className="mt-0.5 flex items-center justify-between gap-2">
          <p className="truncate text-xs text-base-content/65">
            {room.type === 'group' && room.lastMessage && !room.lastMessage.isDeleted
              ? `${room.lastMessage.senderName}: ${preview}`
              : preview}
          </p>
          <div className="flex shrink-0 items-center gap-1">
            {room.isMuted && <BellOff className="size-3.5 text-base-content/45" />}
            {room.unreadCount > 0 && (
              <span className="badge badge-primary badge-xs min-w-5 font-bold">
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
  const [showNewDirect, setShowNewDirect] = useState(false)
  const [showNewGroup, setShowNewGroup] = useState(false)

  const activeRoomId = searchParams.get('room')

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

  const rooms = (roomsQuery.data?.rooms ?? []).filter((room) => {
    const q = filter.trim().toLowerCase()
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

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {/* Kolom Kiri: Daftar Obrolan */}
        <aside
          className={`flex w-full shrink-0 flex-col border-r border-base-300 bg-base-100 md:w-85 lg:w-95 ${
            activeRoomId ? 'hidden md:flex' : 'flex'
          }`}
        >
          <div className="flex h-16 shrink-0 items-center justify-between border-b border-base-200 px-4">
            <h1 className="text-lg font-bold tracking-tight">Obrolan</h1>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowNewDirect(true)}
                className="btn btn-ghost btn-sm btn-circle"
                title="Obrolan baru"
              >
                <MessageSquarePlus className="size-4.5" />
              </button>
              <button
                type="button"
                onClick={() => setShowNewGroup(true)}
                className="btn btn-ghost btn-sm btn-circle"
                title="Buat grup baru"
              >
                <Users className="size-4.5" />
              </button>
            </div>
          </div>

          <div className="p-2.5">
            <label className="input input-bordered input-sm flex w-full items-center gap-2 rounded-xl bg-base-200/60">
              <Search className="size-4 text-base-content/50" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Cari obrolan atau grup..."
                className="grow bg-transparent outline-none"
              />
            </label>
          </div>

          <div className="flex-1 divide-y divide-base-200/70 overflow-y-auto">
            {roomsQuery.isLoading && (
              <div className="flex justify-center py-8">
                <span className="loading loading-spinner loading-md text-primary" />
              </div>
            )}

            {!roomsQuery.isLoading && rooms.length === 0 && (
              <div className="px-6 py-12 text-center">
                <p className="text-sm font-medium text-base-content/75">Belum ada obrolan</p>
                <p className="mt-1 text-xs text-base-content/55">
                  Klik tombol obrolan baru atau tambahkan teman terlebih dahulu di menu Kontak.
                </p>
                <button
                  type="button"
                  onClick={() => setShowNewDirect(true)}
                  className="btn btn-primary btn-sm mt-4"
                >
                  Mulai Obrolan
                </button>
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
              onBack={() => selectRoom(null)}
              onRoomRemoved={() => selectRoom(null)}
            />
          ) : (
            <div className="chat-canvas-pattern flex h-full flex-col items-center justify-center p-8 text-center">
              <div className="flex size-16 items-center justify-center rounded-3xl bg-primary/15 text-primary shadow-sm">
                <MessageSquareText className="size-8" />
              </div>
              <h2 className="mt-4 text-xl font-bold">Chatify Web</h2>
              <p className="mt-2 max-w-md text-sm text-base-content/65">
                Pilih percakapan di sebelah kiri atau mulai obrolan baru bersama teman tanpa perlu
                membagikan nomor handphone.
              </p>
              <div className="mt-6 flex items-center gap-1.5 rounded-full border border-base-300 bg-base-100/90 px-3.5 py-1.5 text-xs text-base-content/70">
                <Lock className="size-3.5 text-success" />
                Dilindungi enkripsi End-to-End (E2EE)
              </div>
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
