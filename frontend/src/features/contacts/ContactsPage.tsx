import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Ban,
  Check,
  Copy,
  Link2,
  MessageCircle,
  Search,
  ShieldOff,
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

  return (
    <div className="h-full overflow-y-auto bg-base-200/60 p-4 sm:p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-5">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold">Kontak & Pertemanan</h1>
            <p className="text-sm text-base-content/65">
              Tambahkan teman menggunakan email, username, atau Kode Pertemanan tanpa nomor HP
            </p>
          </div>
          {session?.user && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => copyText(session.user.friendCode, 'Kode Pertemanan')}
                className="btn btn-outline btn-sm gap-1.5 font-mono"
              >
                <Copy className="size-3.5" />
                {session.user.friendCode}
              </button>
              <button
                type="button"
                onClick={() => copyText(inviteUrl, 'Tautan undangan')}
                className="btn btn-primary btn-sm gap-1.5"
              >
                <Link2 className="size-3.5" />
                Salin Tautan Undang
              </button>
            </div>
          )}
        </div>

        {/* Pencarian pengguna */}
        <div className="card border border-base-300 bg-base-100 shadow-xs">
          <div className="card-body gap-3 p-4">
            <form
              onSubmit={(e) => {
                e.preventDefault()
                setSubmittedQuery(searchInput.trim())
              }}
              className="flex gap-2"
            >
              <label className="input input-bordered flex grow items-center gap-2">
                <Search className="size-4 text-base-content/50" />
                <input
                  type="text"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Cari username (min. 3 huruf), alamat email lengkap, atau kode (mis. K7M9-P4X2)..."
                  className="grow bg-transparent outline-none"
                />
              </label>
              <button type="submit" className="btn btn-primary">
                Cari
              </button>
            </form>

            {submittedQuery && (
              <div className="flex flex-col gap-2 pt-1">
                {searchQuery.isLoading && (
                  <div className="flex items-center gap-2 text-sm text-base-content/60">
                    <span className="loading loading-spinner loading-xs" />
                    Mencari pengguna...
                  </div>
                )}
                {searchQuery.data?.hint && (
                  <p className="text-xs text-base-content/65">{searchQuery.data.hint}</p>
                )}
                {!searchQuery.isLoading &&
                  !searchQuery.data?.hint &&
                  searchQuery.data?.results.length === 0 && (
                    <p className="text-sm text-base-content/60">
                      Tidak ditemukan pengguna untuk "{submittedQuery}".
                    </p>
                  )}
                {searchQuery.data?.results.map((u) => {
                  const name = getDisplayName(u.displayName, u.username)
                  return (
                    <div
                      key={u.id}
                      className="flex items-center justify-between gap-3 rounded-xl border border-base-300 bg-base-200/40 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={name} src={u.avatarUrl} size="md" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{name}</p>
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
                            className="btn btn-primary btn-sm gap-1.5"
                          >
                            <UserPlus className="size-3.5" />
                            Tambah
                          </button>
                        )}
                        {u.relationStatus === 'accepted' && (
                          <button
                            type="button"
                            onClick={() => openChatMutation.mutate(u.id)}
                            className="btn btn-outline btn-sm gap-1.5"
                          >
                            <MessageCircle className="size-3.5" />
                            Kirim Pesan
                          </button>
                        )}
                        {u.relationStatus === 'pending_outgoing' && (
                          <span className="badge badge-ghost">Menunggu</span>
                        )}
                        {u.relationStatus === 'pending_incoming' && (
                          <button
                            type="button"
                            onClick={() => respondMutation.mutate({ id: u.id, status: 'accepted' })}
                            className="btn btn-success btn-sm gap-1.5"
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
        </div>

        {/* Tabs Daftar Kontak */}
        <div role="tablist" className="tabs tabs-box bg-base-100 p-1">
          <button
            type="button"
            role="tab"
            onClick={() => setTab('contacts')}
            className={`tab gap-1.5 ${tab === 'contacts' ? 'tab-active font-semibold' : ''}`}
          >
            <Users className="size-4" />
            Kontak ({data?.contacts.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setTab('incoming')}
            className={`tab gap-1.5 ${tab === 'incoming' ? 'tab-active font-semibold' : ''}`}
          >
            Masuk
            {(data?.incomingRequests.length ?? 0) > 0 && (
              <span className="badge badge-primary badge-xs">{data?.incomingRequests.length}</span>
            )}
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setTab('outgoing')}
            className={`tab ${tab === 'outgoing' ? 'tab-active font-semibold' : ''}`}
          >
            Terkirim ({data?.outgoingRequests.length ?? 0})
          </button>
          <button
            type="button"
            role="tab"
            onClick={() => setTab('blocked')}
            className={`tab ${tab === 'blocked' ? 'tab-active font-semibold' : ''}`}
          >
            Diblokir ({data?.blockedUsers.length ?? 0})
          </button>
        </div>

        {/* Konten Tab */}
        <div className="card border border-base-300 bg-base-100 shadow-xs">
          <div className="card-body divide-y divide-base-200 p-2">
            {contactsQuery.isLoading && (
              <div className="flex justify-center py-8">
                <span className="loading loading-spinner loading-md text-primary" />
              </div>
            )}

            {tab === 'contacts' && (
              <>
                {!contactsQuery.isLoading && (data?.contacts.length ?? 0) === 0 && (
                  <p className="py-10 text-center text-sm text-base-content/60">
                    Belum ada kontak. Cari teman dengan email, username, atau Kode Pertemanan di atas.
                  </p>
                )}
                {data?.contacts.map((contact) => {
                  const name = getDisplayName(contact.displayName, contact.username)
                  return (
                    <div
                      key={contact.oppositeId}
                      className="flex items-center justify-between gap-3 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={name} src={contact.avatarUrl} size="md" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{name}</p>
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
                          className="btn btn-primary btn-sm gap-1.5"
                        >
                          <MessageCircle className="size-3.5" />
                          Pesan
                        </button>
                        <button
                          type="button"
                          onClick={() => blockMutation.mutate(contact.oppositeId)}
                          className="btn btn-ghost btn-sm text-error"
                          title="Blokir pengguna"
                        >
                          <Ban className="size-4" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </>
            )}

            {tab === 'incoming' && (
              <>
                {(data?.incomingRequests.length ?? 0) === 0 && (
                  <p className="py-10 text-center text-sm text-base-content/60">
                    Tidak ada permintaan pertemanan masuk.
                  </p>
                )}
                {data?.incomingRequests.map((req) => {
                  const name = getDisplayName(req.displayName, req.username)
                  return (
                    <div
                      key={req.oppositeId}
                      className="flex items-center justify-between gap-3 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={name} src={req.avatarUrl} size="md" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{name}</p>
                          <p className="truncate text-xs text-base-content/60">@{req.username}</p>
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            respondMutation.mutate({ id: req.oppositeId, status: 'accepted' })
                          }
                          className="btn btn-success btn-sm gap-1"
                        >
                          <Check className="size-3.5" />
                          Terima
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            respondMutation.mutate({ id: req.oppositeId, status: 'rejected' })
                          }
                          className="btn btn-ghost btn-sm text-error"
                        >
                          <X className="size-4" />
                        </button>
                      </div>
                    </div>
                  )
                })}
              </>
            )}

            {tab === 'outgoing' && (
              <>
                {(data?.outgoingRequests.length ?? 0) === 0 && (
                  <p className="py-10 text-center text-sm text-base-content/60">
                    Tidak ada permintaan terkirim yang menunggu konfirmasi.
                  </p>
                )}
                {data?.outgoingRequests.map((req) => {
                  const name = getDisplayName(req.displayName, req.username)
                  return (
                    <div
                      key={req.oppositeId}
                      className="flex items-center justify-between gap-3 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={name} src={req.avatarUrl} size="md" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{name}</p>
                          <p className="truncate text-xs text-base-content/60">@{req.username}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => cancelMutation.mutate(req.oppositeId)}
                        className="btn btn-ghost btn-sm text-error"
                      >
                        Batalkan
                      </button>
                    </div>
                  )
                })}
              </>
            )}

            {tab === 'blocked' && (
              <>
                {(data?.blockedUsers.length ?? 0) === 0 && (
                  <p className="py-10 text-center text-sm text-base-content/60">
                    Tidak ada pengguna yang diblokir.
                  </p>
                )}
                {data?.blockedUsers.map((blk) => {
                  const name = getDisplayName(blk.displayName, blk.username)
                  return (
                    <div
                      key={blk.oppositeId}
                      className="flex items-center justify-between gap-3 p-3"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Avatar name={name} src={blk.avatarUrl} size="md" />
                        <div className="min-w-0">
                          <p className="truncate font-semibold">{name}</p>
                          <p className="truncate text-xs text-base-content/60">@{blk.username}</p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => unblockMutation.mutate(blk.oppositeId)}
                        className="btn btn-outline btn-sm gap-1.5"
                      >
                        <ShieldOff className="size-3.5" />
                        Buka Blokir
                      </button>
                    </div>
                  )
                })}
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
