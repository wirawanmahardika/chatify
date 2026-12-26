const DISMISS_PREFIX = 'chatify_e2ee_backup_dismissed:'
const JUST_REGISTERED_KEY = 'chatify_just_registered'

export function isBackupPromptDismissed(userId: string): boolean {
  try {
    return localStorage.getItem(`${DISMISS_PREFIX}${userId}`) === '1'
  } catch {
    return false
  }
}

export function dismissBackupPrompt(userId: string): void {
  try {
    localStorage.setItem(`${DISMISS_PREFIX}${userId}`, '1')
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
