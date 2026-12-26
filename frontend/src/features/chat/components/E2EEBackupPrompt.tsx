import { useQueryClient } from '@tanstack/react-query'
import { KeyRound, ShieldCheck, X } from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { type E2EEState, e2eeEngine } from '../../../lib/crypto/e2ee'
import type { AuthSessionResponse } from '../../../lib/types'
import { useUiStore } from '../../../shared/stores/uiStore'
import {
  clearJustRegisteredFlag,
  consumeJustRegisteredFlag,
  dismissBackupPrompt,
  isBackupPromptDismissed,
} from '../utils/e2eeBackupPrompt'

interface E2EEBackupPromptProps {
  userId: string
  hasE2eeBackup: boolean
}

export function E2EEBackupPrompt({ userId, hasE2eeBackup }: E2EEBackupPromptProps) {
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)

  const [status, setStatus] = useState<E2EEState>(e2eeEngine.getStatus())
  const [dismissed, setDismissed] = useState(() => isBackupPromptDismissed(userId))
  const [expanded, setExpanded] = useState(() => consumeJustRegisteredFlag())
  const [passphrase, setPassphrase] = useState('')
  const [confirmPassphrase, setConfirmPassphrase] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    return e2eeEngine.subscribeStatus(setStatus)
  }, [])

  if (hasE2eeBackup || dismissed || status !== 'ready') {
    return null
  }

  const handleDismiss = () => {
    setDismissed(true)
    dismissBackupPrompt(userId)
    pushToast('info', 'Anda dapat membuat cadangan kunci E2EE kapan saja di halaman Profil.')
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (passphrase.length < 8) {
      pushToast('error', 'Passphrase cadangan minimal 8 karakter')
      return
    }
    if (passphrase !== confirmPassphrase) {
      pushToast('error', 'Konfirmasi passphrase tidak cocok')
      return
    }

    setSaving(true)
    try {
      await e2eeEngine.createKeyBackup(passphrase)
      setPassphrase('')
      setConfirmPassphrase('')
      clearJustRegisteredFlag()
      queryClient.setQueryData<AuthSessionResponse | null>(['auth', 'me'], (old) =>
        old ? { ...old, user: { ...old.user, hasE2eeBackup: true } } : old,
      )
      void queryClient.invalidateQueries({ queryKey: ['auth', 'me'] })
      pushToast('success', 'Cadangan kunci E2EE berhasil dibuat dan disimpan terenkripsi')
    } catch (err) {
      pushToast('error', err instanceof Error ? err.message : 'Gagal membuat cadangan kunci E2EE')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="border-b border-primary/25 bg-linear-to-r from-primary/10 via-secondary/8 to-base-100 px-4 py-3 text-sm backdrop-blur-xs">
      <div className="mx-auto flex max-w-5xl flex-col gap-3">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <ShieldCheck className="size-4.5" />
            </span>
            <div>
              <p className="font-bold text-base-content">Amankan Cadangan Kunci E2EE Anda</p>
              <p className="mt-0.5 text-xs leading-relaxed text-base-content/75">
                Buat passphrase cadangan agar riwayat pesan terenkripsi tetap bisa dipulihkan saat
                Anda login di perangkat baru atau membersihkan browser.
              </p>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            {!expanded && (
              <button
                type="button"
                onClick={() => setExpanded(true)}
                className="btn btn-primary btn-sm gap-1.5 rounded-xl border-0 bg-linear-to-r from-primary to-secondary shadow-xs"
              >
                <KeyRound className="size-3.5" />
                Buat Cadangan
              </button>
            )}
            <button
              type="button"
              onClick={handleDismiss}
              className="btn btn-ghost btn-sm gap-1 rounded-xl text-base-content/65 hover:bg-base-200"
              title="Ingatkan nanti di halaman Profil"
            >
              <X className="size-3.5" />
              Nanti saja
            </button>
          </div>
        </div>

        {expanded && (
          <form
            onSubmit={handleSubmit}
            className="animate-fade-up flex flex-wrap items-center gap-2 rounded-2xl border border-base-300/80 bg-base-100/90 p-3 shadow-2xs"
          >
            <input
              type="password"
              value={passphrase}
              onChange={(e) => setPassphrase(e.target.value)}
              placeholder="Passphrase cadangan (min. 8 karakter)"
              minLength={8}
              className="input input-bordered input-sm h-9.5 min-w-52 grow rounded-xl bg-base-200/50 focus:bg-base-100"
              required
            />
            <input
              type="password"
              value={confirmPassphrase}
              onChange={(e) => setConfirmPassphrase(e.target.value)}
              placeholder="Ulangi passphrase"
              minLength={8}
              className="input input-bordered input-sm h-9.5 min-w-44 grow rounded-xl bg-base-200/50 focus:bg-base-100"
              required
            />
            <button
              type="submit"
              disabled={saving}
              className="btn btn-primary btn-sm h-9.5 gap-1.5 rounded-xl border-0 bg-linear-to-r from-primary to-secondary px-4 shadow-xs"
            >
              {saving ? (
                <span className="loading loading-spinner loading-xs" />
              ) : (
                <>
                  <KeyRound className="size-3.5" />
                  Simpan Cadangan
                </>
              )}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}
