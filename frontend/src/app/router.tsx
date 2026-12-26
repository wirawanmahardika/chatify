import { createBrowserRouter, Navigate } from 'react-router'
import { LoginPage } from '../features/auth/LoginPage'
import { RegisterPage } from '../features/auth/RegisterPage'
import { ChatWorkspace } from '../features/chat/ChatWorkspace'
import { ContactsPage } from '../features/contacts/ContactsPage'
import { InvitePage } from '../features/contacts/InvitePage'
import { ProfilePage } from '../features/profile/ProfilePage'
import { AppShell } from './AppShell'
import { GuestOnly, RequireAuth } from './RouteGuards'

export const router = createBrowserRouter([
  {
    element: <GuestOnly />,
    children: [
      { path: '/login', element: <LoginPage /> },
      { path: '/register', element: <RegisterPage /> },
    ],
  },
  {
    element: <RequireAuth />,
    children: [
      {
        element: <AppShell />,
        children: [
          { path: '/', element: <ChatWorkspace /> },
          { path: '/contacts', element: <ContactsPage /> },
          { path: '/invite/:code', element: <InvitePage /> },
          { path: '/profile', element: <ProfilePage /> },
        ],
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to="/" replace />,
  },
])
