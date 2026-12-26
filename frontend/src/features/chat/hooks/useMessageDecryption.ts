import { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { e2eeEngine, isE2EECiphertext } from '../../../lib/crypto/e2ee'
import { cacheDecryptedMessage, removeDecryptedMessage } from '../../../lib/db'
import type { ChatMessage } from '../../../lib/types'

export interface DecryptedMessageState {
  resolvedText: string
  decryptFailed: boolean
  resolvedReplyText: string
  imageLoading: boolean
  imageObjectUrl: string | null
}

export function useMessageDecryption(message: ChatMessage): DecryptedMessageState {
  const isDeleted = Boolean(message.deletedAt)
  const keyGen = useSyncExternalStore(
    e2eeEngine.subscribeKeyGeneration,
    e2eeEngine.getKeyGeneration,
  )

  const needsTextDecrypt =
    !isDeleted && !message.plaintextPreview && isE2EECiphertext(message.content)
  const [decryptedBody, setDecryptedBody] = useState<{
    cipher: string
    text: string
    failed: boolean
  } | null>(null)

  const replyCipher =
    message.replyTo && !message.replyTo.isDeleted && isE2EECiphertext(message.replyTo.content)
      ? message.replyTo.content
      : null
  const [decryptedReply, setDecryptedReply] = useState<{
    cipher: string
    text: string
    failed: boolean
  } | null>(null)

  const encryptedImageUrl =
    !isDeleted &&
    message.type === 'image' &&
    message.attachmentUrl &&
    message.attachmentUrl.endsWith('.enc')
      ? message.attachmentUrl
      : null
  const [decryptedImage, setDecryptedImage] = useState<{
    sourceUrl: string
    blobUrl: string | null
    done: boolean
  } | null>(null)

  const decryptedTextCipherRef = useRef<string | null>(null)
  const decryptedReplyCipherRef = useRef<string | null>(null)
  const resolvedImageRef = useRef<{ url: string; blobUrl: string } | null>(null)

  // Dekripsi teks / nama file pesan + cache ke Dexie untuk pencarian lokal
  useEffect(() => {
    if (isDeleted) {
      if (message.id > 0) {
        void removeDecryptedMessage(message.id)
      }
      return
    }
    if (message.plaintextPreview) return

    if (!needsTextDecrypt) {
      if (message.id > 0 && message.type === 'text') {
        void cacheDecryptedMessage({
          id: message.id,
          roomId: message.roomId,
          userId: message.userId,
          username: message.username,
          plaintext: message.content,
          createdAt: message.createdAt,
        })
      }
      return
    }

    if (decryptedTextCipherRef.current === message.content) {
      return
    }

    let cancelled = false
    const cipher = message.content
    void e2eeEngine
      .decryptForRoom(message.roomId, cipher)
      .then((plain) => {
        if (cancelled) return
        if (plain !== null) {
          decryptedTextCipherRef.current = cipher
          setDecryptedBody({ cipher, text: plain, failed: false })
          if (message.id > 0) {
            void cacheDecryptedMessage({
              id: message.id,
              roomId: message.roomId,
              userId: message.userId,
              username: message.username,
              plaintext: plain,
              createdAt: message.createdAt,
            })
          }
        } else {
          setDecryptedBody({
            cipher,
            text: '🔒 Pesan terenkripsi (kunci belum tersedia di perangkat ini)',
            failed: true,
          })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDecryptedBody({
            cipher,
            text: '🔒 Gagal mendekripsi pesan',
            failed: true,
          })
        }
      })

    return () => {
      cancelled = true
    }
  }, [
    isDeleted,
    needsTextDecrypt,
    message.id,
    message.roomId,
    message.userId,
    message.username,
    message.content,
    message.type,
    message.createdAt,
    message.plaintextPreview,
    keyGen,
  ])

  // Dekripsi cuplikan balasan jika terenkripsi
  useEffect(() => {
    if (!replyCipher) return
    if (decryptedReplyCipherRef.current === replyCipher) return
    let cancelled = false
    void e2eeEngine
      .decryptForRoom(message.roomId, replyCipher)
      .then((plain) => {
        if (!cancelled) {
          if (plain !== null) {
            decryptedReplyCipherRef.current = replyCipher
          }
          setDecryptedReply({
            cipher: replyCipher,
            text: plain ?? '🔒 Pesan terenkripsi',
            failed: plain === null,
          })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDecryptedReply({ cipher: replyCipher, text: '🔒 Pesan terenkripsi', failed: true })
        }
      })
    return () => {
      cancelled = true
    }
  }, [message.roomId, replyCipher, keyGen])

  // Bersihkan ObjectURL saat unmount atau URL lampiran berubah (anti memory leak)
  useEffect(() => {
    return () => {
      if (resolvedImageRef.current) {
        URL.revokeObjectURL(resolvedImageRef.current.blobUrl)
        resolvedImageRef.current = null
      }
    }
  }, [encryptedImageUrl])

  // Dekripsi gambar E2EE (otomatis coba ulang jika kunci baru dipulihkan)
  useEffect(() => {
    if (!encryptedImageUrl) return
    if (resolvedImageRef.current?.url === encryptedImageUrl) return
    let cancelled = false

    void e2eeEngine
      .decryptAttachmentBlob(message.roomId, encryptedImageUrl)
      .then((result) => {
        if (cancelled) return
        if (result) {
          const blobUrl = URL.createObjectURL(result.blob)
          if (resolvedImageRef.current) {
            URL.revokeObjectURL(resolvedImageRef.current.blobUrl)
          }
          resolvedImageRef.current = { url: encryptedImageUrl, blobUrl }
          setDecryptedImage({ sourceUrl: encryptedImageUrl, blobUrl, done: true })
        } else {
          setDecryptedImage({ sourceUrl: encryptedImageUrl, blobUrl: null, done: true })
        }
      })
      .catch(() => {
        if (!cancelled) {
          setDecryptedImage({ sourceUrl: encryptedImageUrl, blobUrl: null, done: true })
        }
      })

    return () => {
      cancelled = true
    }
  }, [message.roomId, encryptedImageUrl, keyGen])

  const resolvedText = isDeleted
    ? ''
    : message.plaintextPreview
      ? message.plaintextPreview
      : needsTextDecrypt
        ? decryptedBody?.cipher === message.content
          ? decryptedBody.text
          : '🔒 Mendekripsi pesan...'
        : message.content

  const decryptFailed =
    needsTextDecrypt && (decryptedBody?.cipher !== message.content || decryptedBody.failed)

  const resolvedReplyText = replyCipher
    ? decryptedReply?.cipher === replyCipher
      ? decryptedReply.text
      : '🔒 Pesan terenkripsi'
    : (message.replyTo?.content ?? '')

  const imageLoading =
    Boolean(encryptedImageUrl) && decryptedImage?.sourceUrl !== encryptedImageUrl
  const imageObjectUrl = encryptedImageUrl
    ? decryptedImage?.sourceUrl === encryptedImageUrl
      ? decryptedImage.blobUrl
      : null
    : message.type === 'image' && !isDeleted
      ? (message.attachmentUrl ?? null)
      : null

  return {
    resolvedText,
    decryptFailed,
    resolvedReplyText,
    imageLoading,
    imageObjectUrl,
  }
}
