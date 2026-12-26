import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  Camera,
  Copy,
  KeyRound,
  Laptop,
  Lock,
  RefreshCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react'
import { type ChangeEvent, type FormEvent, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { useAuthSession } from '../../app/authQuery'
import { ApiError, profileApi } from '../../lib/api'
import { e2eeEngine } from '../../lib/crypto/e2ee'
import type { AuthUser, PresenceStatus } from '../../lib/types'
import { Avatar } from '../../shared/components/Avatar'
import { useUiStore } from '../../shared/stores/uiStore'
import { formatRoomTime, getDisplayName } from '../../shared/utils/format'

export function ProfilePage() {
  const { data: session } = useAuthSession()
  const user = session?.user
  if (!user) return null
  return <ProfilePageContent key={user.id} user={user} />
}

function ProfilePageContent({ user }: { user: AuthUser }) {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: session } = useAuthSession()
  const pushToast = useUiStore((s) => s.pushToast)
  const avatarInputRef = useRef<HTMLInputElement>(null)

  const [displayName, setDisplayName] = useState(user.displayName ?? '')
  const [bio, setBio] = useState(user.bio ?? '')
  const [email, setEmail] = useState(user.email ?? '')
  const [presenceStatus, setPresenceStatus] = useState<PresenceStatus>(user.presenceStatus)
  const [customStatus, setCustomStatus] = useState(user.customStatus ?? '')

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')

  const [backupPass, setBackupPass] = useState('')
  const [backupConfirm, setBackupConfirm] = useState('')
  const [restorePass, setRestorePass] = useState('')
  const [e2eeBusy, setE2eeBusy] = useState(false)

  const [deletePassword, setDeletePassword] = useState('')

  const sessionsQuery = useQuery({
    queryKey: ['profile', 'sessions'],
    queryFn: () => profileApi.listSessions(),
  })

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
      queryClient.setQueryData(['auth', 'me'], (old: typeof session) =>
        old ? { ...old, user: res.user } : old,
      )
      pushToast('success', res.message)
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal memperbarui profil'),
  })

  const avatarUploadMutation = useMutation({
    mutationFn: (file: File) => profileApi.uploadAvatar(file),
    onSuccess: (res) => {
      queryClient.setQueryData(['auth', 'me'], (old: typeof session) =>
        old ? { ...old, user: res.user } : old,
      )
      pushToast('success', res.message)
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal mengunggah avatar'),
  })

  const avatarDeleteMutation = useMutation({
    mutationFn: () => profileApi.deleteAvatar(),
    onSuccess: (res) => {
      queryClient.setQueryData(['auth', 'me'], (old: typeof session) =>
        old ? { ...old, user: res.user } : old,
      )
      pushToast('info', res.message)
    },
  })

  const regenerateCodeMutation = useMutation({
    mutationFn: () => profileApi.regenerateFriendCode(),
    onSuccess: (res) => {
      queryClient.setQueryData(['auth', 'me'], (old: typeof session) =>
        old ? { ...old, user: { ...old.user, friendCode: res.friendCode } } : old,
      )
      pushToast('success', res.message)
    },
  })

  const changePasswordMutation = useMutation({
    mutationFn: () =>
      profileApi.changePassword({ currentPassword, newPassword, confirmPassword }),
    onSuccess: (res) => {
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
      void queryClient.invalidateQueries({ queryKey: ['profile', 'sessions'] })
      pushToast('success', res.message)
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal mengubah kata sandi'),
  })

  const revokeSessionMutation = useMutation({
    mutationFn: (sid: string) => profileApi.revokeSession(sid),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['profile', 'sessions'] })
      pushToast('info', 'Sesi perangkat dicabut')
    },
  })

  const revokeOthersMutation = useMutation({
    mutationFn: () => profileApi.revokeOtherSessions(),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['profile', 'sessions'] })
      pushToast('info', 'Semua sesi perangkat lain telah dikeluarkan')
    },
  })

  const deleteAccountMutation = useMutation({
    mutationFn: () => profileApi.deleteAccount(deletePassword),
    onSuccess: () => {
      e2eeEngine.clearMemoryCache()
      queryClient.clear()
      pushToast('info', 'Akun berhasil dinonaktifkan')
      navigate('/login', { replace: true })
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal menonaktifkan akun'),
  })

  const handleAvatarChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    if (file) {
      avatarUploadMutation.mutate(file)
      e.target.value = ''
    }
  }

  const handleCreateBackup = async (e: FormEvent) => {
    e.preventDefault()
    if (backupPass !== backupConfirm) {
      pushToast('error', 'Konfirmasi passphrase tidak cocok')
      return
    }
    setE2eeBusy(true)
    try {
      await e2eeEngine.createKeyBackup(backupPass)
      setBackupPass('')
      setBackupConfirm('')
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      pushToast('success', 'Cadangan kunci E2EE berhasil disimpan terenkripsi di server')
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal membuat cadangan kunci')
    } finally {
      setE2eeBusy(false)
    }
  }

  const handleRestoreBackup = async (e: FormEvent) => {
    e.preventDefault()
    setE2eeBusy(true)
    try {
      await e2eeEngine.restoreKeyBackup(restorePass)
      setRestorePass('')
      pushToast('success', 'Kunci E2EE berhasil dipulihkan di perangkat ini')
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memulihkan kunci')
    } finally {
      setE2eeBusy(false)
    }
  }

  const handleResetE2EE = async () => {
    setE2eeBusy(true)
    try {
      await e2eeEngine.resetIdentityKey()
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      pushToast('warning', 'Kunci E2EE telah direset. Pesan baru akan terenkripsi dengan kunci baru.')
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal mereset kunci')
    } finally {
      setE2eeBusy(false)
    }
  }

  const fullName = getDisplayName(user.displayName, user.username)

  return (
    <div className="h-full overflow-y-auto bg-base-200/60 p-4 sm:p-6">
      <div className="mx-auto flex max-w-4xl flex-col gap-5 pb-8">
        <h1 className="text-2xl font-bold">Profil & Keamanan Akun</h1>

        {/* Avatar + Identitas */}
        <div className="card border border-base-300 bg-base-100 shadow-xs">
          <div className="card-body gap-5">
            <div className="flex flex-wrap items-center gap-4">
              <Avatar name={fullName} src={user.avatarUrl} size="xl" />
              <div className="flex flex-col gap-1">
                <h2 className="text-lg font-bold">{fullName}</h2>
                <p className="text-sm text-base-content/65">@{user.username}</p>
                <div className="mt-1 flex flex-wrap gap-2">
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
                    className="btn btn-outline btn-xs gap-1.5"
                  >
                    <Camera className="size-3.5" />
                    Ubah Foto
                  </button>
                  {user.avatarUrl && (
                    <button
                      type="button"
                      onClick={() => avatarDeleteMutation.mutate()}
                      className="btn btn-ghost btn-xs text-error"
                    >
                      Hapus Foto
                    </button>
                  )}
                </div>
              </div>
              <div className="ml-auto flex flex-col items-start gap-1 sm:items-end">
                <span className="text-xs text-base-content/60">Kode Pertemanan</span>
                <div className="flex items-center gap-1.5">
                  <span className="badge badge-neutral badge-lg font-mono">{user.friendCode}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await navigator.clipboard.writeText(user.friendCode)
                      pushToast('success', 'Kode Pertemanan disalin')
                    }}
                    className="btn btn-ghost btn-xs btn-square"
                    title="Salin kode"
                  >
                    <Copy className="size-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={regenerateCodeMutation.isPending}
                    onClick={() => regenerateCodeMutation.mutate()}
                    className="btn btn-ghost btn-xs btn-square"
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
              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-base-content/70">Nama Tampilan</span>
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  maxLength={50}
                  className="input input-bordered w-full"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-base-content/70">Email</span>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  maxLength={100}
                  className="input input-bordered w-full"
                />
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-base-content/70">Status Kehadiran</span>
                <select
                  value={presenceStatus}
                  onChange={(e) => setPresenceStatus(e.target.value as PresenceStatus)}
                  className="select select-bordered w-full"
                >
                  <option value="online">Online</option>
                  <option value="idle">Sedang Tidak Aktif</option>
                  <option value="dnd">Jangan Ganggu</option>
                  <option value="offline">Tampil Offline</option>
                </select>
              </label>

              <label className="flex flex-col gap-1">
                <span className="text-xs font-semibold text-base-content/70">Status Kustom</span>
                <input
                  type="text"
                  value={customStatus}
                  onChange={(e) => setCustomStatus(e.target.value)}
                  maxLength={80}
                  placeholder="Sedang bekerja..."
                  className="input input-bordered w-full"
                />
              </label>

              <label className="flex flex-col gap-1 sm:col-span-2">
                <span className="text-xs font-semibold text-base-content/70">Bio</span>
                <textarea
                  value={bio}
                  onChange={(e) => setBio(e.target.value)}
                  maxLength={200}
                  rows={2}
                  className="textarea textarea-bordered w-full"
                />
              </label>

              <div className="sm:col-span-2">
                <button
                  type="submit"
                  disabled={updateProfileMutation.isPending}
                  className="btn btn-primary btn-sm"
                >
                  Simpan Perubahan Profil
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Enkripsi End-to-End (E2EE) */}
        <div className="card border border-base-300 bg-base-100 shadow-xs">
          <div className="card-body gap-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <ShieldCheck className="size-5 text-success" />
                <h2 className="text-lg font-bold">Keamanan Enkripsi End-to-End (E2EE)</h2>
              </div>
              <span
                className={`badge ${user.hasE2eeBackup ? 'badge-success' : 'badge-warning'} badge-sm`}
              >
                {user.hasE2eeBackup ? 'Cadangan Aktif' : 'Belum Dicadangkan'}
              </span>
            </div>
            <p className="text-xs text-base-content/70">
              Kunci privat Anda disimpan di browser ini. Buat cadangan terenkripsi dengan passphrase
              agar bisa memulihkan pesan saat masuk dari perangkat baru.
            </p>

            <div className="grid gap-4 sm:grid-cols-2">
              <form onSubmit={handleCreateBackup} className="flex flex-col gap-2.5 rounded-xl bg-base-200/50 p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <KeyRound className="size-4" />
                  Buat / Perbarui Cadangan Kunci
                </h3>
                <input
                  type="password"
                  value={backupPass}
                  onChange={(e) => setBackupPass(e.target.value)}
                  placeholder="Passphrase baru (min. 8 karakter)"
                  minLength={8}
                  className="input input-bordered input-sm w-full"
                  required
                />
                <input
                  type="password"
                  value={backupConfirm}
                  onChange={(e) => setBackupConfirm(e.target.value)}
                  placeholder="Ulangi passphrase"
                  minLength={8}
                  className="input input-bordered input-sm w-full"
                  required
                />
                <button type="submit" disabled={e2eeBusy} className="btn btn-primary btn-sm">
                  Enkripsi & Simpan Cadangan
                </button>
              </form>

              <form onSubmit={handleRestoreBackup} className="flex flex-col gap-2.5 rounded-xl bg-base-200/50 p-4">
                <h3 className="flex items-center gap-1.5 text-sm font-semibold">
                  <RefreshCw className="size-4" />
                  Pulihkan Kunci dari Cadangan
                </h3>
                <input
                  type="password"
                  value={restorePass}
                  onChange={(e) => setRestorePass(e.target.value)}
                  placeholder="Masukkan passphrase cadangan"
                  className="input input-bordered input-sm w-full"
                  required
                />
                <div className="mt-auto flex flex-wrap gap-2">
                  <button type="submit" disabled={e2eeBusy} className="btn btn-outline btn-sm">
                    Pulihkan Kunci
                  </button>
                  <button
                    type="button"
                    disabled={e2eeBusy}
                    onClick={handleResetE2EE}
                    className="btn btn-ghost btn-sm text-error"
                  >
                    Reset Kunci Baru
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>

        {/* Ubah Kata Sandi */}
        <div className="card border border-base-300 bg-base-100 shadow-xs">
          <div className="card-body gap-4">
            <div className="flex items-center gap-2">
              <Lock className="size-5 text-primary" />
              <h2 className="text-lg font-bold">Ubah Kata Sandi</h2>
            </div>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                changePasswordMutation.mutate()
              }}
              className="grid gap-3 sm:grid-cols-3"
            >
              <input
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="Kata sandi saat ini"
                className="input input-bordered input-sm w-full"
                required
              />
              <input
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Kata sandi baru (min. 8)"
                minLength={8}
                className="input input-bordered input-sm w-full"
                required
              />
              <input
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Konfirmasi sandi baru"
                minLength={8}
                className="input input-bordered input-sm w-full"
                required
              />
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={changePasswordMutation.isPending}
                  className="btn btn-primary btn-sm"
                >
                  Perbarui Kata Sandi
                </button>
              </div>
            </form>
          </div>
        </div>

        {/* Sesi Perangkat Aktif */}
        <div className="card border border-base-300 bg-base-100 shadow-xs">
          <div className="card-body gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Laptop className="size-5 text-primary" />
                <h2 className="text-lg font-bold">Sesi Perangkat Aktif</h2>
              </div>
              {(sessionsQuery.data?.sessions.length ?? 0) > 1 && (
                <button
                  type="button"
                  onClick={() => revokeOthersMutation.mutate()}
                  className="btn btn-outline btn-error btn-xs"
                >
                  Keluarkan Semua Perangkat Lain
                </button>
              )}
            </div>

            <div className="divide-y divide-base-200">
              {sessionsQuery.data?.sessions.map((s) => (
                <div key={s.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium">
                      {s.userAgent || 'Perangkat tidak dikenal'}{' '}
                      {s.isCurrent && <span className="badge badge-primary badge-xs ml-1">Sesi Ini</span>}
                    </p>
                    <p className="text-xs text-base-content/60">
                      IP: {s.ipAddress || '-'} · Aktif {formatRoomTime(s.lastActiveAt)}
                    </p>
                  </div>
                  {!s.isCurrent && (
                    <button
                      type="button"
                      onClick={() => revokeSessionMutation.mutate(s.id)}
                      className="btn btn-ghost btn-xs text-error"
                    >
                      Cabut
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Zona Bahaya: Nonaktifkan Akun */}
        <div className="card border border-error/30 bg-base-100 shadow-xs">
          <div className="card-body gap-3">
            <div className="flex items-center gap-2 text-error">
              <Trash2 className="size-5" />
              <h2 className="text-lg font-bold">Nonaktifkan Akun</h2>
            </div>
            <p className="text-xs text-base-content/70">
              Menonaktifkan akun akan mengeluarkan seluruh perangkat dan menyembunyikan profil Anda
              dari pencarian pengguna lain.
            </p>
            <form
              onSubmit={(e) => {
                e.preventDefault()
                deleteAccountMutation.mutate()
              }}
              className="flex flex-wrap gap-2"
            >
              <input
                type="password"
                value={deletePassword}
                onChange={(e) => setDeletePassword(e.target.value)}
                placeholder="Masukkan kata sandi untuk konfirmasi"
                className="input input-bordered input-sm w-64"
                required
              />
              <button
                type="submit"
                disabled={deleteAccountMutation.isPending}
                className="btn btn-error btn-sm"
              >
                Nonaktifkan Akun
              </button>
            </form>
          </div>
        </div>
      </div>
    </div>
  )
}
