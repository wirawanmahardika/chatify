import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Camera, Copy, RefreshCw } from 'lucide-react'
import { type ChangeEvent, useRef, useState } from 'react'
import { ApiError, profileApi } from '../../../lib/api'
import type { AuthSessionResponse, AuthUser, PresenceStatus } from '../../../lib/types'
import { Avatar } from '../../../shared/components/Avatar'
import { useUiStore } from '../../../shared/stores/uiStore'
import { getDisplayName } from '../../../shared/utils/format'

export function ProfileIdentityCard({ user }: { user: AuthUser }) {
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)
  const avatarInputRef = useRef<HTMLInputElement>(null)

  const [displayName, setDisplayName] = useState(user.displayName ?? '')
  const [bio, setBio] = useState(user.bio ?? '')
  const [email, setEmail] = useState(user.email ?? '')
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatus>(user.presenceStatus)
  const [customStatus, setCustomStatus] = useState(user.customStatus ?? '')

  const updateProfileMutation = useMutation({
    mutationFn: () =>
      profileApi.update({
        displayName: displayName.trim() || null,
        bio: bio.trim() || null,
        email: email.trim() || null,
        presenceStatus,
        customStatus: customStatus.trim() || null,
      }),
    onSuccess: (res) => {
      queryClient.setQueryData<AuthSessionResponse | null>(['auth', 'me'], (old) =>
        old ? { ...old, user: res.user } : old,
      )
      pushToast('success', res.message)
    },
    onError: (err) =>
      pushToast('error', err instanceof ApiError ? err.message : 'Gagal memperbarui profil'),
  })

  const avatarUploadMutation = useMutation({
    mutationFn: (file: File) => profileApi.uploadAvatar(file),
    onSuccess: (res) => {
      queryClient.setQueryData<AuthSessionResponse | null>(['auth', 'me'], (old) =>
        old ? { ...old, user: res.user } : old,
      )
      pushToast('success', res.message)
    },
    onError: (err) =>
      pushToast('error', err instanceof ApiError ? err.message : 'Gagal mengunggah avatar'),
  })

  const avatarDeleteMutation = useMutation({
    mutationFn: () => profileApi.deleteAvatar(),
    onSuccess: (res) => {
      queryClient.setQueryData<AuthSessionResponse | null>(['auth', 'me'], (old) =>
        old ? { ...old, user: res.user } : old,
      )
      pushToast('info', res.message)
    },
  })

  const regenerateCodeMutation = useMutation({
    mutationFn: () => profileApi.regenerateFriendCode(),
    onSuccess: (res) => {
      queryClient.setQueryData<AuthSessionResponse | null>(['auth', 'me'], (old) =>
        old ? { ...old, user: { ...old.user, friendCode: res.friendCode } } : old,
      )
      pushToast('success', res.message)
    },
  })

  const handleAvatarChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      avatarUploadMutation.mutate(file)
      e.target.value = ''
    }
  }

  const fullName = getDisplayName(user.displayName, user.username)

  return (
    <div className="overflow-hidden rounded-3xl border border-base-300/80 bg-base-100 shadow-xs">
      <div className="h-28 bg-linear-to-r from-slate-900 via-teal-800 to-emerald-700" />

      <div className="px-5 pb-6 sm:px-7">
        <div className="-mt-11 mb-6 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-end gap-4">
            <div className="relative rounded-full bg-base-100 p-1 shadow-md">
              <Avatar name={fullName} src={user.avatarUrl} size="xl" />
              <input
                ref={avatarInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp,image/gif"
                onChange={handleAvatarChange}
                className="hidden"
              />
              <button
                type="button"
                disabled={avatarUploadMutation.isPending}
                onClick={() => avatarInputRef.current?.click()}
                className="absolute right-0.5 bottom-0.5 flex size-8 items-center justify-center rounded-full bg-primary text-primary-content shadow-md ring-2 ring-base-100 transition hover:brightness-110"
                title="Ubah foto profil"
              >
                <Camera className="size-4" />
              </button>
            </div>

            <div className="pb-1">
              <h2 className="text-xl font-extrabold tracking-tight">{fullName}</h2>
              <div className="flex flex-wrap items-center gap-2 text-xs text-base-content/60">
                <span>@{user.username}</span>
                {user.avatarUrl && (
                  <>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={() => avatarDeleteMutation.mutate()}
                      className="font-medium text-error hover:underline"
                    >
                      Hapus foto
                    </button>
                  </>
                )}
              </div>
            </div>
          </div>

          <div className="flex flex-col items-start gap-1 rounded-2xl border border-base-300/80 bg-base-200/60 px-3.5 py-2 sm:items-end">
            <span className="text-[11px] font-semibold uppercase tracking-wider text-base-content/55">
              Kode Pertemanan
            </span>
            <div className="flex items-center gap-1.5">
              <span className="font-mono text-sm font-bold tracking-wider text-primary">
                {user.friendCode}
              </span>
              <button
                type="button"
                onClick={async () => {
                  await navigator.clipboard.writeText(user.friendCode)
                  pushToast('success', 'Kode Pertemanan disalin')
                }}
                className="flex size-7 items-center justify-center rounded-lg text-base-content/65 hover:bg-base-100 hover:text-primary"
                title="Salin kode"
              >
                <Copy className="size-3.5" />
              </button>
              <button
                type="button"
                disabled={regenerateCodeMutation.isPending}
                onClick={() => regenerateCodeMutation.mutate()}
                className="flex size-7 items-center justify-center rounded-lg text-base-content/65 hover:bg-base-100 hover:text-primary"
                title="Buat kode baru"
              >
                <RefreshCw className="size-3.5" />
              </button>
            </div>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault()
            updateProfileMutation.mutate()
          }}
          className="grid gap-4 sm:grid-cols-2"
        >
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-base-content/75">Nama Tampilan</span>
            <input
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              maxLength={50}
              className="input input-bordered h-11 w-full rounded-xl bg-base-200/45 focus:border-primary focus:bg-base-100"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-base-content/75">Email</span>
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              maxLength={100}
              className="input input-bordered h-11 w-full rounded-xl bg-base-200/45 focus:border-primary focus:bg-base-100"
            />
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-base-content/75">Status Kehadiran</span>
            <select
              value={presenceStatus}
              onChange={(e) => setPresenceStatus(e.target.value as PresenceStatus)}
              className="select select-bordered h-11 w-full rounded-xl bg-base-200/45 focus:border-primary focus:bg-base-100"
            >
              <option value="online">Online</option>
              <option value="idle">Sedang Tidak Aktif</option>
              <option value="dnd">Jangan Ganggu</option>
              <option value="offline">Tampil Offline</option>
            </select>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-base-content/75">Status Kustom</span>
            <input
              type="text"
              value={customStatus}
              onChange={(e) => setCustomStatus(e.target.value)}
              maxLength={80}
              placeholder="Sedang bekerja..."
              className="input input-bordered h-11 w-full rounded-xl bg-base-200/45 focus:border-primary focus:bg-base-100"
            />
          </label>

          <label className="flex flex-col gap-1.5 sm:col-span-2">
            <span className="text-xs font-semibold text-base-content/75">Bio</span>
            <textarea
              value={bio}
              onChange={(e) => setBio(e.target.value)}
              maxLength={200}
              rows={2}
              placeholder="Ceritakan sedikit tentang Anda..."
              className="textarea textarea-bordered w-full rounded-xl bg-base-200/45 focus:border-primary focus:bg-base-100"
            />
          </label>

          <div className="sm:col-span-2">
            <button
              type="submit"
              disabled={updateProfileMutation.isPending}
              className="btn btn-primary btn-sm rounded-xl border-0 bg-linear-to-r from-primary to-secondary px-5 shadow-sm"
            >
              Simpan Perubahan Profil
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
