import { useSyncExternalStore } from 'react'
import { type E2EEState, e2eeEngine } from '../../lib/crypto/e2ee'
import { type WsConnectionStatus, wsClient } from '../../lib/ws'

const subscribeWsStatus = (listener: () => void) => wsClient.subscribeStatus(listener)
const getWsStatus = (): WsConnectionStatus => wsClient.getStatus()

export function useWsStatus(): WsConnectionStatus {
  return useSyncExternalStore(subscribeWsStatus, getWsStatus)
}

export function useE2EEStatus(): E2EEState {
  return useSyncExternalStore(e2eeEngine.subscribeStatus, e2eeEngine.getStatus)
}

export function useE2EEKeyGeneration(): number {
  return useSyncExternalStore(e2eeEngine.subscribeKeyGeneration, e2eeEngine.getKeyGeneration)
}
