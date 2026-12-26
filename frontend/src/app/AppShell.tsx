import { useMutation, useQueryClient } from '@tanstack/react-query'
import {
  LogOut,
  MessageSquareText,
  Moon,
  Sun,
  UserCog,
  Users,
  Wifi,
  WifiOff,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { authApi } from '../lib/api'
import { e2eeEngine } from '../lib/crypto/e2ee'
import { type WsConnectionStatus, wsClient } from '../lib/ws'
import { Avatar } from '../shared/components/Avatar'
import { useUiStore } from '../shared/stores/uiStore'
import { getDisplayName } from '../shared/utils/format'
import { useAuthSession } from './authQuery'

export function AppShell() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: session } = useAuthSession()
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const pushToast = useUiStore((s) => s.pushToast)
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>(wsClient.getStatus())

  useEffect(() => {
    return wsClient.subscribeStatus(setWsStatus)
  }, [])

  const logoutMutation = useMutation({
    mutationFn: () => authApi.logout(),
    onSettled: () => {
      wsClient.disconnect()
      e2eeEngine.clearMemoryCache()
      queryClient.setQueryData(['auth', 'me'], null)
      queryClient.clear()
      pushToast('info', 'Anda telah keluar')
      navigate('/login', { replace: true })
    },
  })

  const user = session?.user
  const userDisplayName = user ? getDisplayName(user.displayName, user.username) : ''

  const navItems = [
    { to: '/', label: 'Obrolan', icon: MessageSquareText, end: true },
    { to: '/contacts', label: 'Kontak', icon: Users, end: false },
    { to: '/profile', label: 'Profil', icon: UserCog, end: false },
  ]

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-base-200 md:flex-row">
      {/* Rail Navigasi Desktop (Ala WhatsApp Web) */}
      <nav className="hidden w-16 shrink-0 flex-col items-center justify-between border-r border-base-300 bg-base-100 py-3 md:flex">
        <div className="flex flex-col items-center gap-2">
          <div
            className="mb-2 flex size-10 items-center justify-center rounded-xl bg-primary text-primary-content shadow-xs"
            title="Chatify"
          >
            <MessageSquareText className="size-5" />
          </div>

          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                className={({ isActive }) =>
                  `btn btn-square btn-ghost btn-sm size-11 rounded-xl ${
                    isActive ? 'bg-primary/15 text-primary' : 'text-base-content/70'
                  }`
                }
              >
                <Icon className="size-5" />
              </NavLink>
            )
          })}
        </div>

        <div className="flex flex-col items-center gap-2">
          <span
            className="flex size-8 items-center justify-center rounded-full"
            title={
              wsStatus === 'connected'
                ? 'Terhubung real-time'
                : wsStatus === 'connecting'
                  ? 'Menghubungkan...'
                  : 'Terputus'
            }
          >
            {wsStatus === 'connected' ? (
              <Wifi className="size-4 text-success" />
            ) : (
              <WifiOff className="size-4 text-warning" />
            )}
          </span>

          <button
            type="button"
            onClick={toggleTheme}
            className="btn btn-ghost btn-square btn-sm size-10 rounded-xl"
            title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
          >
            {theme === 'dark' ? <Sun className="size-4.5" /> : <Moon className="size-4.5" />}
          </button>

          {user && (
            <NavLink to="/profile" title={userDisplayName} className="my-1">
              <Avatar name={userDisplayName} src={user.avatarUrl} size="sm" online />
            </NavLink>
          )}

          <button
            type="button"
            disabled={logoutMutation.isPending}
            onClick={() => logoutMutation.mutate()}
            className="btn btn-ghost btn-square btn-sm size-10 rounded-xl text-error"
            title="Keluar"
          >
            <LogOut className="size-4.5" />
          </button>
        </div>
      </nav>

      {/* Area Konten Utama */}
      <main className="min-h-0 flex-1 overflow-hidden">
        <Outlet />
      </main>

      {/* Navigasi Bawah Mobile */}
      <nav className="flex h-14 shrink-0 items-center justify-around border-t border-base-300 bg-base-100 md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-medium ${
                  isActive ? 'text-primary' : 'text-base-content/65'
                }`
              }
            >
              <Icon className="size-5" />
              <span>{item.label}</span>
            </NavLink>
          )
        })}
        <button
          type="button"
          onClick={() => logoutMutation.mutate()}
          className="flex flex-col items-center gap-0.5 px-3 py-1 text-[11px] font-medium text-error"
        >
          <LogOut className="size-5" />
          <span>Keluar</span>
        </button>
      </nav>
    </div>
  )
}
