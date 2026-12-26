import { Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { type DecryptedMessageRecord, searchDecryptedRoomMessages } from '../../../lib/db'
import { formatMessageTime } from '../../../shared/utils/format'

interface ChatSearchBarProps {
  roomId: string
  revision: number
  onSelectMessage: (messageId: number) => void
  onClose: () => void
}

export function ChatSearchBar({
  roomId,
  revision,
  onSelectMessage,
  onClose,
}: ChatSearchBarProps) {
  const [searchTerm, setSearchTerm] = useState('')
  const [searchResults, setSearchResults] = useState<DecryptedMessageRecord[]>([])

  useEffect(() => {
    if (searchTerm.trim().length < 2) return
    let cancelled = false
    void searchDecryptedRoomMessages(roomId, searchTerm).then((rows) => {
      if (!cancelled) setSearchResults(rows)
    })
    return () => {
      cancelled = true
    }
  }, [roomId, searchTerm, revision])

  return (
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
            onClick={onClose}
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
                  onClick={() => onSelectMessage(res.id)}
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
  )
}
