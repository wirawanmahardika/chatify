import { e2eeApi } from '../api'
import { localDb } from '../db'
import { normalizeBackupSecret } from './recoveryKey'

export const E2E_CIPHER_REGEX = /^e2e:v([1-9]\d*):/
const E2E_BLOB_MAGIC = [0x45, 0x32, 0x45, 0x31] // "E2E1"
const PBKDF2_ITERATIONS = 600_000

export type E2EEState = 'idle' | 'ready' | 'needs_restore' | 'needs_device_choice' | 'unsupported'

export class E2EEError extends Error {
  readonly code: 'UNSUPPORTED' | 'NEEDS_RESTORE' | 'NEEDS_DEVICE_CHOICE' | 'CRYPTO_FAILED'

  constructor(
    message: string,
    code: 'UNSUPPORTED' | 'NEEDS_RESTORE' | 'NEEDS_DEVICE_CHOICE' | 'CRYPTO_FAILED',
  ) {
    super(message)
    this.name = 'E2EEError'
    this.code = code
  }
}

interface IdentityHandle {
  userId: string
  publicKeyStr: string
  publicJwk: JsonWebKey
  privateJwk: JsonWebKey
  privateKey: CryptoKey
}

type StatusListener = (state: E2EEState) => void
type GenerationListener = () => void

let currentStatus: E2EEState = 'idle'
let keyGeneration = 0
let identityCache: IdentityHandle | null = null
let identityInflight: Promise<IdentityHandle | null> | null = null
const roomKeyCache = new Map<string, CryptoKey>()
const roomCurrentVersionCache = new Map<string, number>()
const roomKeyInflight = new Map<string, Promise<{ key: CryptoKey; version: number } | null>>()
const statusListeners = new Set<StatusListener>()
const generationListeners = new Set<GenerationListener>()

function bumpKeyGeneration() {
  keyGeneration += 1
  for (const listener of generationListeners) {
    listener()
  }
}

function setStatus(next: E2EEState) {
  if (currentStatus === next) return
  currentStatus = next
  for (const listener of statusListeners) {
    listener(next)
  }
  if (next === 'ready') {
    bumpKeyGeneration()
  }
}

function bytesToBase64(bytes: Uint8Array | ArrayBuffer): string {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let binary = ''
  const chunk = 0x8000
  for (let i = 0; i < arr.byteLength; i += chunk) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunk))
  }
  return btoa(binary)
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
  const binary = atob(b64)
  const buffer = new ArrayBuffer(binary.length)
  const bytes = new Uint8Array(buffer)
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i)
  }
  return bytes
}

export function isE2EECiphertext(value: string): boolean {
  return E2E_CIPHER_REGEX.test(value)
}

async function deriveBackupKey(
  passphrase: string,
  saltBytes: Uint8Array<ArrayBuffer>,
  iterations = PBKDF2_ITERATIONS,
): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  )
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: saltBytes,
      iterations,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function deriveWrappingKey(
  myPrivateKey: CryptoKey,
  peerPublicKeyStr: string,
): Promise<CryptoKey> {
  const peerJwk = JSON.parse(peerPublicKeyStr) as JsonWebKey
  const peerPublicKey = await crypto.subtle.importKey(
    'jwk',
    peerJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  )
  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPublicKey },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}

async function wrapRoomKeyForMember(
  roomKeyRaw: ArrayBuffer,
  myPrivateKey: CryptoKey,
  memberPublicKeyStr: string,
): Promise<string> {
  const wrappingKey = await deriveWrappingKey(myPrivateKey, memberPublicKeyStr)
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrappingKey, roomKeyRaw)
  return `${bytesToBase64(iv)}:${bytesToBase64(encrypted)}`
}

async function unwrapRoomKey(
  encryptedKeyStr: string,
  myPrivateKey: CryptoKey,
  senderPublicKeyStr: string,
): Promise<CryptoKey> {
  const [ivB64, cipherB64] = encryptedKeyStr.split(':')
  if (!ivB64 || !cipherB64) {
    throw new Error('Format kunci ruang tidak valid')
  }
  const wrappingKey = await deriveWrappingKey(myPrivateKey, senderPublicKeyStr)
  const rawKey = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
    wrappingKey,
    base64ToBytes(cipherB64),
  )
  return crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ])
}

export const e2eeEngine = {
  getStatus(): E2EEState {
    return currentStatus
  },

  subscribeStatus(listener: StatusListener): () => void {
    statusListeners.add(listener)
    listener(currentStatus)
    return () => {
      statusListeners.delete(listener)
    }
  },

  getKeyGeneration(): number {
    return keyGeneration
  },

  subscribeKeyGeneration(listener: GenerationListener): () => void {
    generationListeners.add(listener)
    return () => {
      generationListeners.delete(listener)
    }
  },

  clearMemoryCache(): void {
    identityCache = null
    identityInflight = null
    roomKeyCache.clear()
    roomCurrentVersionCache.clear()
    roomKeyInflight.clear()
    setStatus('idle')
  },

  invalidateRoomCache(roomId: string): void {
    roomCurrentVersionCache.delete(roomId)
    for (const key of Array.from(roomKeyCache.keys())) {
      if (key.startsWith(`${roomId}:`)) {
        roomKeyCache.delete(key)
      }
    }
    bumpKeyGeneration()
  },

  async ensureIdentityKey(): Promise<IdentityHandle | null> {
    if (!window.crypto?.subtle) {
      setStatus('unsupported')
      return null
    }
    if (identityCache) {
      setStatus('ready')
      return identityCache
    }
    if (identityInflight) return identityInflight

    identityInflight = (async () => {
      const me = await e2eeApi.me()
      const stored = await localDb.identityKeys.get(me.userId)

      if (!stored?.privateJwk || !stored?.publicJwk) {
        // Jika server sudah memiliki backup -> minta pengguna memasukkan passphrase pemulihan
        if (me.hasBackup) {
          setStatus('needs_restore')
          return null
        }
        // Jika server sudah memiliki publicKey tapi TANPA backup -> jangan timpa diam-diam!
        if (me.publicKey) {
          setStatus('needs_device_choice')
          return null
        }

        // Pertama kali akun memakai E2EE -> buat pasangan kunci baru
        const keyPair = await crypto.subtle.generateKey(
          { name: 'ECDH', namedCurve: 'P-256' },
          true,
          ['deriveKey'],
        )
        const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey)
        const privateJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey)
        const publicKeyStr = JSON.stringify(publicJwk)

        await e2eeApi.saveKeys({ publicKey: publicKeyStr })
        await localDb.identityKeys.put({
          userId: me.userId,
          publicJwk,
          privateJwk,
          updatedAt: Date.now(),
        })

        const privateKey = await crypto.subtle.importKey(
          'jwk',
          privateJwk,
          { name: 'ECDH', namedCurve: 'P-256' },
          false,
          ['deriveKey'],
        )
        identityCache = {
          userId: me.userId,
          publicKeyStr,
          publicJwk,
          privateJwk,
          privateKey,
        }
        setStatus('ready')
        return identityCache
      }

      const publicKeyStr = JSON.stringify(stored.publicJwk)
      if (!me.publicKey) {
        await e2eeApi.saveKeys({ publicKey: publicKeyStr })
      } else if (me.publicKey !== publicKeyStr) {
        // Kunci lokal tidak cocok dengan kunci server (mis. akun di-reset di perangkat lain)
        setStatus(me.hasBackup ? 'needs_restore' : 'needs_device_choice')
        return null
      }

      const privateKey = await crypto.subtle.importKey(
        'jwk',
        stored.privateJwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        ['deriveKey'],
      )
      identityCache = {
        userId: me.userId,
        publicKeyStr,
        publicJwk: stored.publicJwk,
        privateJwk: stored.privateJwk,
        privateKey,
      }
      setStatus('ready')
      return identityCache
    })()

    try {
      return await identityInflight
    } finally {
      identityInflight = null
    }
  },

  async createKeyBackup(passphrase: string): Promise<void> {
    const secret = normalizeBackupSecret(passphrase)
    if (secret.length < 8) {
      throw new E2EEError('Passphrase pemulihan minimal 8 karakter', 'CRYPTO_FAILED')
    }
    const identity = await this.ensureIdentityKey()
    if (!identity) {
      throw new E2EEError('Kunci identitas belum tersedia di perangkat ini', 'NEEDS_RESTORE')
    }

    const salt = crypto.getRandomValues(new Uint8Array(16))
    const iv = crypto.getRandomValues(new Uint8Array(12))
    const wrappingKey = await deriveBackupKey(secret, salt, PBKDF2_ITERATIONS)

    const payload = new TextEncoder().encode(
      JSON.stringify({
        publicJwk: identity.publicJwk,
        privateJwk: identity.privateJwk,
      }),
    )
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrappingKey, payload)

    const envelope = JSON.stringify({
      v: 1,
      iter: PBKDF2_ITERATIONS,
      salt: bytesToBase64(salt),
      iv: bytesToBase64(iv),
      cipher: bytesToBase64(cipher),
    })

    await e2eeApi.saveKeys({
      publicKey: identity.publicKeyStr,
      encryptedPrivateKey: envelope,
    })
  },

  async restoreKeyBackup(passphrase: string): Promise<void> {
    const secret = normalizeBackupSecret(passphrase)
    if (!secret) {
      throw new E2EEError('Passphrase atau kode pemulihan wajib diisi', 'CRYPTO_FAILED')
    }
    const [me, backupData] = await Promise.all([e2eeApi.me(), e2eeApi.backup()])
    if (!backupData.encryptedPrivateKey) {
      throw new E2EEError('Belum ada cadangan kunci tersimpan untuk akun ini', 'CRYPTO_FAILED')
    }

    let envelope: { salt: string; iv: string; cipher: string; iter?: number }
    try {
      envelope = JSON.parse(backupData.encryptedPrivateKey)
    } catch {
      throw new E2EEError('Format cadangan kunci tidak valid', 'CRYPTO_FAILED')
    }

    const salt = base64ToBytes(envelope.salt)
    const iv = base64ToBytes(envelope.iv)
    const cipher = base64ToBytes(envelope.cipher)
    const rawIter = Number(envelope.iter) || PBKDF2_ITERATIONS
    const iter = Math.min(Math.max(rawIter, 100_000), 2_000_000)

    const wrappingKey = await deriveBackupKey(secret, salt, iter)
    let decrypted: ArrayBuffer
    try {
      decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, wrappingKey, cipher)
    } catch {
      throw new E2EEError('Passphrase atau kode pemulihan salah', 'CRYPTO_FAILED')
    }

    const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as {
      publicJwk?: JsonWebKey
      privateJwk?: JsonWebKey
    }
    if (!parsed.publicJwk || !parsed.privateJwk) {
      throw new E2EEError('Isi cadangan kunci rusak', 'CRYPTO_FAILED')
    }

    await localDb.identityKeys.put({
      userId: me.userId,
      publicJwk: parsed.publicJwk,
      privateJwk: parsed.privateJwk,
      updatedAt: Date.now(),
    })

    this.clearMemoryCache()
    await this.ensureIdentityKey()
  },

  async resetIdentityKey(): Promise<number> {
    if (!window.crypto?.subtle) {
      throw new E2EEError('Web Crypto API tidak tersedia di browser ini', 'UNSUPPORTED')
    }
    const me = await e2eeApi.me()
    const keyPair = await crypto.subtle.generateKey(
      { name: 'ECDH', namedCurve: 'P-256' },
      true,
      ['deriveKey'],
    )
    const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey)
    const privateJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey)
    const publicKeyStr = JSON.stringify(publicJwk)

    const { rotatedRooms } = await e2eeApi.resetKeys(publicKeyStr)
    await localDb.identityKeys.put({
      userId: me.userId,
      publicJwk,
      privateJwk,
      updatedAt: Date.now(),
    })

    this.clearMemoryCache()
    await this.ensureIdentityKey()
    return rotatedRooms
  },

  async ensureRoomKey(
    roomId: string,
    requestedVersion: number | null = null,
  ): Promise<{ key: CryptoKey; version: number } | null> {
    if (requestedVersion !== null) {
      const cached = roomKeyCache.get(`${roomId}:${requestedVersion}`)
      if (cached) return { key: cached, version: requestedVersion }
    } else {
      const currentVer = roomCurrentVersionCache.get(roomId)
      if (currentVer !== undefined) {
        const cached = roomKeyCache.get(`${roomId}:${currentVer}`)
        if (cached) return { key: cached, version: currentVer }
      }
    }

    const inflightKey = `${roomId}:${requestedVersion ?? 'current'}`
    const existing = roomKeyInflight.get(inflightKey)
    if (existing) return existing

    const promise = (async () => {
      const identity = await this.ensureIdentityKey()
      if (!identity) return null

      const bundle = await e2eeApi.getRoomBundle(roomId)
      const currentVersion = Number(bundle.currentKeyVersion) || 1
      roomCurrentVersionCache.set(roomId, currentVersion)

      const allKeys = bundle.myRoomKeys.length
        ? bundle.myRoomKeys
        : bundle.myRoomKey
          ? [bundle.myRoomKey]
          : []

      for (const item of allKeys) {
        const ver = Number(item.keyVersion) || 1
        const cacheKey = `${roomId}:${ver}`
        if (roomKeyCache.has(cacheKey)) continue
        try {
          const unwrapped = await unwrapRoomKey(
            item.encryptedKey,
            identity.privateKey,
            item.senderPublicKey,
          )
          roomKeyCache.set(cacheKey, unwrapped)
        } catch {
          // Lewati versi kunci yang tidak cocok dengan identitas saat ini
        }
      }

      if (requestedVersion !== null) {
        const targetKey = roomKeyCache.get(`${roomId}:${requestedVersion}`) ?? null
        return targetKey ? { key: targetKey, version: requestedVersion } : null
      }

      const currentCacheKey = `${roomId}:${currentVersion}`
      let currentKey = roomKeyCache.get(currentCacheKey) ?? null
      const createdFreshKey = !currentKey

      if (!currentKey) {
        currentKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
          'encrypt',
          'decrypt',
        ])
      }

      const missingMembers = bundle.members.filter(
        (m) => m.publicKey && (!m.hasRoomKey || createdFreshKey),
      )
      if (missingMembers.length > 0) {
        const rawKey = await crypto.subtle.exportKey('raw', currentKey)
        const keysPayload: Array<{
          userId: string
          encryptedKey: string
          senderPublicKey: string
          keyVersion: number
        }> = []

        for (const member of missingMembers) {
          if (!member.publicKey) continue
          const encryptedKey = await wrapRoomKeyForMember(
            rawKey,
            identity.privateKey,
            member.publicKey,
          )
          keysPayload.push({
            userId: member.userId,
            encryptedKey,
            senderPublicKey: identity.publicKeyStr,
            keyVersion: currentVersion,
          })
        }

        if (keysPayload.length > 0) {
          const distResult = await e2eeApi.distributeRoomKeys(roomId, keysPayload)
          if (createdFreshKey && (distResult.conflict || distResult.count === 0)) {
            // Anggota lain lebih dulu membuat kunci untuk versi ini: ambil ulang kunci pemenang
            const refreshedBundle = await e2eeApi.getRoomBundle(roomId)
            const refreshedVersion = Number(refreshedBundle.currentKeyVersion) || currentVersion
            roomCurrentVersionCache.set(roomId, refreshedVersion)
            const winningEntry =
              refreshedBundle.myRoomKeys.find(
                (k) => (Number(k.keyVersion) || 1) === refreshedVersion,
              ) ?? refreshedBundle.myRoomKey

            if (!winningEntry) {
              return null
            }

            try {
              const unwrappedWinner = await unwrapRoomKey(
                winningEntry.encryptedKey,
                identity.privateKey,
                winningEntry.senderPublicKey,
              )
              roomKeyCache.set(`${roomId}:${refreshedVersion}`, unwrappedWinner)
              return { key: unwrappedWinner, version: refreshedVersion }
            } catch {
              return null
            }
          }
        }
      }

      if (createdFreshKey) {
        roomKeyCache.set(currentCacheKey, currentKey)
      }

      return { key: currentKey, version: currentVersion }
    })()

    roomKeyInflight.set(inflightKey, promise)
    try {
      return await promise
    } finally {
      roomKeyInflight.delete(inflightKey)
    }
  },

  /**
   * Enkripsi teks untuk ruang obrolan. TIDAK PERNAH fallback diam-diam ke plaintext:
   * melempar `E2EEError` jika kunci belum siap atau browser tidak mendukung Web Crypto.
   */
  async encryptForRoom(roomId: string, plaintext: string): Promise<string> {
    if (!window.crypto?.subtle) {
      throw new E2EEError(
        'Browser ini tidak mendukung enkripsi end-to-end (Web Crypto API).',
        'UNSUPPORTED',
      )
    }
    const entry = await this.ensureRoomKey(roomId)
    if (!entry) {
      if (currentStatus === 'needs_restore') {
        throw new E2EEError(
          'Pulihkan kunci E2EE dengan passphrase terlebih dahulu sebelum mengirim pesan.',
          'NEEDS_RESTORE',
        )
      }
      if (currentStatus === 'needs_device_choice') {
        throw new E2EEError(
          'Kunci E2EE akun Anda ada di perangkat lain. Reset kunci E2EE jika ingin mulai baru di perangkat ini.',
          'NEEDS_DEVICE_CHOICE',
        )
      }
      throw new E2EEError('Kunci ruang E2EE belum siap. Coba lagi sebentar.', 'CRYPTO_FAILED')
    }

    const iv = crypto.getRandomValues(new Uint8Array(12))
    const encoded = new TextEncoder().encode(plaintext)
    const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, entry.key, encoded)
    return `e2e:v${entry.version}:${bytesToBase64(iv)}:${bytesToBase64(cipher)}`
  },

  async decryptForRoom(roomId: string, envelope: string): Promise<string | null> {
    const match = envelope.match(E2E_CIPHER_REGEX)
    if (!match) return envelope

    const version = Number(match[1])
    const payload = envelope.slice(match[0].length)
    const [ivB64, cipherB64] = payload.split(':')
    if (!ivB64 || !cipherB64) return null

    const entry = await this.ensureRoomKey(roomId, version)
    if (!entry) return null

    try {
      const decrypted = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
        entry.key,
        base64ToBytes(cipherB64),
      )
      return new TextDecoder().decode(decrypted)
    } catch {
      return null
    }
  },

  async encryptAttachmentForRoom(roomId: string, file: File): Promise<Uint8Array<ArrayBuffer>> {
    const entry = await this.ensureRoomKey(roomId)
    if (!entry) {
      throw new E2EEError(
        'Kunci E2EE belum siap. Pulihkan kunci terlebih dahulu sebelum mengirim lampiran.',
        currentStatus === 'needs_restore' ? 'NEEDS_RESTORE' : 'CRYPTO_FAILED',
      )
    }

    const normalizedMime = (file.type || 'application/octet-stream')
      .split(';')[0]
      .trim()
      .toLowerCase()
    const metaBytes = new TextEncoder().encode(
      JSON.stringify({
        name: file.name || 'lampiran',
        mime: normalizedMime,
      }),
    )
    if (metaBytes.byteLength > 65535) {
      throw new E2EEError('Metadata nama berkas terlalu panjang', 'CRYPTO_FAILED')
    }

    const fileBytes = new Uint8Array(await file.arrayBuffer())
    const plainPayload = new Uint8Array(2 + metaBytes.byteLength + fileBytes.byteLength)
    new DataView(plainPayload.buffer).setUint16(0, metaBytes.byteLength, false)
    plainPayload.set(metaBytes, 2)
    plainPayload.set(fileBytes, 2 + metaBytes.byteLength)

    const iv = crypto.getRandomValues(new Uint8Array(12))
    const cipherBuffer = await crypto.subtle.encrypt(
      { name: 'AES-GCM', iv },
      entry.key,
      plainPayload,
    )
    const cipherBytes = new Uint8Array(cipherBuffer)

    const outBuffer = new ArrayBuffer(4 + 4 + 12 + cipherBytes.byteLength)
    const output = new Uint8Array(outBuffer)
    output.set(E2E_BLOB_MAGIC, 0)
    new DataView(outBuffer).setUint32(4, entry.version, false)
    output.set(iv, 8)
    output.set(cipherBytes, 20)
    return output
  },

  async decryptAttachmentBlob(
    roomId: string,
    url: string,
  ): Promise<{ blob: Blob; name: string; mime: string } | null> {
    const res = await fetch(url, { credentials: 'same-origin' })
    if (!res.ok) throw new Error('Gagal mengunduh lampiran terenkripsi')

    const bytes = new Uint8Array(await res.arrayBuffer())
    if (bytes.byteLength <= 20) throw new Error('Berkas terenkripsi rusak')
    for (let i = 0; i < E2E_BLOB_MAGIC.length; i++) {
      if (bytes[i] !== E2E_BLOB_MAGIC[i]) {
        throw new Error('Header berkas terenkripsi tidak valid')
      }
    }

    const version = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
      4,
      false,
    )
    const iv = bytes.slice(8, 20)
    const cipher = bytes.slice(20)

    const entry = await this.ensureRoomKey(roomId, version)
    if (!entry) return null

    const decryptedBuffer = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv },
      entry.key,
      cipher,
    )
    const plain = new Uint8Array(decryptedBuffer)
    if (plain.byteLength < 2) throw new Error('Payload lampiran rusak')

    const metaLen = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint16(
      0,
      false,
    )
    if (2 + metaLen > plain.byteLength) throw new Error('Metadata lampiran rusak')

    const meta = JSON.parse(new TextDecoder().decode(plain.slice(2, 2 + metaLen))) as {
      name?: string
      mime?: string
    }
    const fileBytes = plain.slice(2 + metaLen)
    const mime = typeof meta.mime === 'string' ? meta.mime : 'application/octet-stream'
    const name = typeof meta.name === 'string' && meta.name ? meta.name : 'lampiran'
    return {
      blob: new Blob([fileBytes], { type: mime }),
      name,
      mime,
    }
  },
}
