import { useQueryClient } from '@tanstack/react-query'
import {
  Check,
  Copy,
  Download,
  KeyRound,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react'
import { type FormEvent, useEffect, useState } from 'react'
import { useAuthSession } from '../../../app/authQuery'
import { type E2EEState, e2eeEngine } from '../../../lib/crypto/e2ee'
import {
  downloadRecoveryKitFile,
  generateRecoveryKey,
} from '../../../lib/crypto/recoveryKey'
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

type BackupMode = 'recovery-key' | 'passphrase'

export function E2EEBackupPrompt({ userId, hasE2eeBackup }: E2EEBackupPromptProps) {
  const queryClient = useQueryClient()
  const { data: session } = useAuthSession()
  const pushToast = useUiStore((s) => s.pushToast)

  const [status, setStatus] = useState<E2EEState>(e2eeEngine.getStatus())
  const [dismissed, setDismissed] = useState(() => isBackupPromptDismissed(userId))
  const [expanded, setExpanded] = useState(() => consumeJustRegisteredFlag())
  const [mode, setMode] = useState<BackupMode>('recovery-key')

  const [recoveryKey, setRecoveryKey] = useState(() => generateRecoveryKey())
  const [copied, setCopied] = useState(false)
  const [savedConfirmed, setSavedConfirmed] = useState(false)

  const [passphrase, setPassphrase] = useState('')
  const [confirmPassphrase, setConfirmPassphrase] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    return e2eeEngine.subscribeStatus(setStatus)
  }, [])

  if (hasE2eeBackup || dismissed || status !== 'ready') {
    return null
  }

  const username = session?.user?.username

  const handleDismiss = () => {
    setDismissed(true)
    dismissBackupPrompt(userId)
    pushToast(
      'info',
      'Pengingat cadangan E2EE disembunyikan selama 3 hari. Anda tetap dapat membuatnya di halaman Profil.',
    )
  }

  const handleCopyRecoveryKey = async () => {
    try {
      await navigator.clipboard.writeText(recoveryKey)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
      pushToast('success', 'Kode pemulihan disalin ke clipboard')
    } catch {
      pushToast('error', 'Gagal menyalin ke clipboard, silakan salin secara manual atau unduh file .txt')
    }
  }

  const handleDownloadKit = () => {
    downloadRecoveryKitFile({ username, recoveryKey })
    setSavedConfirmed(true)
    pushToast('success', 'File kode pemulihan (.txt) berhasil diunduh')
  }

  const handleRegenerateKey = () => {
    setRecoveryKey(generateRecoveryKey())
    setCopied(false)
    setSavedConfirmed(false)
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()

    const secret = mode === 'recovery-key' ? recoveryKey : passphrase

    if (mode === 'recovery-key') {
      if (!savedConfirmed) {
        pushToast('error', 'Centang konfirmasi bahwa Anda sudah menyimpan kode pemulihan')
        return
      }
    } else {
      if (passphrase.length < 8) {
        pushToast('error', 'Passphrase cadangan minimal 8 karakter')
        return
      }
      if (passphrase !== confirmPassphrase) {
        pushToast('error', 'Konfirmasi passphrase tidak cocok')
        return
      }
    }

    setSaving(true)
    try {
      await e2eeEngine.createKeyBackup(secret)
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
                Simpan kode pemulihan (.txt) atau passphrase agar riwayat pesan terenkripsi tetap
                bisa dipulihkan saat login di perangkat baru atau membersihkan browser.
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
              title="Sembunyikan selama 3 hari"
            >
              <X className="size-3.5" />
              Ingatkan 3 hari lagi
            </button>
          </div>
        </div>

        {expanded && (
          <form
            onSubmit={handleSubmit}
            className="animate-fade-up flex flex-col gap-3 rounded-2xl border border-base-300/80 bg-base-100/95 p-3.5 shadow-2xs"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setMode('recovery-key')}
                className={`btn btn-xs rounded-lg ${
                  mode === 'recovery-key' ? 'btn-primary' : 'btn-ghost text-base-content/70'
                }`}
              >
                Kode Pemulihan (.txt) — Disarankan
              </button>
              <button
                type="button"
                onClick={() => setMode('passphrase')}
                className={`btn btn-xs rounded-lg ${
                  mode === 'passphrase' ? 'btn-primary' : 'btn-ghost text-base-content/70'
                }`}
              >
                Passphrase Manual
              </button>
            </div>

            {mode === 'recovery-key' ? (
              <div className="flex flex-col gap-2.5">
                <div className="flex flex-wrap items-center gap-2 rounded-xl border border-base-300 bg-base-200/60 px-3 py-2">
                  <code className="grow font-mono text-xs font-bold tracking-wider text-base-content select-all sm:text-sm">
                    {recoveryKey}
                  </code>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={handleCopyRecoveryKey}
                      className="btn btn-ghost btn-xs gap-1 rounded-lg"
                      title="Salin kode pemulihan"
                    >
                      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                      {copied ? 'Disalin' : 'Salin'}
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadKit}
                      className="btn btn-outline btn-xs gap-1 rounded-lg"
                      title="Unduh sebagai file .txt"
                    >
                      <Download className="size-3.5" />
                      Unduh .txt
                    </button>
                    <button
                      type="button"
                      onClick={handleRegenerateKey}
                      className="btn btn-ghost btn-xs btn-square rounded-lg"
                      title="Buat kode acak baru"
                      aria-label="Buat kode acak baru"
                    >
                      <RefreshCw className="size-3.5" />
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="flex cursor-pointer items-center gap-2 text-xs text-base-content/80">
                    <input
                      type="checkbox"
                      checked={savedConfirmed}
                      onChange={(e) => setSavedConfirmed(e.target.checked)}
                      className="checkbox checkbox-primary checkbox-xs rounded"
                    />
                    <span>Saya sudah menyalin atau mengunduh file kode pemulihan ini.</span>
                  </label>

                  <button
                    type="submit"
                    disabled={saving || !savedConfirmed}
                    className="btn btn-primary btn-sm h-9 gap-1.5 rounded-xl border-0 bg-linear-to-r from-primary to-secondary px-4 shadow-xs"
                  >
                    {saving ? (
                      <span className="loading loading-spinner loading-xs" />
                    ) : (
                      <>
                        <KeyRound className="size-3.5" />
                        Aktifkan Cadangan
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center gap-2">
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
              </div>
            )}
          </form>
        )}
      </div>
    </div>
  )
}
