import { KeyRound, RefreshCw, ShieldAlert, Upload } from 'lucide-react'
import { type ChangeEvent, type FormEvent, useEffect, useRef, useState } from 'react'
import { e2eeEngine, type E2EEState } from '../../../lib/crypto/e2ee'
import { parseRecoveryKitText } from '../../../lib/crypto/recoveryKey'
import { useUiStore } from '../../../shared/stores/uiStore'

export function E2EERecoveryBanner({ onRestored }: { onRestored?: () => void }) {
  const [status, setStatus] = useState<E2EEState>(e2eeEngine.getStatus())
  const [passphrase, setPassphrase] = useState('')
  const [loading, setLoading] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)
  const fileInputRef = useRef<HTMLInputElement>(null)
  const pushToast = useUiStore((s) => s.pushToast)

  useEffect(() => {
    return e2eeEngine.subscribeStatus(setStatus)
  }, [])

  if (status !== 'needs_restore' && status !== 'needs_device_choice') {
    return null
  }

  const restoreWithSecret = async (secret: string) => {
    setLoading(true)
    try {
      await e2eeEngine.restoreKeyBackup(secret)
      setPassphrase('')
      pushToast('success', 'Kunci E2EE berhasil dipulihkan di perangkat ini')
      onRestored?.()
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal memulihkan kunci E2EE')
    } finally {
      setLoading(false)
    }
  }

  const handleRestore = async (e: FormEvent) => {
    e.preventDefault()
    await restoreWithSecret(passphrase)
  }

  const handleFileUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return

    try {
      const content = await file.text()
      const parsedKey = parseRecoveryKitText(content)
      if (!parsedKey) {
        pushToast('error', 'Kode pemulihan tidak ditemukan di dalam file .txt tersebut')
        return
      }
      setPassphrase(parsedKey)
      await restoreWithSecret(parsedKey)
    } catch {
      pushToast('error', 'Gagal membaca file kode pemulihan')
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
    <div className="border-b border-warning/30 bg-linear-to-r from-warning/14 via-warning/8 to-base-100 px-4 py-3 text-sm backdrop-blur-xs">
      <div className="mx-auto flex max-w-5xl flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-warning/20 text-warning">
            <ShieldAlert className="size-4.5" />
          </span>
          <div>
            <p className="font-bold text-base-content">
              {status === 'needs_restore'
                ? 'Pulihkan Kunci Enkripsi E2EE Anda'
                : 'Kunci E2EE Terdaftar di Perangkat Lain'}
            </p>
            <p className="mt-0.5 text-xs leading-relaxed text-base-content/75">
              {status === 'needs_restore'
                ? 'Masukkan passphrase, kode pemulihan, atau unggah file .txt cadangan untuk membuka riwayat pesan terenkripsi di perangkat ini.'
                : 'Akun ini belum memiliki cadangan kunci di server. Anda dapat mereset kunci untuk memulai enkripsi baru di perangkat ini (pesan lama tidak akan terbaca).'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {status === 'needs_restore' && (
            <form onSubmit={handleRestore} className="flex flex-wrap items-center gap-2">
              <input
                type="password"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Passphrase / kode pemulihan"
                className="input input-bordered input-sm w-48 rounded-xl bg-base-100"
                required
              />
              <button
                type="submit"
                disabled={loading}
                className="btn btn-primary btn-sm gap-1.5 rounded-xl border-0 bg-linear-to-r from-primary to-secondary shadow-xs"
              >
                <KeyRound className="size-3.5" />
                Pulihkan
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept=".txt,text/plain"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                disabled={loading}
                onClick={() => fileInputRef.current?.click()}
                className="btn btn-outline btn-sm gap-1.5 rounded-xl"
                title="Unggah file kode pemulihan (.txt)"
              >
                <Upload className="size-3.5" />
                Unggah .txt
              </button>
            </form>
          )}

          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="btn btn-ghost btn-sm gap-1.5 rounded-xl text-error hover:bg-error/10"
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
                className="btn btn-error btn-sm rounded-xl"
              >
                Konfirmasi Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="btn btn-ghost btn-sm rounded-xl"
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
