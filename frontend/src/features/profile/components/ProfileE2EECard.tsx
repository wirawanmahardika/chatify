import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, RefreshCw, ShieldCheck } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { e2eeEngine } from '../../../lib/crypto/e2ee'
import { useUiStore } from '../../../shared/stores/uiStore'

export function ProfileE2EECard({ hasE2eeBackup }: { hasE2eeBackup: boolean }) {
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)

  const [backupPass, setBackupPass] = useState('')
  const [backupConfirm, setBackupConfirm] = useState('')
  const [restorePass, setRestorePass] = useState('')
  const [e2eeBusy, setE2eeBusy] = useState(false)
  const [confirmResetE2EE, setConfirmResetE2EE] = useState(false)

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

  return (
    <div className="rounded-3xl border border-base-300/80 bg-base-100 p-5 shadow-xs sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <span className="flex size-10 items-center justify-center rounded-2xl bg-success/12 text-success">
            <ShieldCheck className="size-5" />
          </span>
          <div>
            <h2 className="text-base font-bold sm:text-lg">Keamanan Enkripsi End-to-End (E2EE)</h2>
            <p className="text-xs text-base-content/60">
              Kunci privat disimpan di browser Anda dan dapat dicadangkan terenkripsi.
            </p>
          </div>
        </div>
        <span
          className={`badge badge-soft font-semibold ${
            hasE2eeBackup ? 'badge-success' : 'badge-warning'
          }`}
        >
          {hasE2eeBackup ? 'Cadangan Aktif' : 'Belum Dicadangkan'}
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
  )
}
