import { create } from 'zustand'

export interface ToastItem {
  id: string
  type: 'info' | 'success' | 'warning' | 'error'
  message: string
}

export interface TypingUser {
  userId: string
  name: string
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
  clearSessionState: () => void
}

const TYPING_TTL_MS = 5000
const typingTimers = new Map<string, ReturnType<typeof setTimeout>>()

function getInitialTheme(): 'light' | 'dark' {
  if (typeof window === 'undefined') return 'light'
  const saved = window.localStorage.getItem('chatify-theme')
  if (saved === 'dark' || saved === 'light') return saved
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function applyDocumentTheme(theme: 'light' | 'dark') {
  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-theme', theme)
  }
  if (typeof window !== 'undefined') {
    window.localStorage.setItem('chatify-theme', theme)
  }
}

function clearTypingTimer(key: string) {
  const timer = typingTimers.get(key)
  if (timer) {
    clearTimeout(timer)
    typingTimers.delete(key)
  }
}

function removeTypingEntry(
  typingByRoom: Record<string, Record<string, TypingUser>>,
  roomId: string,
  userId: string,
): Record<string, Record<string, TypingUser>> {
  const room = typingByRoom[roomId]
  if (!room || !(userId in room)) return typingByRoom

  const nextRoom = { ...room }
  delete nextRoom[userId]

  const nextByRoom = { ...typingByRoom }
  if (Object.keys(nextRoom).length === 0) {
    delete nextByRoom[roomId]
  } else {
    nextByRoom[roomId] = nextRoom
  }
  return nextByRoom
}

const initialTheme = getInitialTheme()
applyDocumentTheme(initialTheme)

export const useUiStore = create<UiState>((set, get) => ({
  theme: initialTheme,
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
    const timerKey = `${roomId}:${userId}`
    clearTypingTimer(timerKey)

    if (isTyping) {
      set((state) => ({
        typingByRoom: {
          ...state.typingByRoom,
          [roomId]: {
            ...(state.typingByRoom[roomId] ?? {}),
            [userId]: { userId, name },
          },
        },
      }))

      const timer = setTimeout(() => {
        typingTimers.delete(timerKey)
        set((state) => {
          const next = removeTypingEntry(state.typingByRoom, roomId, userId)
          return next === state.typingByRoom ? state : { typingByRoom: next }
        })
      }, TYPING_TTL_MS)
      typingTimers.set(timerKey, timer)
      return
    }

    set((state) => {
      const next = removeTypingEntry(state.typingByRoom, roomId, userId)
      return next === state.typingByRoom ? state : { typingByRoom: next }
    })
  },

  clearSessionState: () => {
    for (const timer of typingTimers.values()) {
      clearTimeout(timer)
    }
    typingTimers.clear()
    set({ drafts: {}, typingByRoom: {} })
  },
}))
