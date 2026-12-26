const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
const BLOCK_COUNT = 6
const BLOCK_LENGTH = 4
const RECOVERY_KEY_REGEX = /\b([A-Z2-9]{4}(?:-[A-Z2-9]{4}){5})\b/i

/**
 * Membuat kode pemulihan acak 24 karakter (120-bit entropi) dengan alfabet
 * tanpa karakter ambigu (0/O/1/I), diformat sebagai XXXX-XXXX-XXXX-XXXX-XXXX-XXXX.
 */
export function generateRecoveryKey(): string {
  const totalChars = BLOCK_COUNT * BLOCK_LENGTH
  const bytes = new Uint8Array(totalChars)
  crypto.getRandomValues(bytes)

  const chars: string[] = []
  for (let i = 0; i < totalChars; i++) {
    chars.push(RECOVERY_ALPHABET[bytes[i] % RECOVERY_ALPHABET.length])
  }

  const blocks: string[] = []
  for (let i = 0; i < totalChars; i += BLOCK_LENGTH) {
    blocks.push(chars.slice(i, i + BLOCK_LENGTH).join(''))
  }
  return blocks.join('-')
}

/**
 * Jika input berbentuk kode pemulihan (dengan spasi/huruf kecil), normalkan
 * ke format kanonik XXXX-XXXX-XXXX-XXXX-XXXX-XXXX. Passphrase biasa dibiarkan utuh.
 */
export function normalizeBackupSecret(input: string): string {
  const trimmed = input.trim()
  const compact = trimmed.replace(/[\s-]+/g, '').toUpperCase()
  if (compact.length === BLOCK_COUNT * BLOCK_LENGTH && /^[A-Z2-9]+$/.test(compact)) {
    const blocks: string[] = []
    for (let i = 0; i < compact.length; i += BLOCK_LENGTH) {
      blocks.push(compact.slice(i, i + BLOCK_LENGTH))
    }
    return blocks.join('-')
  }
  return input
}

export function buildRecoveryKitText(params: {
  username?: string
  recoveryKey: string
  createdAt?: Date
}): string {
  const timestamp = (params.createdAt ?? new Date()).toLocaleString('id-ID', {
    dateStyle: 'full',
    timeStyle: 'short',
  })
  const accountLine = params.username ? `Akun        : @${params.username}` : 'Akun        : Chatify'

  return [
    '====================================================',
    '        CHATIFY - KODE PEMULIHAN KUNCI E2EE         ',
    '====================================================',
    '',
    accountLine,
    `Dibuat pada : ${timestamp}`,
    '',
    'KODE PEMULIHAN ANDA:',
    params.recoveryKey,
    '',
    'PENTING:',
    '- Simpan file ini di tempat yang aman (password manager / penyimpanan pribadi).',
    '- Jangan bagikan kode ini kepada siapa pun.',
    '- Anda dapat menyalin kode di atas atau mengunggah langsung file .txt ini',
    '  saat memulihkan riwayat pesan terenkripsi di perangkat baru.',
    '====================================================',
    '',
  ].join('\n')
}

export function downloadRecoveryKitFile(params: {
  username?: string
  recoveryKey: string
}): void {
  const content = buildRecoveryKitText(params)
  const blob = new Blob([content], { type: 'text/plain;charset=utf-8' })
  const url = URL.createObjectURL(blob)
  const safeUser = (params.username || 'akun').replace(/[^a-zA-Z0-9_-]/g, '')
  const link = document.createElement('a')
  link.href = url
  link.download = `chatify-recovery-key-${safeUser}.txt`
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export function parseRecoveryKitText(content: string): string | null {
  const match = content.match(RECOVERY_KEY_REGEX)
  if (!match) return null
  return match[1].toUpperCase()
}
