import { AlertCircle, CheckCircle2, Info, TriangleAlert, X } from 'lucide-react'
import { useUiStore } from '../stores/uiStore'

export function ToastContainer() {
  const toasts = useUiStore((s) => s.toasts)
  const dismissToast = useUiStore((s) => s.dismissToast)

  if (toasts.length === 0) return null

  return (
    <div className="toast toast-end toast-bottom z-50 gap-2.5 p-4">
      {toasts.map((toast) => {
        const iconStyle =
          toast.type === 'success'
            ? 'bg-success/15 text-success'
            : toast.type === 'error'
              ? 'bg-error/15 text-error'
              : toast.type === 'warning'
                ? 'bg-warning/20 text-warning'
                : 'bg-info/15 text-info'

        const borderAccent =
          toast.type === 'success'
            ? 'border-success/30'
            : toast.type === 'error'
              ? 'border-error/30'
              : toast.type === 'warning'
                ? 'border-warning/35'
                : 'border-info/30'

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
            role="status"
            className={`animate-toast-in flex max-w-sm items-center gap-3 rounded-2xl border ${borderAccent} bg-base-100/95 px-3.5 py-3 text-sm text-base-content shadow-xl backdrop-blur-md`}
          >
            <span className={`flex size-8 shrink-0 items-center justify-center rounded-xl ${iconStyle}`}>
              <Icon className="size-4" />
            </span>
            <span className="grow font-medium leading-snug wrap-break-word">{toast.message}</span>
            <button
              type="button"
              onClick={() => dismissToast(toast.id)}
              className="btn btn-ghost btn-xs btn-circle shrink-0 text-base-content/50 hover:text-base-content"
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
