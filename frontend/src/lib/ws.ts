import { authApi } from './api'
import type { WsClientEvent, WsServerEvent } from './types'

export type WsConnectionStatus = 'disconnected' | 'connecting' | 'connected'

type EventHandler = (event: WsServerEvent) => void
type StatusHandler = (status: WsConnectionStatus) => void

class ChatWebSocketClient {
  private socket: WebSocket | null = null
  private status: WsConnectionStatus = 'disconnected'
  private shouldReconnect = false
  private isOpening = false
  private reconnectAttempt = 0
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null
  private pingTimer: ReturnType<typeof setInterval> | null = null
  private listeners = new Set<EventHandler>()
  private statusListeners = new Set<StatusHandler>()

  getStatus(): WsConnectionStatus {
    return this.status
  }

  subscribe(handler: EventHandler): () => void {
    this.listeners.add(handler)
    return () => {
      this.listeners.delete(handler)
    }
  }

  subscribeStatus(handler: StatusHandler): () => void {
    this.statusListeners.add(handler)
    handler(this.status)
    return () => {
      this.statusListeners.delete(handler)
    }
  }

  private setStatus(next: WsConnectionStatus) {
    if (this.status === next) return
    this.status = next
    for (const handler of this.statusListeners) {
      handler(next)
    }
  }

  connect(initialToken?: string) {
    this.shouldReconnect = true
    if (
      this.isOpening ||
      (this.socket &&
        (this.socket.readyState === WebSocket.OPEN ||
          this.socket.readyState === WebSocket.CONNECTING))
    ) {
      return
    }
    void this.openSocket(initialToken)
  }

  disconnect() {
    this.shouldReconnect = false
    this.isOpening = false
    this.clearTimers()
    if (this.socket) {
      this.socket.close(1000, 'Client disconnect')
      this.socket = null
    }
    this.setStatus('disconnected')
  }

  send(event: WsClientEvent): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return false
    }
    try {
      this.socket.send(JSON.stringify(event))
      return true
    } catch {
      return false
    }
  }

  private clearTimers() {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer)
      this.reconnectTimer = null
    }
    if (this.pingTimer) {
      clearInterval(this.pingTimer)
      this.pingTimer = null
    }
  }

  private async openSocket(providedToken?: string) {
    if (!this.shouldReconnect || this.isOpening) return
    this.isOpening = true
    this.setStatus('connecting')

    let token = providedToken
    if (!token) {
      try {
        const res = await authApi.wsToken()
        token = res.wsToken
      } catch {
        this.isOpening = false
        this.setStatus('disconnected')
        this.scheduleReconnect()
        return
      }
    }

    if (!this.shouldReconnect) {
      this.isOpening = false
      this.setStatus('disconnected')
      return
    }

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
    const wsUrl = `${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`

    const ws = new WebSocket(wsUrl)
    this.socket = ws

    ws.onopen = () => {
      this.isOpening = false
      this.reconnectAttempt = 0
      this.setStatus('connected')
      this.startHeartbeat()
    }

    ws.onmessage = (msgEvent) => {
      if (typeof msgEvent.data !== 'string') return
      try {
        const parsed = JSON.parse(msgEvent.data) as WsServerEvent
        if (parsed.type === 'session:revoked') {
          this.shouldReconnect = false
        }
        for (const handler of this.listeners) {
          handler(parsed)
        }
      } catch {
        // Abaikan payload rusak
      }
    }

    ws.onclose = (closeEvent) => {
      this.isOpening = false
      this.clearTimers()
      this.socket = null
      this.setStatus('disconnected')
      if (closeEvent.code === 4001) {
        this.shouldReconnect = false
      }
      if (this.shouldReconnect) {
        this.scheduleReconnect()
      }
    }

    ws.onerror = () => {
      // Event onclose akan menangani reconnect
    }
  }

  private startHeartbeat() {
    if (this.pingTimer) clearInterval(this.pingTimer)
    this.pingTimer = setInterval(() => {
      this.send({ type: 'ping' })
    }, 25_000)
  }

  private scheduleReconnect() {
    if (!this.shouldReconnect) return
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer)
    const delayMs = Math.min(1000 * 2 ** this.reconnectAttempt, 15_000)
    this.reconnectAttempt += 1
    this.reconnectTimer = setTimeout(() => {
      void this.openSocket()
    }, delayMs)
  }
}

export const wsClient = new ChatWebSocketClient()
