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
import { clearAllLocalData } from '../../lib/db'
import type { AuthUser, PresenceStatus } from '../../lib/types'
import { wsClient } from '../../lib/ws'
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
  const clearSessionState = useUiStore((s) => s.clearSessionState)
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
  const [confirmResetE2EE, setConfirmResetE2EE] = useState(false)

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
    onSuccess: async () => {
      wsClient.disconnect()
      e2eeEngine.clearMemoryCache()
      await clearAllLocalData()
      clearSessionState()
      queryClient.setQueryData(['auth', 'me'], null)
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
      setConfirmResetE2EE(false)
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
    <div className="h-full overflow-y-auto bg-base-200 p-4 sm:p-6 lg:p-8">
      <div className="mx-auto flex max-w-4xl flex-col gap-5 pb-10">
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">
            Profil & Keamanan Akun
          </h1>
          <p className="mt-1 text-sm text-base-content/60">
            Kelola identitas publik, cadangan enkripsi E2EE, dan perangkat yang terhubung.
          </p>
        </div>

        {/* Kartu Identitas + Sampul */}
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

        {/* Enkripsi End-to-End (E2EE) */}
        <div className="rounded-3xl border border-base-300/80 bg-base-100 p-5 shadow-xs sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-success/12 text-success">
                <ShieldCheck className="size-5" />
              </span>
              <div>
                <h2 className="text-base font-bold sm:text-lg">
                  Keamanan Enkripsi End-to-End (E2EE)
                </h2>
                <p className="text-xs text-base-content/60">
                  Kunci privat disimpan di browser Anda dan dapat dicadangkan terenkripsi.
                </p>
              </div>
            </div>
            <span
              className={`badge badge-soft font-semibold ${
                user.hasE2eeBackup ? 'badge-success' : 'badge-warning'
              }`}
            >
              {user.hasE2eeBackup ? 'Cadangan Aktif' : 'Belum Dicadangkan'}
            </span>
          </div>

          <div className="mt-5 grid gap-4 sm:grid-cols-2">
            <form
              onSubmit={handleCreateBackup}
              className="flex flex-col gap-3 rounded-2xl border border-base-300/75 bg-base-200/45 p-4"
            >
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <KeyRound className="size-4 text-primary" />
                Buat / Perbarui Cadangan Kunci
              </h3>
              <input
                type="password"
                value={backupPass}
                onChange={(e) => setBackupPass(e.target.value)}
                placeholder="Passphrase baru (min. 8 karakter)"
                minLength={8}
                className="input input-bordered input-sm h-10 w-full rounded-xl bg-base-100"
                required
              />
              <input
                type="password"
                value={backupConfirm}
                onChange={(e) => setBackupConfirm(e.target.value)}
                placeholder="Ulangi passphrase"
                minLength={8}
                className="input input-bordered input-sm h-10 w-full rounded-xl bg-base-100"
                required
              />
              <button
                type="submit"
                disabled={e2eeBusy}
                className="btn btn-primary btn-sm mt-auto rounded-xl border-0 bg-linear-to-r from-primary to-secondary"
              >
                Enkripsi & Simpan Cadangan
              </button>
            </form>

            <form
              onSubmit={handleRestoreBackup}
              className="flex flex-col gap-3 rounded-2xl border border-base-300/75 bg-base-200/45 p-4"
            >
              <h3 className="flex items-center gap-2 text-sm font-bold">
                <RefreshCw className="size-4 text-secondary" />
                Pulihkan Kunci dari Cadangan
              </h3>
              <input
                type="password"
                value={restorePass}
                onChange={(e) => setRestorePass(e.target.value)}
                placeholder="Masukkan passphrase cadangan"
                className="input input-bordered input-sm h-10 w-full rounded-xl bg-base-100"
                required
              />
              <div className="mt-auto flex flex-col gap-2 pt-2">
                <div className="flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={e2eeBusy}
                    className="btn btn-outline btn-sm rounded-xl"
                  >
                    Pulihkan Kunci
                  </button>
                  {!confirmResetE2EE && (
                    <button
                      type="button"
                      disabled={e2eeBusy}
                      onClick={() => setConfirmResetE2EE(true)}
                      className="btn btn-ghost btn-sm rounded-xl text-error hover:bg-error/10"
                    >
                      Reset Kunci Baru
                    </button>
                  )}
                </div>

                {confirmResetE2EE && (
                  <div className="rounded-xl border border-error/30 bg-error/10 p-3 text-xs">
                    <p className="font-semibold text-error">
                      Yakin mereset kunci E2EE? Riwayat pesan lama yang terenkripsi tidak akan bisa
                      dibaca lagi tanpa cadangan kunci lama.
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={e2eeBusy}
                        onClick={handleResetE2EE}
                        className="btn btn-error btn-xs rounded-lg"
                      >
                        Ya, Reset Kunci
                      </button>
                      <button
                        type="button"
                        disabled={e2eeBusy}
                        onClick={() => setConfirmResetE2EE(false)}
                        className="btn btn-ghost btn-xs rounded-lg"
                      >
                        Batal
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </form>
          </div>
        </div>

        {/* Ubah Kata Sandi */}
        <div className="rounded-3xl border border-base-300/80 bg-base-100 p-5 shadow-xs sm:p-6">
          <div className="mb-4 flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-2xl bg-primary/12 text-primary">
              <Lock className="size-5" />
            </span>
            <div>
              <h2 className="text-base font-bold sm:text-lg">Ubah Kata Sandi</h2>
              <p className="text-xs text-base-content/60">
                Mengubah sandi akan mengeluarkan sesi aktif di perangkat lain.
              </p>
            </div>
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
              className="input input-bordered input-sm h-10 w-full rounded-xl bg-base-200/45 focus:bg-base-100"
              required
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Kata sandi baru (min. 8)"
              minLength={8}
              className="input input-bordered input-sm h-10 w-full rounded-xl bg-base-200/45 focus:bg-base-100"
              required
            />
            <input
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Konfirmasi sandi baru"
              minLength={8}
              className="input input-bordered input-sm h-10 w-full rounded-xl bg-base-200/45 focus:bg-base-100"
              required
            />
            <div className="sm:col-span-3">
              <button
                type="submit"
                disabled={changePasswordMutation.isPending}
                className="btn btn-primary btn-sm rounded-xl border-0 bg-linear-to-r from-primary to-secondary px-5"
              >
                Perbarui Kata Sandi
              </button>
            </div>
          </form>
        </div>

        {/* Sesi Perangkat Aktif */}
        <div className="rounded-3xl border border-base-300/80 bg-base-100 p-5 shadow-xs sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <span className="flex size-10 items-center justify-center rounded-2xl bg-info/12 text-info">
                <Laptop className="size-5" />
              </span>
              <div>
                <h2 className="text-base font-bold sm:text-lg">Sesi Perangkat Aktif</h2>
                <p className="text-xs text-base-content/60">
                  Pantau dan cabut akses dari perangkat yang tidak lagi digunakan.
                </p>
              </div>
            </div>
            {(sessionsQuery.data?.sessions.length ?? 0) > 1 && (
              <button
                type="button"
                onClick={() => revokeOthersMutation.mutate()}
                className="btn btn-outline btn-error btn-xs rounded-xl"
              >
                Keluarkan Semua Perangkat Lain
              </button>
            )}
          </div>

          <div className="space-y-1.5">
            {sessionsQuery.data?.sessions.map((s) => (
              <div
                key={s.id}
                className={`flex items-center justify-between gap-3 rounded-2xl px-3.5 py-3 text-sm ${
                  s.isCurrent
                    ? 'border border-primary/25 bg-primary/8'
                    : 'border border-base-300/60 bg-base-200/40'
                }`}
              >
                <div className="min-w-0">
                  <p className="truncate font-semibold">
                    {s.userAgent || 'Perangkat tidak dikenal'}{' '}
                    {s.isCurrent && (
                      <span className="badge badge-primary badge-xs ml-1.5 font-semibold">
                        Sesi Ini
                      </span>
                    )}
                  </p>
                  <p className="mt-0.5 text-xs text-base-content/60">
                    IP: <span className="font-mono">{s.ipAddress || '-'}</span> · Aktif{' '}
                    {formatRoomTime(s.lastActiveAt)}
                  </p>
                </div>
                {!s.isCurrent && (
                  <button
                    type="button"
                    onClick={() => revokeSessionMutation.mutate(s.id)}
                    className="btn btn-ghost btn-xs rounded-xl text-error hover:bg-error/10"
                  >
                    Cabut
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* Zona Bahaya: Nonaktifkan Akun */}
        <div className="rounded-3xl border border-error/30 bg-error/5 p-5 shadow-xs sm:p-6">
          <div className="mb-3 flex items-center gap-3 text-error">
            <span className="flex size-10 items-center justify-center rounded-2xl bg-error/15">
              <Trash2 className="size-5" />
            </span>
            <div>
              <h2 className="text-base font-bold sm:text-lg">Nonaktifkan Akun</h2>
              <p className="text-xs text-base-content/65">
                Menonaktifkan akun akan mengeluarkan seluruh perangkat dan menyembunyikan profil
                Anda.
              </p>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault()
              deleteAccountMutation.mutate()
            }}
            className="flex flex-wrap gap-2.5"
          >
            <input
              type="password"
              value={deletePassword}
              onChange={(e) => setDeletePassword(e.target.value)}
              placeholder="Masukkan kata sandi untuk konfirmasi"
              className="input input-bordered input-sm h-10 w-64 rounded-xl bg-base-100"
              required
            />
            <button
              type="submit"
              disabled={deleteAccountMutation.isPending}
              className="btn btn-error btn-sm h-10 rounded-xl px-4"
            >
              Nonaktifkan Akun
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}
