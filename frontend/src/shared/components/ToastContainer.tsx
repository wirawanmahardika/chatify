import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import { useUiStore } from '../stores/uiStore'

export function ToastContainer() {
  const toasts = useUiStore((s) => s.toasts)
  const dismissToast = useUiStore((s) => s.dismissToast)

  if (toasts.length === 0) return null

  return (
    <div className="toast toast-end toast-bottom z-50 gap-2 p-4">
      {toasts.map((toast) => {
        const alertClass =
          toast.type === 'success'
            ? 'alert-success'
            : toast.type === 'error'
              ? 'alert-error'
              : toast.type === 'warning'
                ? 'alert-warning'
                : 'alert-info'

        const Icon =
          toast.type === 'success'
            ? CheckCircle2
            : toast.type === 'error'
              ? AlertCircle
              : toast.type === 'warning'
                ? TriangleAlert
                : Info

        return (
          <div
            key={toast.id}
            className={`alert ${alertClass} flex max-w-sm items-center gap-2.5 py-2.5 text-sm shadow-lg`}
          >
            <Icon className="size-4 shrink-0" />
            <span className="wrap-break-word">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="btn btn-ghost btn-xs btn-circle ml-auto"
              aria-label="Tutup notifikasi"
            >
              <X className="size-3.5" />
            </button>
          </div>
        )
      })}
    </div>
  )
}
