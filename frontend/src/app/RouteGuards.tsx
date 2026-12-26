import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuthSession } from './authQuery'

export function RequireAuth() {
  const { data, isLoading } = useAuthSession()
  const location = useLocation()

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-base-200">
        <span className="loading loading-spinner loading-lg text-primary" />
      </div>
    )
  }

  if (!data?.user) {
    const from = `${location.pathname}${location.search}`
    return <Navigate to="/login" state={{ from }} replace />
  }

  return <Outlet />
}

export function GuestOnly() {
  const { data, isLoading } = useAuthSession()

  if (isLoading) {
    return (
      <div className="flex h-screen items-center justify-center bg-base-200">
        <span className="loading loading-spinner loading-lg text-primary" />
      </div>
    )
  }

  if (data?.user) {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}
