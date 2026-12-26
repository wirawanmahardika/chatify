import { CheckCircle2, History, Loader2, Search, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { roomsApi } from '../../../lib/api'
import { e2eeEngine, isE2EECiphertext } from '../../../lib/crypto/e2ee'
import {
  cacheDecryptedMessagesBulk,
  countDecryptedRoomMessages,
  type DecryptedMessageRecord,
  getOldestCachedRoomMessageId,
  searchDecryptedRoomMessages,
} from '../../../lib/db'
import { useUiStore } from '../../../shared/stores/uiStore'
import { formatMessageTime } from '../../../shared/utils/format'

const SEARCH_DEBOUNCE_MS = 180
const SYNC_PAGES_PER_CLICK = 5
const SYNC_PAGE_LIMIT = 50

export function HighlightMatch({ text, query }: { text: string; query: string }) {
  const q = query.trim()
  if (q.length < 2) return <>{text}</>

  const lowerText = text.toLowerCase()
  const lowerQ = q.toLowerCase()
  const idx = lowerText.indexOf(lowerQ)
  if (idx === -1) return <>{text}</>

  // Tampilkan konteks sekitar kecocokan jika teks sangat panjang
  const startWindow = idx > 40 ? idx - 32 : 0
  const prefix = startWindow > 0 ? '…' : ''
  const visible = text.slice(startWindow)
  const localIdx = idx - startWindow

  return (
    <>
      {prefix}
      {visible.slice(0, localIdx)}
      <mark className="rounded bg-primary/20 px-0.5 font-semibold text-base-content">
        {visible.slice(localIdx, localIdx + q.length)}
      </mark>
      {visible.slice(localIdx + q.length)}
    </>
  )
}

interface ChatSearchBarProps {
  roomId: string
  revision: number
  isJumping?: boolean
  onSelectMessage: (messageId: number) => void
  onClose: () => void
}

export function ChatSearchBar({
  roomId,
  revision,
  isJumping = false,
  onSelectMessage,
  onClose,
}: ChatSearchBarProps) {
  const pushToast = useUiStore((s) => s.pushToast)
  const [searchTerm, setSearchTerm] = useState('')
  const [searchState, setSearchState] = useState<{
    query: string
    rows: DecryptedMessageRecord[]
  }>({ query: '', rows: [] })
  const [indexedCount, setIndexedCount] = useState<number | null>(null)
  const [syncRevision, setSyncRevision] = useState(0)
  const [syncing, setSyncing] = useState(false)
  const [allSynced, setAllSynced] = useState(false)

  const syncCursorRef = useRef<number | undefined>(undefined)
  const cursorInitializedRef = useRef(false)

  const trimmed = searchTerm.trim()
  const effectiveResults =
    trimmed.length >= 2 && searchState.query === trimmed ? searchState.rows : []

  // Hitung jumlah pesan yang terindeks lokal di perangkat ini
  useEffect(() => {
    let cancelled = false
    void countDecryptedRoomMessages(roomId).then((count) => {
      if (!cancelled) setIndexedCount(count)
    })
    return () => {
      cancelled = true
    }
  }, [roomId, revision, syncRevision])

  // Pencarian lokal dengan debounce 180ms
  useEffect(() => {
    if (trimmed.length < 2) return
    let cancelled = false
    const timer = setTimeout(() => {
      void searchDecryptedRoomMessages(roomId, trimmed).then((rows) => {
        if (!cancelled) {
          setSearchState({ query: trimmed, rows })
        }
      })
    }, SEARCH_DEBOUNCE_MS)

    return () => {
      cancelled = true
      clearTimeout(timer)
    }
  }, [roomId, trimmed, revision, syncRevision])

  const handleSyncOlderHistory = async () => {
    if (syncing || allSynced) return
    setSyncing(true)
    try {
      if (!cursorInitializedRef.current) {
        const oldestCached = await getOldestCachedRoomMessageId(roomId)
        syncCursorRef.current = oldestCached ?? undefined
        cursorInitializedRef.current = true
      }

      let cursor = syncCursorRef.current
      let hasMore = true
      let totalIndexed = 0

      for (let pageIdx = 0; pageIdx < SYNC_PAGES_PER_CLICK && hasMore; pageIdx++) {
        const page = await roomsApi.getMessages(roomId, {
          beforeId: cursor,
          limit: SYNC_PAGE_LIMIT,
        })

        const records: Array<Omit<DecryptedMessageRecord, 'updatedAt'>> = []
        for (const msg of page.messages) {
          if (msg.deletedAt || msg.id <= 0 || msg.type === 'image') continue
          let plaintext: string | null = msg.content
          if (isE2EECiphertext(msg.content)) {
            try {
              plaintext = await e2eeEngine.decryptForRoom(roomId, msg.content)
            } catch {
              plaintext = null
            }
          }
          if (plaintext && plaintext.trim()) {
            records.push({
              id: msg.id,
              roomId,
              userId: msg.userId,
              username: msg.username,
              plaintext,
              createdAt: msg.createdAt,
            })
          }
        }

        if (records.length > 0) {
          await cacheDecryptedMessagesBulk(records)
          totalIndexed += records.length
        }

        hasMore = page.hasMore && page.nextCursor !== null
        cursor = page.nextCursor ?? undefined
      }

      syncCursorRef.current = cursor
      if (!hasMore) {
        setAllSynced(true)
      }
      setSyncRevision((r) => r + 1)

      if (totalIndexed > 0) {
        pushToast('success', `${totalIndexed} pesan lama berhasil diindeks untuk pencarian lokal`)
      } else if (!hasMore) {
        pushToast('info', 'Seluruh riwayat pesan di ruang ini sudah tersinkron di perangkat')
      }
    } catch (err) {
      pushToast(
        'error',
        err instanceof Error ? err.message : 'Gagal menyinkronkan riwayat pesan lama',
      )
    } finally {
      setSyncing(false)
    }
  }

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
              onKeyDown={(e) => {
                if (e.key === 'Escape') onClose()
              }}
              placeholder="Cari pesan terenkripsi di ruang ini..."
              className="grow bg-transparent text-sm outline-none"
              autoFocus
            />
            {trimmed.length >= 2 && (
              <span className="shrink-0 rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-semibold text-primary">
                {effectiveResults.length} hasil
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

        {/* Indikator jujur cache lokal + tombol sinkronisasi riwayat lama */}
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-[11px] text-base-content/60">
          <span>
            {indexedCount === null
              ? 'Memeriksa indeks lokal...'
              : `Mencari di ${indexedCount} pesan tersimpan di perangkat ini`}
          </span>

          {allSynced ? (
            <span className="inline-flex items-center gap-1 font-medium text-success">
              <CheckCircle2 className="size-3.5" />
              Semua riwayat tersinkron
            </span>
          ) : (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void handleSyncOlderHistory()}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 font-semibold text-primary transition hover:bg-primary/10 disabled:opacity-60"
            >
              {syncing ? (
                <>
                  <Loader2 className="size-3.5 animate-spin" />
                  Menyinkronkan riwayat...
                </>
              ) : (
                <>
                  <History className="size-3.5" />
                  Sinkronkan riwayat lebih lama
                </>
              )}
            </button>
          )}
        </div>

        {trimmed.length >= 2 && (
          <div className="mt-2 max-h-52 divide-y divide-base-200 overflow-y-auto rounded-xl border border-base-300/80 bg-base-100">
            {effectiveResults.length === 0 ? (
              <div className="p-3.5 text-center text-xs text-base-content/55">
                <p>Tidak ada pesan cocok dalam {indexedCount ?? 0} pesan lokal ruang ini.</p>
                {!allSynced && (
                  <p className="mt-1 text-[11px]">
                    Coba klik <span className="font-semibold text-primary">Sinkronkan riwayat lebih lama</span> untuk mencari pesan yang lebih tua.
                  </p>
                )}
              </div>
            ) : (
              effectiveResults.map((res) => (
                <button
                  key={res.id}
                  type="button"
                  disabled={isJumping}
                  onClick={() => onSelectMessage(res.id)}
                  className="flex w-full flex-col gap-0.5 px-3.5 py-2.5 text-left text-xs transition hover:bg-primary/8 disabled:opacity-60"
                >
                  <div className="flex justify-between text-base-content/55">
                    <span className="font-semibold text-primary">@{res.username}</span>
                    <span>{formatMessageTime(res.createdAt)}</span>
                  </div>
                  <p className="truncate text-base-content/85">
                    <HighlightMatch text={res.plaintext} query={trimmed} />
                  </p>
                </button>
              ))
            )}
          </div>
        )}
      </div>
    </div>
  )
}
