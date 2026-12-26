import { KeyRound, LogOut, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { useEffect, useState } from 'react'

interface LogoutModalProps {
  hasE2eeBackup: boolean
  isPending: boolean
  onClose: () => void
  onSetupBackup: () => void
  onConfirmLogout: (keepLocalKey: boolean) => void
}

export function LogoutModal({
  hasE2eeBackup,
  isPending,
  onClose,
  onSetupBackup,
  onConfirmLogout,
}: LogoutModalProps) {
  const [keepLocalKey, setKeepLocalKey] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !isPending) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isPending, onClose])

  return (
    <div
      className="modal modal-open z-50 bg-black/50 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="logout-modal-title"
      onClick={() => {
        if (!isPending) onClose()
      }}
    >
      <div
        className="modal-box max-w-md rounded-3xl border border-base-300/80 bg-base-100 p-6 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-error/12 text-error">
              <LogOut className="size-5" />
            </span>
            <div>
              <h3 id="logout-modal-title" className="text-base font-bold text-base-content">
                Keluar dari Chatify?
              </h3>
              <p className="text-xs text-base-content/60">
                Pilih apakah kunci enkripsi tetap disimpan di browser ini.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            aria-label="Tutup"
            className="btn btn-ghost btn-sm btn-circle text-base-content/60"
          >
            <X className="size-4" />
          </button>
        </div>

        {/* Peringatan jika belum punya cadangan E2EE dan kunci lokal akan dihapus */}
        {!hasE2eeBackup && !keepLocalKey && (
          <div className="mt-4 rounded-2xl border border-warning/40 bg-warning/10 p-3.5 text-xs">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 size-4.5 shrink-0 text-warning" />
              <div className="space-y-2">
                <p className="font-bold text-base-content">
                  Anda belum memiliki cadangan kunci E2EE
                </p>
                <p className="leading-relaxed text-base-content/75">
                  Jika Anda keluar dan menghapus kunci lokal tanpa cadangan, Anda tidak akan bisa
                  membaca riwayat pesan terenkripsi lagi setelah login kembali.
                </p>
                <button
                  type="button"
                  disabled={isPending}
                  onClick={onSetupBackup}
                  className="btn btn-warning btn-xs gap-1.5 rounded-lg font-semibold"
                >
                  <KeyRound className="size-3.5" />
                  Buat Cadangan Dulu
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Opsi pertahankan kunci di perangkat pribadi */}
        <label className="mt-4 flex cursor-pointer items-start gap-3 rounded-2xl border border-base-300/80 bg-base-200/45 p-3.5 transition hover:bg-base-200/75">
          <input
            type="checkbox"
            checked={keepLocalKey}
            disabled={isPending}
            onChange={(e) => setKeepLocalKey(e.target.checked)}
            className="checkbox checkbox-primary checkbox-sm mt-0.5 shrink-0 rounded-md"
          />
          <div className="text-xs">
            <p className="font-semibold text-base-content">
              Pertahankan kunci enkripsi di perangkat ini
            </p>
            <p className="mt-0.5 leading-relaxed text-base-content/65">
              Hanya aktifkan di perangkat pribadi. Cache pesan tetap dibersihkan, namun saat Anda
              login kembali di browser ini riwayat pesan langsung terbuka tanpa perlu pemulihan.
            </p>
          </div>
        </label>

        {keepLocalKey && (
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-success/10 px-3 py-2 text-xs text-success">
            <ShieldCheck className="size-4 shrink-0" />
            <span>Kunci lokal tetap aman untuk akun ini dan otomatis terhapus jika akun lain login.</span>
          </div>
        )}

        <div className="modal-action mt-5 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={isPending}
            onClick={onClose}
            className="btn btn-ghost btn-sm rounded-xl"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={() => onConfirmLogout(keepLocalKey)}
            className="btn btn-error btn-sm gap-1.5 rounded-xl px-4"
          >
            {isPending ? (
              <span className="loading loading-spinner loading-xs" />
            ) : (
              <LogOut className="size-3.5" />
            )}
            {keepLocalKey ? 'Keluar (Simpan Kunci)' : 'Keluar & Hapus Kunci'}
          </button>
        </div>
      </div>
    </div>
  )
}
