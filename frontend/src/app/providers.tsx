import { QueryClientProvider } from '@tanstack/react-query'
import { type ReactNode, useEffect } from 'react'
import { e2eeEngine } from '../lib/crypto/e2ee'
import {
  clearAllLocalData,
  clearDecryptedCacheForRoom,
  purgeForeignAccountLocalData,
  removeDecryptedMessage,
} from '../lib/db'
import type { ChatMessage, RoomDetail, RoomSummary, WsServerEvent } from '../lib/types'
import { wsClient } from '../lib/ws'
import { applyDocumentTheme, useUiStore } from '../shared/stores/uiStore'
import { queryClient, useAuthSession } from './authQuery'

function RealtimeBridge() {
  const { data: session } = useAuthSession()
  const theme = useUiStore((s) => s.theme)
  const setTyping = useUiStore((s) => s.setTyping)
  const pruneExpiredTyping = useUiStore((s) => s.pruneExpiredTyping)
  const pushToast = useUiStore((s) => s.pushToast)
  const clearSessionState = useUiStore((s) => s.clearSessionState)

  const currentUserId = session?.user?.id ?? null
  const wsToken = session?.wsToken ?? null

  useEffect(() => {
    applyDocumentTheme(theme)
  }, [theme])

  useEffect(() => {
    const interval = setInterval(() => pruneExpiredTyping(), 2000)
    return () => clearInterval(interval)
  }, [pruneExpiredTyping])

  useEffect(() => {
    if (!currentUserId || !wsToken) {
      wsClient.disconnect()
      e2eeEngine.clearMemoryCache()
      return
    }

    void purgeForeignAccountLocalData(currentUserId)
      .then(() => e2eeEngine.ensureIdentityKey())
      .catch(() => {
        // Status ditangani oleh e2eeEngine
      })

    wsClient.connect(wsToken)

    const unsubscribe = wsClient.subscribe((event: WsServerEvent) => {
      switch (event.type) {
        case 'message:new': {
          queryClient.setQueryData<{
            pages: Array<{ messages: ChatMessage[]; hasMore: boolean; nextCursor: number | null }>
            pageParams: Array<number | undefined>
          }>(['messages', event.roomId], (old) => {
            if (!old) return old
            const pages = old.pages.map((page, idx) => {
              const cleaned = page.messages.filter(
                (m) =>
                  m.id !== event.message.id &&
                  (!event.clientTempId || m.clientTempId !== event.clientTempId),
              )
              if (idx === 0) {
                return { ...page, messages: [...cleaned, event.message] }
              }
              return { ...page, messages: cleaned }
            })
            return { ...old, pages }
          })

          queryClient.setQueryData<{ rooms: RoomSummary[] }>(['rooms'], (old) => {
            if (!old) return old
            const exists = old.rooms.some((r) => r.id === event.roomId)
            if (!exists) {
              void queryClient.invalidateQueries({ queryKey: ['rooms'] })
              return old
            }
            const isOwn = event.message.userId === currentUserId
            const nextRooms = old.rooms
              .map((room) => {
                if (room.id !== event.roomId) return room
                return {
                  ...room,
                  unreadCount: isOwn ? room.unreadCount : room.unreadCount + 1,
                  lastMessage: {
                    id: event.message.id,
                    senderId: event.message.userId,
                    senderName: event.message.displayName || event.message.username,
                    type: event.message.type,
                    content: event.message.deletedAt ? '' : event.message.content,
                    isEncrypted: event.message.isEncrypted,
                    isDeleted: Boolean(event.message.deletedAt),
                    createdAt: event.message.createdAt,
                  },
                }
              })
              .sort((a, b) => {
                const ta = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0
                const tb = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0
                return tb - ta
              })
            return { rooms: nextRooms }
          })
          break
        }

        case 'message:updated': {
          if (event.message.deletedAt) {
            void removeDecryptedMessage(event.message.id)
          }
          queryClient.setQueryData<{
            pages: Array<{ messages: ChatMessage[]; hasMore: boolean; nextCursor: number | null }>
            pageParams: Array<number | undefined>
          }>(['messages', event.roomId], (old) => {
            if (!old) return old
            return {
              ...old,
              pages: old.pages.map((page) => ({
                ...page,
                messages: page.messages.map((m) =>
                  m.id === event.message.id ? event.message : m,
                ),
              })),
            }
          })
          void queryClient.invalidateQueries({ queryKey: ['rooms'] })
          break
        }

        case 'message:error': {
          pushToast('error', event.error)
          if (event.clientTempId) {
            queryClient.setQueryData<{
              pages: Array<{ messages: ChatMessage[]; hasMore: boolean; nextCursor: number | null }>
              pageParams: Array<number | undefined>
            }>(['messages', event.roomId], (old) => {
              if (!old) return old
              return {
                ...old,
                pages: old.pages.map((page) => ({
                  ...page,
                  messages: page.messages.map((m) =>
                    m.clientTempId === event.clientTempId
                      ? { ...m, optimisticStatus: 'failed', optimisticError: event.error }
                      : m,
                  ),
                })),
              }
            })
          }
          break
        }

        case 'typing:update': {
          if (event.userId !== currentUserId) {
            setTyping(
              event.roomId,
              event.userId,
              event.displayName || event.username,
              event.isTyping,
            )
          }
          break
        }

        case 'presence:update': {
          queryClient.setQueryData<{ rooms: RoomSummary[] }>(['rooms'], (old) => {
            if (!old) return old
            return {
              rooms: old.rooms.map((room) =>
                room.opponentId === event.userId
                  ? {
                      ...room,
                      isOpponentOnline: event.isOnline,
                      opponentLastSeenAt: event.lastSeenAt ?? room.opponentLastSeenAt,
                    }
                  : room,
              ),
            }
          })
          queryClient.setQueriesData<{ room: RoomDetail }>({ queryKey: ['room'] }, (old) => {
            if (!old || old.room.opponentId !== event.userId) return old
            return {
              room: {
                ...old.room,
                isOpponentOnline: event.isOnline,
                opponentLastSeenAt: event.lastSeenAt ?? old.room.opponentLastSeenAt,
              },
            }
          })
          break
        }

        case 'receipt:read': {
          queryClient.setQueryData<{ room: RoomDetail }>(['room', event.roomId], (old) => {
            if (!old) return old
            return {
              room: {
                ...old.room,
                readUpTo: event.readUpTo,
              },
            }
          })
          break
        }

        case 'room:created':
        case 'room:updated': {
          e2eeEngine.invalidateRoomCache(event.roomId)
          void queryClient.invalidateQueries({ queryKey: ['rooms'] })
          void queryClient.invalidateQueries({ queryKey: ['room', event.roomId] })
          void queryClient.invalidateQueries({ queryKey: ['room-members', event.roomId] })
          break
        }

        case 'room:removed': {
          e2eeEngine.invalidateRoomCache(event.roomId)
          void clearDecryptedCacheForRoom(event.roomId)
          void queryClient.invalidateQueries({ queryKey: ['rooms'] })
          pushToast('warning', 'Anda telah dikeluarkan dari ruang grup')
          break
        }

        case 'session:revoked': {
          wsClient.disconnect()
          e2eeEngine.clearMemoryCache()
          void clearAllLocalData()
          clearSessionState()
          queryClient.setQueryData(['auth', 'me'], null)
          queryClient.clear()
          pushToast('warning', event.reason || 'Sesi Anda telah diakhiri')
          break
        }
      }
    })

    return () => {
      unsubscribe()
    }
  }, [currentUserId, wsToken, setTyping, pushToast, clearSessionState])

  return null
}

export function AppProviders({ children }: { children: ReactNode }) {
  return (
    <QueryClientProvider client={queryClient}>
      <RealtimeBridge />
      {children}
    </QueryClientProvider>
  )
}
