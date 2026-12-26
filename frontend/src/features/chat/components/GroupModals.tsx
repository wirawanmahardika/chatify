import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Crown,
  LogOut,
  MessageCircle,
  MessageSquarePlus,
  Search,
  Shield,
  UserMinus,
  UserPlus,
  Users,
  X,
} from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { ApiError, contactsApi, roomsApi } from '../../../lib/api'
import { Avatar } from '../../../shared/components/Avatar'
import { useUiStore } from '../../../shared/stores/uiStore'
import { getDisplayName } from '../../../shared/utils/format'

export function NewDirectModal({
  open,
  onClose,
  onSelectRoom,
}: {
  open: boolean
  onClose: () => void
  onSelectRoom: (roomId: string) => void
}) {
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)
  const [filter, setFilter] = useState('')

  const contactsQuery = useQuery({
    queryKey: ['contacts'],
    queryFn: () => contactsApi.list(),
    enabled: open,
  })

  const openDirectMutation = useMutation({
    mutationFn: (targetUserId: string) => roomsApi.openDirect(targetUserId),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['rooms'] })
      onSelectRoom(res.roomId)
      onClose()
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal membuka obrolan'),
  })

  if (!open) return null

  const contacts = (contactsQuery.data?.contacts ?? []).filter((c) => {
    const q = filter.trim().toLowerCase()
    if (!q) return true
    return (
      c.username.toLowerCase().includes(q) || (c.displayName ?? '').toLowerCase().includes(q)
    )
  })

  return (
    <div className="modal modal-open">
      <div className="modal-box animate-fade-up max-w-md rounded-3xl border border-base-300/80 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-primary/14 text-primary">
              <MessageSquarePlus className="size-4.5" />
            </span>
            <div>
              <h3 className="text-base font-bold">Obrolan Baru</h3>
              <p className="text-xs text-base-content/55">Pilih kontak untuk mulai berkirim pesan</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-xl text-base-content/60 hover:bg-base-200"
          >
            <X className="size-4" />
          </button>
        </div>

        <label className="mb-3 flex h-10 w-full items-center gap-2 rounded-xl border border-base-300 bg-base-200/60 px-3 focus-within:border-primary focus-within:bg-base-100">
          <Search className="size-4 text-base-content/45" />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Cari kontak..."
            className="grow bg-transparent text-sm outline-none"
          />
        </label>

        <div className="max-h-72 space-y-1 overflow-y-auto pr-1">
          {contacts.length === 0 && (
            <p className="rounded-2xl border border-dashed border-base-300 py-8 text-center text-sm text-base-content/55">
              Belum ada kontak yang tersedia. Tambahkan teman di menu Kontak.
            </p>
          )}
          {contacts.map((contact) => {
            const name = getDisplayName(contact.displayName, contact.username)
            return (
              <button
                key={contact.oppositeId}
                type="button"
                disabled={openDirectMutation.isPending}
                onClick={() => openDirectMutation.mutate(contact.oppositeId)}
                className="flex w-full items-center gap-3 rounded-2xl p-2.5 text-left transition hover:bg-primary/8"
              >
                <Avatar name={name} src={contact.avatarUrl} size="sm" />
                <div className="min-w-0 grow">
                  <p className="truncate text-sm font-semibold">{name}</p>
                  <p className="truncate text-xs text-base-content/55">@{contact.username}</p>
                </div>
                <span className="flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <MessageCircle className="size-4" />
                </span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="modal-backdrop bg-neutral/40 backdrop-blur-xs" onClick={onClose} />
    </div>
  )
}

export function NewGroupModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean
  onClose: () => void
  onCreated: (roomId: string) => void
}) {
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)
  const [name, setName] = useState('')
  const [selectedIds, setSelectedIds] = useState<string[]>([])

  const contactsQuery = useQuery({
    queryKey: ['contacts'],
    queryFn: () => contactsApi.list(),
    enabled: open,
  })

  const createGroupMutation = useMutation({
    mutationFn: () => roomsApi.createGroup({ name: name.trim(), memberIds: selectedIds }),
    onSuccess: (res) => {
      setName('')
      setSelectedIds([])
      void queryClient.invalidateQueries({ queryKey: ['rooms'] })
      pushToast('success', 'Grup baru berhasil dibuat')
      onCreated(res.roomId)
      onClose()
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal membuat grup'),
  })

  if (!open) return null

  const toggleMember = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    if (name.trim().length < 2) {
      pushToast('error', 'Nama grup minimal 2 karakter')
      return
    }
    createGroupMutation.mutate()
  }

  return (
    <div className="modal modal-open">
      <div className="modal-box animate-fade-up max-w-md rounded-3xl border border-base-300/80 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <span className="flex size-9 items-center justify-center rounded-xl bg-secondary/14 text-secondary">
              <Users className="size-4.5" />
            </span>
            <div>
              <h3 className="text-base font-bold">Buat Grup Baru</h3>
              <p className="text-xs text-base-content/55">Terenkripsi E2EE untuk seluruh anggota</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-xl text-base-content/60 hover:bg-base-200"
          >
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-base-content/75">Nama Grup</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Tim Produk, Keluarga..."
              minLength={2}
              maxLength={50}
              className="input input-bordered h-11 w-full rounded-xl bg-base-200/50 focus:border-primary focus:bg-base-100"
              required
            />
          </label>

          <div>
            <div className="mb-1.5 flex items-center justify-between">
              <p className="text-xs font-semibold text-base-content/75">Pilih Anggota</p>
              <span className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-semibold text-primary">
                {selectedIds.length} dipilih
              </span>
            </div>
            <div className="max-h-56 space-y-1 overflow-y-auto rounded-2xl border border-base-300/80 bg-base-200/35 p-1.5">
              {(contactsQuery.data?.contacts ?? []).length === 0 && (
                <p className="py-6 text-center text-xs text-base-content/55">
                  Belum ada kontak untuk ditambahkan.
                </p>
              )}
              {contactsQuery.data?.contacts.map((contact) => {
                const label = getDisplayName(contact.displayName, contact.username)
                const checked = selectedIds.includes(contact.oppositeId)
                return (
                  <label
                    key={contact.oppositeId}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl p-2 transition ${
                      checked ? 'bg-primary/12 ring-1 ring-primary/25' : 'hover:bg-base-100'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMember(contact.oppositeId)}
                      className="checkbox checkbox-primary checkbox-sm"
                    />
                    <Avatar name={label} src={contact.avatarUrl} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold">{label}</p>
                      <p className="truncate text-xs text-base-content/55">@{contact.username}</p>
                    </div>
                  </label>
                )
              })}
            </div>
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={onClose} className="btn btn-ghost btn-sm rounded-xl">
              Batal
            </button>
            <button
              type="submit"
              disabled={createGroupMutation.isPending}
              className="btn btn-primary btn-sm rounded-xl border-0 bg-linear-to-r from-primary to-secondary px-4 shadow-sm"
            >
              Buat Grup
            </button>
          </div>
        </form>
      </div>
      <div className="modal-backdrop bg-neutral/40 backdrop-blur-xs" onClick={onClose} />
    </div>
  )
}

export function GroupMembersModal({
  roomId,
  currentUserId,
  open,
  onClose,
  onLeftGroup,
}: {
  roomId: string
  currentUserId: string
  open: boolean
  onClose: () => void
  onLeftGroup: () => void
}) {
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)

  const membersQuery = useQuery({
    queryKey: ['room-members', roomId],
    queryFn: () => roomsApi.getMembers(roomId),
    enabled: open && Boolean(roomId),
  })

  const addMutation = useMutation({
    mutationFn: (userId: string) => roomsApi.addMember(roomId, userId),
    onSuccess: (res) => {
      pushToast('success', res.message)
      void queryClient.invalidateQueries({ queryKey: ['room-members', roomId] })
      void queryClient.invalidateQueries({ queryKey: ['room', roomId] })
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal menambah anggota'),
  })

  const removeMutation = useMutation({
    mutationFn: (userId: string) => roomsApi.removeMember(roomId, userId),
    onSuccess: (_, targetId) => {
      void queryClient.invalidateQueries({ queryKey: ['rooms'] })
      if (targetId === currentUserId) {
        pushToast('info', 'Anda telah keluar dari grup')
        onClose()
        onLeftGroup()
      } else {
        pushToast('info', 'Anggota dikeluarkan & kunci E2EE grup dirotasi')
        void queryClient.invalidateQueries({ queryKey: ['room-members', roomId] })
        void queryClient.invalidateQueries({ queryKey: ['room', roomId] })
      }
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal mengeluarkan anggota'),
  })

  if (!open) return null

  const data = membersQuery.data
  const canManage = data?.currentUserRole === 'owner' || data?.currentUserRole === 'admin'

  return (
    <div className="modal modal-open">
      <div className="modal-box animate-fade-up max-w-md rounded-3xl border border-base-300/80 p-6 shadow-2xl">
        <div className="mb-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Avatar name={data?.room.name || 'Grup'} size="md" isGroup />
            <div>
              <h3 className="text-base font-bold">{data?.room.name || 'Info Grup'}</h3>
              <p className="text-xs text-base-content/55">
                {data?.members.length ?? 0} anggota · Kunci E2EE v{data?.room.currentKeyVersion ?? 1}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-8 items-center justify-center rounded-xl text-base-content/60 hover:bg-base-200"
          >
            <X className="size-4" />
          </button>
        </div>

        {membersQuery.isLoading && (
          <div className="flex justify-center py-8">
            <span className="loading loading-spinner loading-md text-primary" />
          </div>
        )}

        {data && (
          <div className="flex flex-col gap-4">
            <div className="max-h-60 space-y-1 overflow-y-auto pr-1">
              {data.members.map((m) => {
                const name = getDisplayName(m.displayName, m.username)
                const isSelf = m.userId === currentUserId
                const canKick = canManage && !isSelf && m.role !== 'owner'
                return (
                  <div
                    key={m.userId}
                    className="flex items-center justify-between gap-2 rounded-2xl px-2.5 py-2 transition hover:bg-base-200/70"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={name} src={m.avatarUrl} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold">
                          {name} {isSelf && <span className="text-xs font-normal opacity-55">(Anda)</span>}
                        </p>
                        <p className="flex items-center gap-1.5 text-xs text-base-content/55">
                          @{m.username}
                          {m.role === 'owner' && (
                            <span className="badge badge-warning badge-soft badge-xs gap-0.5 font-semibold">
                              <Crown className="size-2.5" /> Pemilik
                            </span>
                          )}
                          {m.role === 'admin' && (
                            <span className="badge badge-info badge-soft badge-xs gap-0.5 font-semibold">
                              <Shield className="size-2.5" /> Admin
                            </span>
                          )}
                        </p>
                      </div>
                    </div>
                    {canKick && (
                      <button
                        type="button"
                        onClick={() => removeMutation.mutate(m.userId)}
                        className="flex size-8 items-center justify-center rounded-xl text-error/80 transition hover:bg-error/10 hover:text-error"
                        title="Keluarkan dari grup"
                      >
                        <UserMinus className="size-4" />
                      </button>
                    )}
                  </div>
                )
              })}
            </div>

            {canManage && data.addableContacts.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-base-content/55">
                  Tambah dari Kontak
                </p>
                <div className="max-h-36 space-y-1 overflow-y-auto rounded-2xl border border-base-300/80 bg-base-200/35 p-1.5">
                  {data.addableContacts.map((c) => {
                    const name = getDisplayName(c.displayName, c.username)
                    return (
                      <div
                        key={c.id}
                        className="flex items-center justify-between gap-2 rounded-xl px-2 py-1.5 hover:bg-base-100"
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <Avatar name={name} src={c.avatarUrl} size="xs" />
                          <span className="truncate text-sm font-medium">{name}</span>
                        </div>
                        <button
                          type="button"
                          disabled={addMutation.isPending}
                          onClick={() => addMutation.mutate(c.id)}
                          className="btn btn-primary btn-xs gap-1 rounded-lg"
                        >
                          <UserPlus className="size-3" />
                          Tambah
                        </button>
                      </div>
                    )
                  })}
                </div>
              </div>
            )}

            <div className="flex justify-end border-t border-base-200 pt-3">
              <button
                type="button"
                disabled={removeMutation.isPending}
                onClick={() => removeMutation.mutate(currentUserId)}
                className="btn btn-outline btn-error btn-sm gap-1.5 rounded-xl"
              >
                <LogOut className="size-4" />
                Keluar dari Grup
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="modal-backdrop bg-neutral/40 backdrop-blur-xs" onClick={onClose} />
    </div>
  )
}
