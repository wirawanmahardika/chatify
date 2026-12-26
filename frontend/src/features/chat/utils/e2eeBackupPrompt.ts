const DISMISS_PREFIX = 'chatify_e2ee_backup_dismissed:'
const JUST_REGISTERED_KEY = 'chatify_just_registered'
const SNOOZE_DURATION_MS = 3 * 24 * 60 * 60 * 1000 // 3 hari

export function isBackupPromptDismissed(userId: string): boolean {
  try {
    const raw = localStorage.getItem(`${DISMISS_PREFIX}${userId}`)
    if (!raw) return false
    const snoozeUntil = Number(raw)
    if (!Number.isFinite(snoozeUntil) || snoozeUntil <= Date.now()) {
      localStorage.removeItem(`${DISMISS_PREFIX}${userId}`)
      return false
    }
    return true
  } catch {
    return false
  }
}

export function dismissBackupPrompt(userId: string): void {
  try {
    const snoozeUntil = Date.now() + SNOOZE_DURATION_MS
    localStorage.setItem(`${DISMISS_PREFIX}${userId}`, String(snoozeUntil))
    sessionStorage.removeItem(JUST_REGISTERED_KEY)
  } catch {
    // Abaikan jika storage dibatasi browser
  }
}

export function consumeJustRegisteredFlag(): boolean {
  try {
    return sessionStorage.getItem(JUST_REGISTERED_KEY) === '1'
  } catch {
    return false
  }
}

export function clearJustRegisteredFlag(): void {
  try {
    sessionStorage.removeItem(JUST_REGISTERED_KEY)
  } catch {
    // Abaikan jika storage dibatasi browser
  }
}

export function markJustRegistered(): void {
  try {
    sessionStorage.setItem(JUST_REGISTERED_KEY, '1')
  } catch {
    // Abaikan jika storage dibatasi browser
  }
}
