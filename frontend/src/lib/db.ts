import Dexie, { type Table } from 'dexie'

export interface StoredIdentityKey {
  userId: string
  publicJwk: JsonWebKey
  privateJwk: JsonWebKey
  updatedAt: number
}

export interface DecryptedMessageRecord {
  id: number
  roomId: string
  userId: string
  username: string
  plaintext: string
  createdAt: string
  updatedAt: number
}

class ChatifyLocalDB extends Dexie {
  identityKeys!: Table<StoredIdentityKey, string>
  decryptedMessages!: Table<DecryptedMessageRecord, number>

  constructor() {
    super('chatify-local-v2')
    this.version(1).stores({
      identityKeys: 'userId',
      decryptedMessages: 'id, roomId, createdAt',
    })
  }
}

export const localDb = new ChatifyLocalDB()

export async function cacheDecryptedMessage(record: Omit<DecryptedMessageRecord, 'updatedAt'>) {
  try {
    await localDb.decryptedMessages.put({
      ...record,
      updatedAt: Date.now(),
    })
  } catch {
    // Abaikan jika IndexedDB tidak tersedia (mode private ketat)
  }
}

export async function cacheDecryptedMessagesBulk(
  records: Array<Omit<DecryptedMessageRecord, 'updatedAt'>>,
) {
  if (records.length === 0) return
  try {
    const now = Date.now()
    await localDb.decryptedMessages.bulkPut(records.map((r) => ({ ...r, updatedAt: now })))
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
}

export async function countDecryptedRoomMessages(roomId: string): Promise<number> {
  try {
    return await localDb.decryptedMessages.where('roomId').equals(roomId).count()
  } catch {
    return 0
  }
}

export async function getOldestCachedRoomMessageId(roomId: string): Promise<number | null> {
  try {
    const allInRoom = await localDb.decryptedMessages.where('roomId').equals(roomId).toArray()
    if (allInRoom.length === 0) return null
    let minId = allInRoom[0].id
    for (let i = 1; i < allInRoom.length; i++) {
      if (allInRoom[i].id < minId) minId = allInRoom[i].id
    }
    return minId
  } catch {
    return null
  }
}

export async function searchDecryptedRoomMessages(
  roomId: string,
  query: string,
  limit = 30,
): Promise<DecryptedMessageRecord[]> {
  const normalized = query.trim().toLowerCase()
  if (normalized.length < 2) return []

  try {
    const allInRoom = await localDb.decryptedMessages.where('roomId').equals(roomId).toArray()
    return allInRoom
      .filter((item) => item.plaintext.toLowerCase().includes(normalized))
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
  } catch {
    return []
  }
}

export async function searchAllDecryptedMessages(
  query: string,
  limit = 20,
): Promise<DecryptedMessageRecord[]> {
  const normalized = query.trim().toLowerCase()
  if (normalized.length < 2) return []

  try {
    const all = await localDb.decryptedMessages.toArray()
    return all
      .filter((item) => item.plaintext.toLowerCase().includes(normalized))
      .sort((a, b) => b.id - a.id)
      .slice(0, limit)
  } catch {
    return []
  }
}

export async function removeDecryptedMessage(messageId: number) {
  if (messageId <= 0) return
  try {
    await localDb.decryptedMessages.delete(messageId)
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
}

export async function clearDecryptedCacheForRoom(roomId: string) {
  try {
    await localDb.decryptedMessages.where('roomId').equals(roomId).delete()
  } catch {
    // Abaikan
  }
}

export async function clearDecryptedMessages() {
  try {
    await localDb.decryptedMessages.clear()
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
}

export async function clearAllLocalData() {
  try {
    await Promise.all([localDb.decryptedMessages.clear(), localDb.identityKeys.clear()])
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
}

export async function purgeForeignAccountLocalData(activeUserId: string) {
  try {
    const storedKeys = await localDb.identityKeys.toArray()
    const foreignUserIds = storedKeys
      .map((entry) => entry.userId)
      .filter((uid) => uid !== activeUserId)

    if (foreignUserIds.length > 0) {
      await Promise.all([
        localDb.identityKeys.bulkDelete(foreignUserIds),
        localDb.decryptedMessages.clear(),
      ])
    }
  } catch {
    // Abaikan jika IndexedDB tidak tersedia
  }
}
