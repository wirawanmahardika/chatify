import { Lock, MailCheck, Moon, ShieldCheck, Sparkles, Sun, Zap } from 'lucide-react'
import type { ReactNode } from 'react'
import { useUiStore } from '../../shared/stores/uiStore'

export function AuthLayout({ children }: { children: ReactNode }) {
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)

  return (
    <div className="relative grid min-h-screen w-full bg-base-100 lg:grid-cols-12">
      {/* Tombol ganti tema mengambang */}
      <button
        type="button"
        onClick={toggleTheme}
        className="btn btn-circle btn-sm fixed top-5 right-5 z-20 border border-base-300/80 bg-base-100/85 shadow-sm backdrop-blur-md"
        title={theme === 'dark' ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
        aria-label={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
      >
        {theme === 'dark' ? (
          <Sun className="size-4 text-warning" />
        ) : (
          <Moon className="size-4 text-primary" />
        )}
      </button>

      {/* Panel Kiri: Showcase Brand Full Height (Desktop) */}
      <aside className="relative hidden min-h-screen flex-col justify-between overflow-hidden bg-linear-to-br from-slate-950 via-teal-950 to-emerald-900 p-10 text-white lg:col-span-6 lg:flex xl:col-span-7 xl:p-16">
        {/* Dekorasi cahaya ambient */}
        <div
          className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-emerald-400/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-28 -left-20 size-96 rounded-full bg-sky-400/15 blur-3xl"
          aria-hidden="true"
        />

        {/* Header Brand */}
        <div className="relative z-10 inline-flex items-center gap-3">
          <img
            src="/favicon.svg"
            alt="Logo Chatify"
            className="size-11 rounded-2xl shadow-lg ring-1 ring-white/25"
          />
          <div>
            <p className="text-xl font-extrabold tracking-tight">Chatify</p>
            <p className="text-xs text-white/75">Pesan Real-Time Terenkripsi</p>
          </div>
        </div>

        {/* Konten Tengah Showcase */}
        <div className="relative z-10 my-auto max-w-xl py-10">
          <h2 className="text-3xl font-extrabold leading-tight tracking-tight xl:text-4xl">
            Obrolan privat secepat kilat, tanpa perlu nomor handphone.
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-white/80 xl:text-base">
            Cukup gunakan email dan username untuk terhubung dengan teman atau tim Anda. Semua
            pesan dan lampiran dilindungi enkripsi ujung-ke-ujung langsung dari perangkat Anda.
          </p>

          {/* Pratinjau mini gelembung pesan */}
          <div className="mt-9 space-y-2.5 rounded-2xl border border-white/15 bg-white/10 p-5 backdrop-blur-md">
            <div className="flex items-center justify-between text-xs text-white/75">
              <span className="inline-flex items-center gap-1.5 font-semibold text-white">
                <Lock className="size-3.5 text-emerald-300" />
                Ruang Obrolan Terenkripsi
              </span>
              <span className="inline-flex items-center gap-1.5 text-emerald-300">
                <span className="size-1.5 rounded-full bg-emerald-300" />
                E2EE Aktif
              </span>
            </div>
            <div className="flex flex-col gap-2.5 pt-2 text-xs sm:text-sm">
              <div className="max-w-[82%] self-start rounded-2xl rounded-bl-sm bg-white/15 px-3.5 py-2.5 text-white/95">
                Halo! Kode pertemanan kamu sudah aku tambahkan ya ✨
              </div>
              <div className="max-w-[82%] self-end rounded-2xl rounded-br-sm bg-white px-3.5 py-2.5 font-medium text-teal-900 shadow-sm">
                Siap! Enak banget nggak perlu tukar nomor HP lagi 🔒
              </div>
            </div>
          </div>
        </div>

        {/* Kartu Fitur Bawah */}
        <div className="relative z-10 grid max-w-xl grid-cols-3 gap-3 text-xs">
          <div className="rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-xs">
            <ShieldCheck className="mb-1.5 size-4 text-emerald-300" />
            <p className="font-semibold">E2EE Ketat</p>
            <p className="mt-0.5 text-[11px] text-white/70">Kunci milik Anda</p>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-xs">
            <MailCheck className="mb-1.5 size-4 text-sky-300" />
            <p className="font-semibold">Tanpa No. HP</p>
            <p className="mt-0.5 text-[11px] text-white/70">Email & kode unik</p>
          </div>
          <div className="rounded-2xl border border-white/15 bg-white/10 p-3 backdrop-blur-xs">
            <Zap className="mb-1.5 size-4 text-amber-300" />
            <p className="font-semibold">Real-Time</p>
            <p className="mt-0.5 text-[11px] text-white/70">Instan & ringan</p>
          </div>
        </div>
      </aside>

      {/* Panel Kanan: Area Form Full Height */}
      <section className="animate-fade-up flex min-h-screen flex-col justify-center bg-base-100 px-6 py-10 sm:px-12 lg:col-span-6 lg:px-14 xl:col-span-5 xl:px-16">
        <div className="mb-8 flex items-center justify-center gap-2.5 lg:hidden">
          <img src="/favicon.svg" alt="Logo Chatify" className="size-10 rounded-xl shadow-sm" />
          <div className="text-left">
            <p className="text-lg font-extrabold tracking-tight">Chatify</p>
            <p className="inline-flex items-center gap-1 text-[11px] text-base-content/60">
              <Sparkles className="size-3 text-primary" />
              Terenkripsi & tanpa nomor HP
            </p>
          </div>
        </div>
        {children}
      </section>
    </div>
  )
}
