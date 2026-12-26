import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Laptop, Lock, Trash2 } from 'lucide-react'
import { useState } from 'react'
import { useNavigate } from 'react-router'
import { ApiError, profileApi } from '../../../lib/api'
import { e2eeEngine } from '../../../lib/crypto/e2ee'
import { clearAllLocalData } from '../../../lib/db'
import { wsClient } from '../../../lib/ws'
import { useUiStore } from '../../../shared/stores/uiStore'
import { formatRoomTime } from '../../../shared/utils/format'

export function ProfileSecurityCards() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)
  const clearSessionState = useUiStore((s) => s.clearSessionState)

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [deletePassword, setDeletePassword] = useState('')

  const sessionsQuery = useQuery({
    queryKey: ['profile', 'sessions'],
    queryFn: () => profileApi.listSessions(),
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
    onError: (err) =>
      pushToast('error', err instanceof ApiError ? err.message : 'Gagal mengubah kata sandi'),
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
    onError: (err) =>
      pushToast('error', err instanceof ApiError ? err.message : 'Gagal menonaktifkan akun'),
  })

  return (
    <>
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
    </>
  )
}
