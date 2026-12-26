import { ArrowLeft, Bell, BellOff, Lock, Search, Users } from 'lucide-react'
import type { RoomDetail } from '../../../lib/types'
import { Avatar } from '../../../shared/components/Avatar'

interface ChatHeaderProps {
  room: RoomDetail | undefined
  roomTitle: string
  subtitle: string
  hasTyping: boolean
  showSearch: boolean
  onBack: () => void
  onToggleSearch: () => void
  onToggleMute: () => void
  onOpenGroupModal: () => void
}

export function ChatHeader({
  room,
  roomTitle,
  subtitle,
  hasTyping,
  showSearch,
  onBack,
  onToggleSearch,
  onToggleMute,
  onOpenGroupModal,
}: ChatHeaderProps) {
  return (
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
              hasTyping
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
          onClick={onToggleSearch}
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
          onClick={onToggleMute}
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
            onClick={onOpenGroupModal}
            className="flex size-9 items-center justify-center rounded-xl text-base-content/70 transition hover:bg-base-200 hover:text-base-content"
            title="Info & Anggota Grup"
          >
            <Users className="size-4.5" />
          </button>
        )}
      </div>
    </header>
  )
}
