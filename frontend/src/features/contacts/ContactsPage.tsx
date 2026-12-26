import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  Check,
  Copy,
  Link2,
  MessageCircle,
  Search,
  ShieldOff,
  Sparkles,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuthSession } from '../../app/authQuery'
import { ApiError, contactsApi, roomsApi } from '../../lib/api'
import { Avatar } from '../../shared/components/Avatar'
import { useUiStore } from '../../shared/stores/uiStore'
import { getDisplayName } from '../../shared/utils/format'

type ContactsTab = 'contacts' | 'incoming' | 'outgoing' | 'blocked'

export function ContactsPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: session } = useAuthSession()
  const pushToast = useUiStore((s) => s.pushToast)

  const [tab, setTab] = useState<ContactsTab>('contacts')
  const [searchInput, setSearchInput] = useState('')
  const [submittedQuery, setSubmittedQuery] = useState('')

  const contactsQuery = useQuery({
    queryKey: ['contacts'],
    queryFn: () => contactsApi.list(),
  })

  const searchQuery = useQuery({
    queryKey: ['contacts', 'search', submittedQuery],
    queryFn: () => contactsApi.search(submittedQuery),
    enabled: submittedQuery.trim().length > 0,
  })

  const sendReqMutation = useMutation({
    mutationFn: (id: string) => contactsApi.sendRequest(id),
    onSuccess: (res) => {
      pushToast('success', res.message)
      void queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal mengirim permintaan'),
  })

  const respondMutation = useMutation({
    mutationFn: ({ id, status }: { id: string; status: 'accepted' | 'rejected' }) =>
      contactsApi.respondRequest(id, status),
    onSuccess: (_, vars) => {
      pushToast(
        'success',
        vars.status === 'accepted' ? 'Permintaan pertemanan diterima' : 'Permintaan ditolak',
      )
      void queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal memproses permintaan'),
  })

  const cancelMutation = useMutation({
    mutationFn: (id: string) => contactsApi.cancelRequest(id),
    onSuccess: () => {
      pushToast('info', 'Permintaan pertemanan dibatalkan')
      void queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal membatalkan'),
  })

  const blockMutation = useMutation({
    mutationFn: (id: string) => contactsApi.block(id),
    onSuccess: () => {
      pushToast('warning', 'Pengguna berhasil diblokir')
      void queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal memblokir'),
  })

  const unblockMutation = useMutation({
    mutationFn: (id: string) => contactsApi.unblock(id),
    onSuccess: () => {
      pushToast('success', 'Blokir pengguna dibuka')
      void queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal membuka blokir'),
  })

  const openChatMutation = useMutation({
    mutationFn: (targetUserId: string) => roomsApi.openDirect(targetUserId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['rooms'] })
      navigate(`/?room=${encodeURIComponent(res.roomId)}`)
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal membuka obrolan'),
  })

  const inviteUrl = session?.user
    ? `${window.location.origin}/invite/${session.user.friendCode}`
    : ''

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text)
      pushToast('success', `${label} disalin`)
    } catch {
      pushToast('error', 'Gagal menyalin ke clipboard')
    }
  }

  const data = contactsQuery.data

  const tabItems: Array<{ id: ContactsTab; label: string; count: number; highlight?: boolean }> = [
    { id: 'contacts', label: 'Kontak', count: data?.contacts.length ?? 0 },
    {
      id: 'incoming',
      label: 'Permintaan Masuk',
      count: data?.incomingRequests.length ?? 0,
      highlight: (data?.incomingRequests.length ?? 0) > 0,
    },
    { id: 'outgoing', label: 'Terkirim', count: data?.outgoingRequests.length ?? 0 },
    { id: 'blocked', label: 'Diblokir', count: data?.blockedUsers.length ?? 0 },
  ]

  return (
    <div className="h-full overflow-y-auto bg-base-200 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto flex max-w-4xl flex-col gap-5 pb-8">
        {/* Banner Header + Kartu Bagikan Kode Pertemanan */}
        <div className="relative overflow-hidden rounded-3xl border border-primary/20 bg-linear-to-br from-slate-900 via-teal-900 to-emerald-800 p-6 text-white shadow-lg shadow-primary/15">
          <div
            className="pointer-events-none absolute -top-16 -right-12 size-56 rounded-full bg-emerald-400/20 blur-3xl"
            aria-hidden="true"
          />
          <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-3 py-1 text-[11px] font-semibold backdrop-blur-xs">
                <Sparkles className="size-3 text-amber-300" />
                Terhubung Tanpa Nomor HP
              </span>
              <h1 className="mt-2.5 text-2xl font-extrabold tracking-tight sm:text-3xl">
                Kontak & Pertemanan
              </h1>
              <p className="mt-1 text-sm text-white/80">
                Tambahkan teman dengan email, username, atau bagikan Kode Pertemanan Anda.
              </p>
            </div>

            {session?.user && (
              <div className="flex flex-col gap-2 rounded-2xl border border-white/20 bg-white/12 p-3.5 backdrop-blur-md sm:min-w-60">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-white/75">
                  Kode Pertemanan Anda
                </span>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-lg font-bold tracking-wider">
                    {session.user.friendCode}
                  </span>
                  <button
                    type="button"
                    onClick={() => copyText(session.user.friendCode, 'Kode Pertemanan')}
                    className="flex size-8 items-center justify-center rounded-xl bg-white/15 text-white transition hover:bg-white/25"
                    title="Salin kode"
                  >
                    <Copy className="size-4" />
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(inviteUrl, 'Tautan undangan')}
                  className="btn btn-sm mt-0.5 w-full gap-1.5 rounded-xl border-0 bg-white text-teal-900 shadow-sm hover:bg-white/90"
                >
                  <Link2 className="size-3.5" />
                  Salin Tautan Undang
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Pencarian Pengguna */}
        <div className="rounded-3xl border border-base-300/80 bg-base-100 p-4 shadow-xs sm:p-5">
          <form
            onSubmit={(e) => {
              e.preventDefault()
              setSubmittedQuery(searchInput.trim())
            }}
            className="flex flex-col gap-2.5 sm:flex-row"
          >
            <label className="flex h-11 grow items-center gap-2.5 rounded-2xl border border-base-300 bg-base-200/60 px-3.5 transition focus-within:border-primary focus-within:bg-base-100 focus-within:ring-2 focus-within:ring-primary/15">
              <Search className="size-4 shrink-0 text-base-content/45" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder="Cari username (min. 3 huruf), email lengkap, atau kode (mis. K7M9-P4X2)..."
                className="grow bg-transparent text-sm outline-none placeholder:text-base-content/45"
              />
              {searchInput && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('')
                    setSubmittedQuery('')
                  }}
                  className="text-base-content/45 hover:text-base-content"
                  aria-label="Bersihkan pencarian"
                >
                  <X className="size-4" />
                </button>
              )}
            </label>
            <button
              type="submit"
              className="btn btn-primary h-11 rounded-2xl border-0 bg-linear-to-r from-primary to-secondary px-6 font-semibold shadow-sm"
            >
              Cari Teman
            </button>
          </form>

          {submittedQuery && (
            <div className="mt-4 flex flex-col gap-2 border-t border-base-200 pt-4">
              {searchQuery.isLoading && (
                <div className="flex items-center gap-2 text-sm text-base-content/60">
                  <span className="loading loading-spinner loading-xs text-primary" />
                  Mencari pengguna...
                </div>
              )}
              {searchQuery.data?.hint && (
                <p className="text-xs text-base-content/65">{searchQuery.data.hint}</p>
              )}
              {!searchQuery.isLoading &&
                !searchQuery.data?.hint &&
                searchQuery.data?.results.length === 0 && (
                  <p className="rounded-2xl bg-base-200/50 py-5 text-center text-sm text-base-content/60">
                    Tidak ditemukan pengguna untuk "{submittedQuery}".
                  </p>
                )}
              {searchQuery.data?.results.map((u) => {
                const name = getDisplayName(u.displayName, u.username)
                return (
                  <div
                    key={u.id}
                    className="flex items-center justify-between gap-3 rounded-2xl border border-base-300/75 bg-base-200/40 p-3 transition hover:bg-base-200/70"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={name} src={u.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-bold">{name}</p>
                        <p className="truncate text-xs text-base-content/60">
                          @{u.username} · <span className="font-mono">{u.friendCode}</span>
                        </p>
                      </div>
                    </div>
                    <div className="shrink-0">
                      {u.relationStatus === 'none' && (
                        <button
                          type="button"
                          disabled={sendReqMutation.isPending}
                          onClick={() => sendReqMutation.mutate(u.id)}
                          className="btn btn-primary btn-sm gap-1.5 rounded-xl border-0 bg-linear-to-r from-primary to-secondary"
                        >
                          <UserPlus className="size-3.5" />
                          Tambah
                        </button>
                      )}
                      {u.relationStatus === 'accepted' && (
                        <button
                          type="button"
                          onClick={() => openChatMutation.mutate(u.id)}
                          className="btn btn-outline btn-sm gap-1.5 rounded-xl"
                        >
                          <MessageCircle className="size-3.5" />
                          Kirim Pesan
                        </button>
                      )}
                      {u.relationStatus === 'pending_outgoing' && (
                        <span className="badge badge-soft badge-info font-semibold">Menunggu</span>
                      )}
                      {u.relationStatus === 'pending_incoming' && (
                        <button
                          type="button"
                          onClick={() => respondMutation.mutate({ id: u.id, status: 'accepted' })}
                          className="btn btn-success btn-sm gap-1.5 rounded-xl"
                        >
                          <Check className="size-3.5" />
                          Terima
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Segmented Tab Bar */}
        <div
          role="tablist"
          className="flex flex-wrap gap-1.5 rounded-2xl border border-base-300/80 bg-base-100 p-1.5 shadow-2xs"
        >
          {tabItems.map((item) => {
            const active = tab === item.id
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                onClick={() => setTab(item.id)}
                className={`flex flex-1 items-center justify-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition sm:text-sm ${
                  active
                    ? 'bg-primary text-primary-content shadow-xs'
                    : 'text-base-content/65 hover:bg-base-200 hover:text-base-content'
                }`}
              >
                <span>{item.label}</span>
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold ${
                    active
                      ? 'bg-white/20 text-white'
                      : item.highlight
                        ? 'bg-primary text-primary-content'
                        : 'bg-base-200 text-base-content/65'
                  }`}
                >
                  {item.count}
                </span>
              </button>
            )
          })}
        </div>

        {/* Daftar Konten Tab */}
        <div className="rounded-3xl border border-base-300/80 bg-base-100 p-2 shadow-xs sm:p-3">
          {contactsQuery.isLoading && (
            <div className="flex justify-center py-10">
              <span className="loading loading-spinner loading-md text-primary" />
            </div>
          )}

          {tab === 'contacts' && (
            <div className="space-y-1">
              {!contactsQuery.isLoading && (data?.contacts.length ?? 0) === 0 && (
                <div className="py-12 text-center">
                  <div className="mx-auto mb-3 flex size-12 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                    <Users className="size-6" />
                  </div>
                  <p className="text-sm font-semibold">Belum ada kontak</p>
                  <p className="mt-1 text-xs text-base-content/60">
                    Cari teman menggunakan email, username, atau Kode Pertemanan di atas.
                  </p>
                </div>
              )}
              {data?.contacts.map((contact) => {
                const name = getDisplayName(contact.displayName, contact.username)
                return (
                  <div
                    key={contact.oppositeId}
                    className="flex items-center justify-between gap-3 rounded-2xl p-3 transition hover:bg-base-200/70"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={name} src={contact.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-bold">{name}</p>
                        <p className="truncate text-xs text-base-content/60">
                          @{contact.username}
                          {contact.customStatus ? ` · ${contact.customStatus}` : ''}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => openChatMutation.mutate(contact.oppositeId)}
                        className="btn btn-primary btn-sm gap-1.5 rounded-xl border-0 bg-linear-to-r from-primary to-secondary shadow-2xs"
                      >
                        <MessageCircle className="size-3.5" />
                        Pesan
                      </button>
                      <button
                        type="button"
                        onClick={() => blockMutation.mutate(contact.oppositeId)}
                        className="flex size-8 items-center justify-center rounded-xl text-error/75 transition hover:bg-error/10 hover:text-error"
                        title="Blokir pengguna"
                      >
                        <Ban className="size-4" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {tab === 'incoming' && (
            <div className="space-y-1">
              {(data?.incomingRequests.length ?? 0) === 0 && (
                <p className="py-12 text-center text-sm text-base-content/55">
                  Tidak ada permintaan pertemanan masuk.
                </p>
              )}
              {data?.incomingRequests.map((req) => {
                const name = getDisplayName(req.displayName, req.username)
                return (
                  <div
                    key={req.oppositeId}
                    className="flex items-center justify-between gap-3 rounded-2xl p-3 transition hover:bg-base-200/70"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={name} src={req.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-bold">{name}</p>
                        <p className="truncate text-xs text-base-content/60">@{req.username}</p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          respondMutation.mutate({ id: req.oppositeId, status: 'accepted' })
                        }
                        className="btn btn-success btn-sm gap-1 rounded-xl"
                      >
                        <Check className="size-3.5" />
                        Terima
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          respondMutation.mutate({ id: req.oppositeId, status: 'rejected' })
                        }
                        className="flex size-8 items-center justify-center rounded-xl text-error/80 transition hover:bg-error/10 hover:text-error"
                        title="Tolak permintaan"
                      >
                        <X className="size-4" />
                      </button>
                    </div>
                  </div>
                )
              })}
            </div>
          )}

          {tab === 'outgoing' && (
            <div className="space-y-1">
              {(data?.outgoingRequests.length ?? 0) === 0 && (
                <p className="py-12 text-center text-sm text-base-content/55">
                  Tidak ada permintaan terkirim yang menunggu konfirmasi.
                </p>
              )}
              {data?.outgoingRequests.map((req) => {
                const name = getDisplayName(req.displayName, req.username)
                return (
                  <div
                    key={req.oppositeId}
                    className="flex items-center justify-between gap-3 rounded-2xl p-3 transition hover:bg-base-200/70"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={name} src={req.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-bold">{name}</p>
                        <p className="truncate text-xs text-base-content/60">@{req.username}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => cancelMutation.mutate(req.oppositeId)}
                      className="btn btn-ghost btn-sm rounded-xl text-error hover:bg-error/10"
                    >
                      Batalkan
                    </button>
                  </div>
                )
              })}
            </div>
          )}

          {tab === 'blocked' && (
            <div className="space-y-1">
              {(data?.blockedUsers.length ?? 0) === 0 && (
                <p className="py-12 text-center text-sm text-base-content/55">
                  Tidak ada pengguna yang diblokir.
                </p>
              )}
              {data?.blockedUsers.map((blk) => {
                const name = getDisplayName(blk.displayName, blk.username)
                return (
                  <div
                    key={blk.oppositeId}
                    className="flex items-center justify-between gap-3 rounded-2xl p-3 transition hover:bg-base-200/70"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={name} src={blk.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <p className="truncate font-bold">{name}</p>
                        <p className="truncate text-xs text-base-content/60">@{blk.username}</p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => unblockMutation.mutate(blk.oppositeId)}
                      className="btn btn-outline btn-sm gap-1.5 rounded-xl"
                    >
                      <ShieldOff className="size-3.5" />
                      Buka Blokir
                    </button>
                  </div>
                )
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
