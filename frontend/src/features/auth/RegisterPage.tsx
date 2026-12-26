import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowRight, AtSign, Eye, EyeOff, Lock, Mail, User } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError, authApi } from '../../lib/api'
import { markJustRegistered } from '../chat/utils/e2eeBackupPrompt'
import { AuthLayout } from './AuthShowcase'

export function RegisterPage() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const [email, setEmail] = useState('')
  const [username, setUsername] = useState('')
  const [displayName, setDisplayName] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const registerMutation = useMutation({
    mutationFn: () =>
      authApi.register({
        email: email.trim(),
        username: username.trim(),
        displayName: displayName.trim() || undefined,
        password,
      }),
    onSuccess: (data) => {
      markJustRegistered()
      queryClient.setQueryData(['auth', 'me'], data)
      navigate('/', { replace: true })
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Gagal mendaftar, silakan coba lagi')
    },
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    if (password.length < 8) {
      setErrorMsg('Kata sandi minimal 8 karakter')
      return
    }
    registerMutation.mutate()
  }

  return (
    <AuthLayout>
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-6">
          <span className="badge badge-secondary badge-soft badge-sm mb-2.5 font-semibold">
            Daftar Gratis
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Buat Akun Chatify</h1>
          <p className="mt-1.5 text-sm text-base-content/65">
            Cukup pakai email dan username — tanpa nomor handphone.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-4 flex items-start gap-2.5 rounded-2xl border border-error/30 bg-error/10 px-3.5 py-3 text-sm text-error">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-base-content/75">Email</span>
            <div className="input input-bordered flex h-11 w-full items-center gap-2.5 rounded-xl bg-base-200/50 transition focus-within:border-primary focus-within:bg-base-100 focus-within:ring-2 focus-within:ring-primary/20">
              <Mail className="size-4 shrink-0 text-base-content/45" />
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="nama@email.com"
                autoComplete="email"
                className="grow bg-transparent text-sm outline-none"
                required
              />
            </div>
          </label>

          <div className="grid gap-3.5 sm:grid-cols-2">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-base-content/75">Username</span>
              <div className="input input-bordered flex h-11 w-full items-center gap-2 rounded-xl bg-base-200/50 transition focus-within:border-primary focus-within:bg-base-100 focus-within:ring-2 focus-within:ring-primary/20">
                <AtSign className="size-4 shrink-0 text-base-content/45" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="budi_s"
                  autoComplete="username"
                  minLength={3}
                  maxLength={30}
                  className="min-w-0 grow bg-transparent text-sm outline-none"
                  required
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold text-base-content/75">Nama Tampilan</span>
              <div className="input input-bordered flex h-11 w-full items-center gap-2 rounded-xl bg-base-200/50 transition focus-within:border-primary focus-within:bg-base-100 focus-within:ring-2 focus-within:ring-primary/20">
                <User className="size-4 shrink-0 text-base-content/45" />
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Opsional"
                  maxLength={50}
                  className="min-w-0 grow bg-transparent text-sm outline-none"
                />
              </div>
            </label>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-base-content/75">Kata Sandi</span>
            <div className="input input-bordered flex h-11 w-full items-center gap-2.5 rounded-xl bg-base-200/50 transition focus-within:border-primary focus-within:bg-base-100 focus-within:ring-2 focus-within:ring-primary/20">
              <Lock className="size-4 shrink-0 text-base-content/45" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                autoComplete="new-password"
                minLength={8}
                className="grow bg-transparent text-sm outline-none"
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="btn btn-ghost btn-xs btn-circle text-base-content/55 hover:text-base-content"
                aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={registerMutation.isPending}
            className="btn btn-primary mt-2 h-11.5 w-full gap-2 rounded-xl border-0 bg-linear-to-r from-primary to-secondary font-semibold shadow-md shadow-primary/20 transition hover:brightness-105"
          >
            {registerMutation.isPending ? (
              <span className="loading loading-spinner loading-sm" />
            ) : (
              <>
                Daftar Sekarang
                <ArrowRight className="size-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-6 border-t border-base-200 pt-5 text-center text-sm text-base-content/70">
          Sudah punya akun?{' '}
          <Link to="/login" className="font-semibold text-primary hover:underline">
            Masuk
          </Link>
        </div>
      </div>
    </AuthLayout>
  )
}
