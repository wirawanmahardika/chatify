import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  LogOut,
  MessageSquareText,
  Moon,
  Sun,
  UserCog,
  Users,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { NavLink, Outlet, useNavigate } from 'react-router'
import { authApi, roomsApi } from '../lib/api'
import { e2eeEngine } from '../lib/crypto/e2ee'
import { clearAllLocalData, clearDecryptedMessages } from '../lib/db'
import { type WsConnectionStatus, wsClient } from '../lib/ws'
import { Avatar } from '../shared/components/Avatar'
import { useUiStore } from '../shared/stores/uiStore'
import { getDisplayName } from '../shared/utils/format'
import { useAuthSession } from './authQuery'
import { LogoutModal } from './LogoutModal'

export function AppShell() {
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const { data: session } = useAuthSession()
  const theme = useUiStore((s) => s.theme)
  const toggleTheme = useUiStore((s) => s.toggleTheme)
  const pushToast = useUiStore((s) => s.pushToast)
  const clearSessionState = useUiStore((s) => s.clearSessionState)
  const [wsStatus, setWsStatus] = useState<WsConnectionStatus>(wsClient.getStatus())
  const [logoutModalOpen, setLogoutModalOpen] = useState(false)

  const user = session?.user

  const roomsQuery = useQuery({
    queryKey: ['rooms'],
    queryFn: () => roomsApi.list(),
    enabled: Boolean(user),
  })

  const totalUnread = (roomsQuery.data?.rooms ?? []).reduce(
    (acc, room) => acc + (room.unreadCount || 0),
    0,
  )

  useEffect(() => {
    return wsClient.subscribeStatus(setWsStatus)
  }, [])

  const logoutMutation = useMutation({
    mutationFn: async (_opts: { keepLocalKey: boolean }) => authApi.logout(),
    onSettled: async (_data, _error, variables) => {
      const keepLocalKey = variables?.keepLocalKey ?? false
      setLogoutModalOpen(false)
      wsClient.disconnect()
      e2eeEngine.clearMemoryCache()
      if (keepLocalKey) {
        await clearDecryptedMessages()
      } else {
        await clearAllLocalData()
      }
      clearSessionState()
      queryClient.setQueryData(['auth', 'me'], null)
      queryClient.clear()
      pushToast(
        'info',
        keepLocalKey
          ? 'Anda telah keluar. Kunci enkripsi tetap disimpan di perangkat ini.'
          : 'Anda telah keluar dan data lokal telah dibersihkan.',
      )
      navigate('/login', { replace: true })
    },
  })

  const userDisplayName = user ? getDisplayName(user.displayName, user.username) : ''

  const navItems = [
    { to: '/', label: 'Obrolan', icon: MessageSquareText, end: true, badge: totalUnread },
    { to: '/contacts', label: 'Kontak', icon: Users, end: false, badge: 0 },
    { to: '/profile', label: 'Profil', icon: UserCog, end: false, badge: 0 },
  ]

  const wsTitle =
    wsStatus === 'connected'
      ? 'Terhubung real-time'
      : wsStatus === 'connecting'
        ? 'Menghubungkan ke server...'
        : 'Koneksi real-time terputus'

  return (
    <div className="flex h-screen flex-col overflow-hidden bg-base-200 md:flex-row">
      {/* Rail Navigasi Desktop */}
      <nav className="hidden w-18 shrink-0 flex-col items-center justify-between border-r border-base-300/80 bg-base-100 py-4 shadow-2xs md:flex">
        <div className="flex flex-col items-center gap-2.5">
          <NavLink
            to="/"
            end
            title="Chatify"
            className="mb-3 block rounded-2xl transition hover:scale-105"
          >
            <img
              src="/favicon.svg"
              alt="Chatify"
              className="size-10 rounded-2xl shadow-md shadow-primary/20"
            />
          </NavLink>

          {navItems.map((item) => {
            const Icon = item.icon
            return (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                title={item.label}
                className={({ isActive }) =>
                  `relative flex size-11.5 items-center justify-center rounded-2xl transition-all ${
                    isActive
                      ? 'bg-primary/14 text-primary shadow-2xs ring-1 ring-primary/20'
                      : 'text-base-content/60 hover:bg-base-200 hover:text-base-content'
                  }`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <span className="absolute -left-3 h-6 w-1 rounded-r-full bg-primary" />
                    )}
                    <Icon className="size-5" />
                    {item.badge > 0 && (
                      <span className="absolute -top-1 -right-1 flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-content shadow-xs ring-2 ring-base-100">
                        {item.badge > 99 ? '99+' : item.badge}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            )
          })}
        </div>

        <div className="flex flex-col items-center gap-2.5">
          {/* Status Koneksi Real-Time */}
          <div
            className="flex size-9 items-center justify-center rounded-xl bg-base-200/70"
            title={wsTitle}
          >
            <span className="relative flex size-2.5">
              {wsStatus === 'connected' && (
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-success opacity-45" />
              )}
              <span
                className={`relative inline-flex size-2.5 rounded-full ${
                  wsStatus === 'connected'
                    ? 'bg-success'
                    : wsStatus === 'connecting'
                      ? 'bg-warning'
                      : 'bg-error'
                }`}
              />
            </span>
          </div>

          <button
            type="button"
            onClick={toggleTheme}
            className="flex size-10 items-center justify-center rounded-xl text-base-content/70 transition hover:bg-base-200 hover:text-base-content"
            title={theme === 'dark' ? 'Mode Terang' : 'Mode Gelap'}
          >
            {theme === 'dark' ? (
              <Sun className="size-4.5 text-warning" />
            ) : (
              <Moon className="size-4.5" />
            )}
          </button>

          {user && (
            <NavLink
              to="/profile"
              title={`${userDisplayName} (@${user.username})`}
              className="my-0.5 rounded-full transition hover:scale-105"
            >
              <Avatar name={userDisplayName} src={user.avatarUrl} size="sm" online />
            </NavLink>
          )}

          <button
            type="button"
            disabled={logoutMutation.isPending}
            onClick={() => setLogoutModalOpen(true)}
            className="flex size-10 items-center justify-center rounded-xl text-error/80 transition hover:bg-error/10 hover:text-error"
            title="Keluar"
            aria-label="Keluar"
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
      <nav className="flex h-15 shrink-0 items-center justify-around border-t border-base-300/80 bg-base-100/95 px-2 backdrop-blur-md md:hidden">
        {navItems.map((item) => {
          const Icon = item.icon
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `relative flex flex-col items-center gap-0.5 rounded-xl px-3.5 py-1.5 text-[11px] font-semibold transition ${
                  isActive ? 'bg-primary/12 text-primary' : 'text-base-content/60'
                }`
              }
            >
              <span className="relative">
                <Icon className="size-5" />
                {item.badge > 0 && (
                  <span className="absolute -top-1.5 -right-2 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-content">
                    {item.badge > 99 ? '99+' : item.badge}
                  </span>
                )}
              </span>
              <span>{item.label}</span>
            </NavLink>
          )
        })}
        <button
          type="button"
          onClick={toggleTheme}
          className="flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[11px] font-medium text-base-content/65"
        >
          {theme === 'dark' ? (
            <Sun className="size-5 text-warning" />
          ) : (
            <Moon className="size-5" />
          )}
          <span>Tema</span>
        </button>
        <button
          type="button"
          onClick={() => setLogoutModalOpen(true)}
          className="flex flex-col items-center gap-0.5 rounded-xl px-3 py-1.5 text-[11px] font-medium text-error"
        >
          <LogOut className="size-5" />
          <span>Keluar</span>
        </button>
      </nav>

      {logoutModalOpen && (
        <LogoutModal
          hasE2eeBackup={Boolean(user?.hasE2eeBackup)}
          isPending={logoutMutation.isPending}
          onClose={() => setLogoutModalOpen(false)}
          onSetupBackup={() => {
            setLogoutModalOpen(false)
            navigate('/profile#e2ee')
          }}
          onConfirmLogout={(keepLocalKey) => logoutMutation.mutate({ keepLocalKey })}
        />
      )}
    </div>
  )
}
