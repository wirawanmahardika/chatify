import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Crown, LogOut, MessageCircle, Shield, UserMinus, UserPlus, Users, X } from 'lucide-react'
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
      <div className="modal-box max-w-md">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-lg font-bold">Obrolan Baru</h3>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm btn-circle">
            <X className="size-4" />
          </button>
        </div>

        <input
          type="text"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Cari kontak..."
          className="input input-bordered input-sm mb-3 w-full"
        />

        <div className="max-h-72 divide-y divide-base-200 overflow-y-auto">
          {contacts.length === 0 && (
            <p className="py-6 text-center text-sm text-base-content/60">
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
                className="flex w-full items-center gap-3 rounded-lg p-2.5 text-left transition hover:bg-base-200"
              >
                <Avatar name={name} src={contact.avatarUrl} size="sm" />
                <div className="min-w-0 grow">
                  <p className="truncate text-sm font-semibold">{name}</p>
                  <p className="truncate text-xs text-base-content/60">@{contact.username}</p>
                </div>
                <MessageCircle className="size-4 text-primary" />
              </button>
            )
          })}
        </div>
      </div>
      <div className="modal-backdrop" onClick={onClose} />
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
      <div className="modal-box max-w-md">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-lg font-bold">
            <Users className="size-5 text-primary" />
            Buat Grup Baru
          </h3>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm btn-circle">
            <X className="size-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="text-xs font-semibold text-base-content/70">Nama Grup</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Contoh: Tim Produk, Keluarga..."
              minLength={2}
              maxLength={50}
              className="input input-bordered w-full"
              required
            />
          </label>

          <div>
            <p className="mb-1.5 text-xs font-semibold text-base-content/70">
              Pilih Anggota ({selectedIds.length} dipilih)
            </p>
            <div className="max-h-56 divide-y divide-base-200 overflow-y-auto rounded-xl border border-base-300">
              {(contactsQuery.data?.contacts ?? []).length === 0 && (
                <p className="py-5 text-center text-xs text-base-content/60">
                  Belum ada kontak untuk ditambahkan.
                </p>
              )}
              {contactsQuery.data?.contacts.map((contact) => {
                const label = getDisplayName(contact.displayName, contact.username)
                const checked = selectedIds.includes(contact.oppositeId)
                return (
                  <label
                    key={contact.oppositeId}
                    className="flex cursor-pointer items-center gap-3 p-2.5 hover:bg-base-200/60"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMember(contact.oppositeId)}
                      className="checkbox checkbox-primary checkbox-sm"
                    />
                    <Avatar name={label} src={contact.avatarUrl} size="sm" />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium">{label}</p>
                      <p className="truncate text-xs text-base-content/60">@{contact.username}</p>
                    </div>
                  </label>
                )
              })}
            </div>
          </div>

          <div className="modal-action mt-2">
            <button type="button" onClick={onClose} className="btn btn-ghost btn-sm">
              Batal
            </button>
            <button
              type="submit"
              disabled={createGroupMutation.isPending}
              className="btn btn-primary btn-sm"
            >
              Buat Grup
            </button>
          </div>
        </form>
      </div>
      <div className="modal-backdrop" onClick={onClose} />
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
      <div className="modal-box max-w-md">
        <div className="mb-3 flex items-center justify-between">
          <div>
            <h3 className="text-lg font-bold">{data?.room.name || 'Info Grup'}</h3>
            <p className="text-xs text-base-content/60">
              {data?.members.length ?? 0} anggota · Kunci E2EE v{data?.room.currentKeyVersion ?? 1}
            </p>
          </div>
          <button type="button" onClick={onClose} className="btn btn-ghost btn-sm btn-circle">
            <X className="size-4" />
          </button>
        </div>

        {membersQuery.isLoading && (
          <div className="flex justify-center py-6">
            <span className="loading loading-spinner loading-md text-primary" />
          </div>
        )}

        {data && (
          <div className="flex flex-col gap-4">
            <div className="max-h-60 divide-y divide-base-200 overflow-y-auto">
              {data.members.map((m) => {
                const name = getDisplayName(m.displayName, m.username)
                const isSelf = m.userId === currentUserId
                const canKick = canManage && !isSelf && m.role !== 'owner'
                return (
                  <div key={m.userId} className="flex items-center justify-between gap-2 py-2">
                    <div className="flex min-w-0 items-center gap-2.5">
                      <Avatar name={name} src={m.avatarUrl} size="sm" />
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">
                          {name} {isSelf && <span className="text-xs opacity-60">(Anda)</span>}
                        </p>
                        <p className="flex items-center gap-1 text-xs text-base-content/60">
                          @{m.username}
                          {m.role === 'owner' && (
                            <span className="badge badge-warning badge-xs gap-0.5">
                              <Crown className="size-2.5" /> Pemilik
                            </span>
                          )}
                          {m.role === 'admin' && (
                            <span className="badge badge-info badge-xs gap-0.5">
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
                        className="btn btn-ghost btn-xs text-error"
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
                <p className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-base-content/60">
                  Tambah dari Kontak
                </p>
                <div className="max-h-36 divide-y divide-base-200 overflow-y-auto rounded-xl border border-base-300">
                  {data.addableContacts.map((c) => {
                    const name = getDisplayName(c.displayName, c.username)
                    return (
                      <div key={c.id} className="flex items-center justify-between gap-2 p-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <Avatar name={name} src={c.avatarUrl} size="xs" />
                          <span className="truncate text-sm">{name}</span>
                        </div>
                        <button
                          type="button"
                          disabled={addMutation.isPending}
                          onClick={() => addMutation.mutate(c.id)}
                          className="btn btn-primary btn-xs gap-1"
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
                className="btn btn-outline btn-error btn-sm gap-1.5"
              >
                <LogOut className="size-4" />
                Keluar dari Grup
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="modal-backdrop" onClick={onClose} />
    </div>
  )
}
