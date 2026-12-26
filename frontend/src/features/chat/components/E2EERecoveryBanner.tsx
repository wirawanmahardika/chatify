import { KeyRound, RefreshCw, ShieldAlert } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { e2eeEngine, type E2EEState } from '../../../lib/crypto/e2ee'
import { useUiStore } from '../../../shared/stores/uiStore'

export function E2EERecoveryBanner({ onRestored }: { onRestored?: () => void }) {
  const [status, setStatus] = useState<E2EEState>(e2eeEngine.getStatus())
  const [passphrase, setPassphrase] = useState('')
  const [loading, setLoading] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const pushToast = useUiStore((s) => s.pushToast)

  useEffect(() => {
    return e2eeEngine.subscribeStatus(setStatus)
  }, [])

  if (status !== 'needs_restore' && status !== 'needs_device_choice') {
    return null
  }

  const handleRestore = async (e: FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      await e2eeEngine.restoreKeyBackup(passphrase)
      setPassphrase('')
      pushToast('success', 'Kunci E2EE berhasil dipulihkan di perangkat ini')
      onRestored?.()
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memulihkan kunci E2EE')
    } finally {
      setLoading(false)
    }
  }

  const handleReset = async () => {
    setLoading(true)
    try {
      await e2eeEngine.resetIdentityKey()
      setConfirmReset(false)
      pushToast('warning', 'Kunci E2EE baru telah dibuat. Pesan baru akan terenkripsi penuh.')
      onRestored?.()
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal mereset kunci E2EE')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="border-b border-warning/30 bg-warning/10 px-4 py-3 text-sm">
      <div className="mx-auto flex max-w-4xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5">
          <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" />
          <div>
            <p className="font-semibold text-base-content">
              {status === 'needs_restore'
                ? 'Pulihkan Kunci Enkripsi E2EE Anda'
                : 'Kunci E2EE Terdaftar di Perangkat Lain'}
            </p>
            <p className="text-xs text-base-content/75">
              {status === 'needs_restore'
                ? 'Masukkan passphrase cadangan untuk membuka riwayat pesan terenkripsi di perangkat ini.'
                : 'Akun ini belum memiliki cadangan kunci di server. Anda dapat mereset kunci untuk memulai enkripsi baru di perangkat ini (pesan lama tidak akan terbaca).'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status === 'needs_restore' && (
            <form onSubmit={handleRestore} className="flex items-center gap-2">
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Passphrase cadangan"
                className="input input-bordered input-sm w-44"
                required
              />
              <button type="submit" disabled={loading} className="btn btn-primary btn-sm">
                <KeyRound className="size-3.5" />
                Pulihkan
              </button>
            </form>
          )}

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="btn btn-ghost btn-sm text-error"
            >
              <RefreshCw className="size-3.5" />
              Reset Kunci
            </button>
          ) : (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={loading}
                onClick={handleReset}
                className="btn btn-error btn-sm"
              >
                Konfirmasi Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="btn btn-ghost btn-sm"
              >
                Batal
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
