import { useMutation, useQueryClient } from '@tanstack/react-query'
import { AtSign, Eye, EyeOff, Lock, Mail, MessageSquareText, User } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { ApiError, authApi } from '../../lib/api'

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
    <div className="flex min-h-screen items-center justify-center bg-base-200 p-4">
      <div className="card w-full max-w-md border border-base-300 bg-base-100 shadow-xl">
        <div className="card-body gap-5 p-6 sm:p-8">
          <div className="flex flex-col items-center gap-2 text-center">
            <div className="flex size-12 items-center justify-center rounded-2xl bg-primary/15 text-primary">
              <MessageSquareText className="size-6" />
            </div>
            <h1 className="text-2xl font-bold tracking-tight">Buat Akun Chatify</h1>
            <p className="text-sm text-base-content/65">
              Cukup pakai email dan username — tanpa nomor handphone
            </p>
          </div>

          {errorMsg && (
            <div className="alert alert-error py-2.5 text-sm">
              <span>{errorMsg}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col gap-3.5">
            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-base-content/70">
                Email
              </span>
              <div className="input input-bordered flex w-full items-center gap-2">
                <Mail className="size-4 text-base-content/50" />
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="nama@email.com"
                  autoComplete="email"
                  className="grow bg-transparent outline-none"
                  required
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-base-content/70">
                Username
              </span>
              <div className="input input-bordered flex w-full items-center gap-2">
                <AtSign className="size-4 text-base-content/50" />
                <input
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="huruf, angka, garis bawah"
                  autoComplete="username"
                  minLength={3}
                  maxLength={30}
                  className="grow bg-transparent outline-none"
                  required
                />
              </div>
            </label>

            <label className="flex flex-col gap-1.5">
              <span className="text-xs font-semibold uppercase tracking-wide text-base-content/70">
                Nama Tampilan (Opsional)
              </span>
              <div className="input input-bordered flex w-full items-center gap-2">
                <User className="size-4 text-base-content/50" />
                <input
                  type="text"
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  maxLength={50}
                  className="grow bg-transparent outline-none"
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
                  placeholder="Minimal 8 karakter"
                  autoComplete="new-password"
                  minLength={8}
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
              disabled={registerMutation.isPending}
              className="btn btn-primary mt-1 w-full"
            >
              {registerMutation.isPending && <span className="loading loading-spinner loading-sm" />}
              Daftar Sekarang
            </button>
          </form>

          <p className="text-center text-sm text-base-content/70">
            Sudah punya akun?{' '}
            <Link to="/login" className="link link-primary font-semibold">
              Masuk
            </Link>
          </p>
        </div>
      </div>
    </div>
  )
}
