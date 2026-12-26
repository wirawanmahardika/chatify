import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowRight, Eye, EyeOff, Lock, Mail } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ApiError, authApi } from '../../lib/api'
import { AuthLayout } from './AuthShowcase'

export function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const queryClient = useQueryClient()
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)

  const from = (location.state as { from?: string } | null)?.from || '/'

  const loginMutation = useMutation({
    mutationFn: () => authApi.login({ identifier: identifier.trim(), password }),
    onSuccess: (data) => {
      queryClient.setQueryData(['auth', 'me'], data)
      navigate(from, { replace: true })
    },
    onError: (err) => {
      setErrorMsg(err instanceof ApiError ? err.message : 'Gagal masuk, silakan coba lagi')
    },
  })

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault()
    setErrorMsg(null)
    if (!identifier.trim() || !password) {
      setErrorMsg('Email atau username serta kata sandi wajib diisi')
      return
    }
    loginMutation.mutate()
  }

  return (
    <AuthLayout>
      <div className="mx-auto w-full max-w-sm">
        <div className="mb-7">
          <span className="badge badge-primary badge-soft badge-sm mb-2.5 font-semibold">
            Selamat Datang Kembali
          </span>
          <h1 className="text-2xl font-extrabold tracking-tight sm:text-3xl">Masuk ke Chatify</h1>
          <p className="mt-1.5 text-sm text-base-content/65">
            Gunakan email atau username Anda untuk melanjutkan percakapan.
          </p>
        </div>

        {errorMsg && (
          <div className="mb-5 flex items-start gap-2.5 rounded-2xl border border-error/30 bg-error/10 px-3.5 py-3 text-sm text-error">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-4">
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-base-content/75">Email atau Username</span>
            <div className="input input-bordered flex h-11.5 w-full items-center gap-2.5 rounded-xl bg-base-200/50 transition focus-within:border-primary focus-within:bg-base-100 focus-within:ring-2 focus-within:ring-primary/20">
              <Mail className="size-4 shrink-0 text-base-content/45" />
              <input
                type="text"
                value={identifier}
                onChange={(e) => setIdentifier(e.target.value)}
                placeholder="nama@email.com atau username"
                autoComplete="username"
                className="grow bg-transparent text-sm outline-none"
                required
              />
            </div>
          </label>

          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold text-base-content/75">Kata Sandi</span>
            <div className="input input-bordered flex h-11.5 w-full items-center gap-2.5 rounded-xl bg-base-200/50 transition focus-within:border-primary focus-within:bg-base-100 focus-within:ring-2 focus-within:ring-primary/20">
              <Lock className="size-4 shrink-0 text-base-content/45" />
              <input
                type={showPassword ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Masukkan kata sandi"
                autoComplete="current-password"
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
            disabled={loginMutation.isPending}
            className="btn btn-primary mt-2 h-11.5 w-full gap-2 rounded-xl border-0 bg-linear-to-r from-primary to-secondary font-semibold shadow-md shadow-primary/20 transition hover:brightness-105"
          >
            {loginMutation.isPending ? (
              <span className="loading loading-spinner loading-sm" />
            ) : (
              <>
                Masuk
                <ArrowRight className="size-4" />
              </>
            )}
          </button>
        </form>

        <div className="mt-7 border-t border-base-200 pt-5 text-center text-sm text-base-content/70">
          Belum punya akun?{' '}
          <Link to="/register" className="font-semibold text-primary hover:underline">
            Daftar dengan Email
          </Link>
        </div>
      </div>
    </AuthLayout>
  )
}
