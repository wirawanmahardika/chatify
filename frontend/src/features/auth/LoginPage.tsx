import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Eye, EyeOff, Lock, Mail, MessageSquareText } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useLocation, useNavigate } from 'react-router'
import { ApiError, authApi } from '../../lib/api'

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
    <div className="flex min-h-screen items-center justify-center bg-base-200 p-4">
      <div className="card w-full max-w-md border border-base-300 bg-base-100 shadow-xl">
        <div className="card-body gap-5 p-6 sm:p-8">
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/15 text-primary">
              <MessageSquareText className="size-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Masuk ke Chatify</h1>
            <p className="text-sm text-base-content/65">
              Pesan real-time terenkripsi tanpa perlu nomor handphone
            </p>
          </div>

          {errorMsg && (
            <div className="alert alert-error py-2.5 text-sm">
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-4">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-base-content/70">
                Email atau Username
              </span>
              <div className="input input-bordered flex w-full items-center gap-2">
                <Mail className="size-4 text-base-content/50" />
                <input
                  type="text"
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="nama@email.com atau username"
                  autoComplete="username"
                  className="grow bg-transparent outline-none"
                  required
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-base-content/70">
                Kata Sandi
              </span>
              <div className="input input-bordered flex w-full items-center gap-2">
                <Lock className="size-4 text-base-content/50" />
                <input
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Masukkan kata sandi"
                  autoComplete="current-password"
                  className="grow bg-transparent outline-none"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="btn btn-ghost btn-xs btn-circle"
                  aria-label={showPassword ? 'Sembunyikan sandi' : 'Tampilkan sandi'}
                >
                  {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
                </button>
              </div>
            </label>

            <button
              type="submit"
              disabled={loginMutation.isPending}
              className="btn btn-primary mt-1 w-full"
            >
              {loginMutation.isPending && <span className="loading loading-spinner loading-sm" />}
              Masuk
            </button>
          </form>

          <p className="text-center text-sm text-base-content/70">
            Belum punya akun?{' '}
            <Link to="/register" className="link link-primary font-semibold">
              Daftar dengan Email
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
