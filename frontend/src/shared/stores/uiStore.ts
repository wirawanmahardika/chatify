import { create } from 'zustand'

export interface ToastItem {
  id: string
  type: 'info' | 'success' | 'warning' | 'error'
  message: string
}

export interface TypingUser {
  userId: string
  name: string
  expiresAt: number
}

interface UiState {
  theme: 'light' | 'dark'
  toasts: ToastItem[]
  drafts: Record<string, string>
  typingByRoom: Record<string, Record<string, TypingUser>>
  setTheme: (theme: 'light' | 'dark') => void
  toggleTheme: () => void
  pushToast: (type: ToastItem['type'], message: string) => void
  dismissToast: (id: string) => void
  setDraft: (roomId: string, value: string) => void
  setTyping: (roomId: string, userId: string, name: string, isTyping: boolean) => void
  pruneExpiredTyping: () => void
  clearSessionState: () => void
}

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light'
  const saved = window.localStorage.getItem('chatify-theme')
  if (saved === 'dark' || saved === 'light') return saved
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

export function applyDocumentTheme(theme: 'light' | 'dark') {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme)
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem('chatify-theme', theme)
  }
}

export const useUiStore = create<UiState>((set, get) => ({
  theme: getInitialTheme(),
  toasts: [],
  drafts: {},
  typingByRoom: {},

  setTheme: (theme) => {
    applyDocumentTheme(theme)
    set({ theme })
  },

  toggleTheme: () => {
    const next = get().theme === 'dark' ? 'light' : 'dark'
    applyDocumentTheme(next)
    set({ theme: next })
  },

  pushToast: (type, message) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    set((state) => ({
      toasts: [...state.toasts.slice(-3), { id, type, message }],
    }))
    setTimeout(() => {
      set((state) => ({
        toasts: state.toasts.filter((t) => t.id !== id),
      }))
    }, 4500)
  },

  dismissToast: (id) => {
    set((state) => ({
      toasts: state.toasts.filter((t) => t.id !== id),
    }))
  },

  setDraft: (roomId, value) => {
    set((state) => ({
      drafts: { ...state.drafts, [roomId]: value },
    }))
  },

  setTyping: (roomId, userId, name, isTyping) => {
    set((state) => {
      const currentRoom = { ...(state.typingByRoom[roomId] ?? {}) }
      if (isTyping) {
        currentRoom[userId] = { userId, name, expiresAt: Date.now() + 5000 }
      } else {
        delete currentRoom[userId]
      }
      return {
        typingByRoom: { ...state.typingByRoom, [roomId]: currentRoom },
      }
    })
  },

  pruneExpiredTyping: () => {
    const now = Date.now()
    set((state) => {
      let changed = false
      const next: Record<string, Record<string, TypingUser>> = {}
      for (const [roomId, users] of Object.entries(state.typingByRoom)) {
        const filtered: Record<string, TypingUser> = {}
        for (const [uid, info] of Object.entries(users)) {
          if (info.expiresAt > now) {
            filtered[uid] = info
          } else {
            changed = true
          }
        }
        next[roomId] = filtered
      }
      return changed ? { typingByRoom: next } : state
    })
  },

  clearSessionState: () => {
    set({ drafts: {}, typingByRoom: {} })
  },
}))
