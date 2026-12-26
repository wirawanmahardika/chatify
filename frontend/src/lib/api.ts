import type {
  AuthSessionResponse,
  AuthUser,
  ChatMessage,
  ContactsListResponse,
  E2EERoomBundle,
  GroupMembersResponse,
  PresenceStatus,
  ReactionEmoji,
  RoomDetail,
  RoomSummary,
  SessionInfo,
  UserSearchResult,
} from './types'

export class ApiError extends Error {
  readonly status: number
  readonly fieldErrors?: Record<string, string[]>

  constructor(message: string, status: number, fieldErrors?: Record<string, string[]>) {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.fieldErrors = fieldErrors
  }
}

const DEFAULT_API_ERROR_MESSAGE = 'Terjadi kesalahan pada server, silakan coba lagi'

function parseErrorPayload(
  raw: unknown,
  status: number,
  fallbackMessage = DEFAULT_API_ERROR_MESSAGE,
): ApiError {
  if (raw && typeof raw === 'object') {
    const data = raw as {
      error?: unknown
      fieldErrors?: Record<string, string[]>
    }
    const message = typeof data.error === 'string' && data.error.trim() ? data.error : fallbackMessage
    return new ApiError(message, status, data.fieldErrors)
  }
  return new ApiError(fallbackMessage, status)
}

async function parseErrorResponse(res: Response): Promise<ApiError> {
  try {
    return parseErrorPayload(await res.json(), res.status)
  } catch {
    return new ApiError(DEFAULT_API_ERROR_MESSAGE, res.status)
  }
}

export async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const isFormData = init?.body instanceof FormData
  const headers = new Headers(init?.headers)
  if (!isFormData && init?.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json')
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'same-origin',
  })

  if (!res.ok) {
    throw await parseErrorResponse(res)
  }

  if (res.status === 204) {
    return undefined as T
  }

  return (await res.json()) as T
}

export function apiUploadWithProgress<T>(
  url: string,
  formData: FormData,
  onProgress?: (percent: number) => void,
): Promise<T> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open('POST', url, true)
    xhr.withCredentials = true

    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable && onProgress) {
        onProgress(Math.round((event.loaded / event.total) * 100))
      }
    }

    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText) as T)
        } catch {
          resolve(undefined as T)
        }
      } else {
        try {
          reject(parseErrorPayload(JSON.parse(xhr.responseText), xhr.status, 'Gagal mengunggah berkas'))
        } catch {
          reject(new ApiError('Gagal mengunggah berkas', xhr.status))
        }
      }
    }

    xhr.onerror = () => {
      reject(new ApiError('Koneksi terputus saat mengunggah berkas', 0))
    }

    xhr.send(formData)
  })
}

export const authApi = {
  me: () => apiFetch<AuthSessionResponse>('/api/auth/me'),
  wsToken: () => apiFetch<{ wsToken: string }>('/api/auth/ws-token', { method: 'POST' }),
  login: (body: { identifier: string; password: string }) =>
    apiFetch<AuthSessionResponse>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  register: (body: {
    email: string
    username: string
    displayName?: string
    password: string
  }) =>
    apiFetch<AuthSessionResponse>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  logout: () => apiFetch<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
}

export const profileApi = {
  update: (body: {
    displayName?: string | null
    bio?: string | null
    email?: string | null
    presenceStatus: PresenceStatus
    customStatus?: string | null
  }) =>
    apiFetch<{ user: AuthUser; message: string }>('/api/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  changePassword: (body: {
    currentPassword: string
    newPassword: string
    confirmPassword: string
  }) =>
    apiFetch<{ ok: boolean; message: string }>('/api/profile/password', {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),
  listSessions: () => apiFetch<{ sessions: SessionInfo[] }>('/api/profile/sessions'),
  revokeSession: (sessionId: string) =>
    apiFetch<{ ok: boolean; sessions: SessionInfo[] }>(`/api/profile/sessions/${sessionId}`, {
      method: 'DELETE',
    }),
  revokeOtherSessions: () =>
    apiFetch<{ ok: boolean; revokedCount: number; sessions: SessionInfo[] }>(
      '/api/profile/sessions/revoke-others',
      { method: 'POST' },
    ),
  uploadAvatar: (file: File) => {
    const formData = new FormData()
    formData.set('avatar', file)
    return apiFetch<{ avatarUrl: string; user: AuthUser; message: string }>('/api/profile/avatar', {
      method: 'POST',
      body: formData,
    })
  },
  deleteAvatar: () =>
    apiFetch<{ avatarUrl: null; user: AuthUser; message: string }>('/api/profile/avatar', {
      method: 'DELETE',
    }),
  regenerateFriendCode: () =>
    apiFetch<{ friendCode: string; message: string }>('/api/profile/friend-code/regenerate', {
      method: 'POST',
    }),
  deleteAccount: (password: string) =>
    apiFetch<{ ok: boolean; message: string }>('/api/profile/delete-account', {
      method: 'POST',
      body: JSON.stringify({ password }),
    }),
}

export const contactsApi = {
  list: () => apiFetch<ContactsListResponse>('/api/contacts'),
  search: (q: string) =>
    apiFetch<{ results: UserSearchResult[]; hint?: string }>(
      `/api/contacts/search?q=${encodeURIComponent(q)}`,
    ),
  invitePreview: (code: string) =>
    apiFetch<{ target: UserSearchResult | null; isSelf: boolean }>(
      `/api/contacts/invite/${encodeURIComponent(code)}`,
    ),
  sendRequest: (id: string) =>
    apiFetch<{ ok: boolean; message: string }>('/api/contacts/requests', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
  respondRequest: (id: string, status: 'accepted' | 'rejected' | 'blocked') =>
    apiFetch<{ ok: boolean }>(`/api/contacts/requests/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),
  cancelRequest: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/contacts/requests/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  block: (id: string) =>
    apiFetch<{ ok: boolean }>('/api/contacts/block', {
      method: 'POST',
      body: JSON.stringify({ id }),
    }),
  unblock: (id: string) =>
    apiFetch<{ ok: boolean }>(`/api/contacts/block/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
}

export const roomsApi = {
  list: () => apiFetch<{ rooms: RoomSummary[] }>('/api/rooms'),
  get: (roomId: string) => apiFetch<{ room: RoomDetail }>(`/api/rooms/${roomId}`),
  openDirect: (targetUserId: string) =>
    apiFetch<{ roomId: string; created: boolean; room: RoomDetail }>('/api/rooms/direct', {
      method: 'POST',
      body: JSON.stringify({ targetUserId }),
    }),
  createGroup: (body: { name: string; memberIds?: string[] }) =>
    apiFetch<{ roomId: string; room: RoomDetail }>('/api/rooms/group', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  markRead: (roomId: string) =>
    apiFetch<{ ok: boolean; readAt: string }>(`/api/rooms/${roomId}/read`, { method: 'POST' }),
  toggleMute: (roomId: string) =>
    apiFetch<{ ok: boolean; isMuted: boolean }>(`/api/rooms/${roomId}/mute`, { method: 'POST' }),
  getMembers: (roomId: string) => apiFetch<GroupMembersResponse>(`/api/rooms/${roomId}/members`),
  addMember: (roomId: string, userId: string) =>
    apiFetch<{ ok: boolean; message: string }>(`/api/rooms/${roomId}/members`, {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),
  removeMember: (roomId: string, userId: string) =>
    apiFetch<{ ok: boolean }>(`/api/rooms/${roomId}/members/${encodeURIComponent(userId)}`, {
      method: 'DELETE',
    }),
  getMessages: (roomId: string, params?: { beforeId?: number; limit?: number }) => {
    const qs = new URLSearchParams()
    if (params?.beforeId) qs.set('beforeId', String(params.beforeId))
    if (params?.limit) qs.set('limit', String(params.limit))
    const query = qs.toString()
    return apiFetch<{ messages: ChatMessage[]; hasMore: boolean; nextCursor: number | null }>(
      `/api/rooms/${roomId}/messages${query ? `?${query}` : ''}`,
    )
  },
  uploadAttachment: (roomId: string, formData: FormData, onProgress?: (percent: number) => void) =>
    apiUploadWithProgress<{ message: ChatMessage }>(
      `/api/rooms/${roomId}/upload`,
      formData,
      onProgress,
    ),
}

export const messagesApi = {
  edit: (messageId: number, content: string) =>
    apiFetch<{ message: ChatMessage }>(`/api/messages/${messageId}`, {
      method: 'PATCH',
      body: JSON.stringify({ content }),
    }),
  remove: (messageId: number) =>
    apiFetch<{ message: ChatMessage }>(`/api/messages/${messageId}`, { method: 'DELETE' }),
  react: (messageId: number, emoji: ReactionEmoji) =>
    apiFetch<{ message: ChatMessage }>(`/api/messages/${messageId}/react`, {
      method: 'POST',
      body: JSON.stringify({ emoji }),
    }),
}

export const e2eeApi = {
  me: () =>
    apiFetch<{ userId: string; publicKey: string | null; hasBackup: boolean }>('/api/e2ee/me'),
  backup: () => apiFetch<{ encryptedPrivateKey: string | null }>('/api/e2ee/backup'),
  saveKeys: (body: { publicKey: string; encryptedPrivateKey?: string | null }) =>
    apiFetch<{ ok: boolean }>('/api/e2ee/keys', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  resetKeys: (publicKey: string) =>
    apiFetch<{ ok: boolean; rotatedRooms: number }>('/api/e2ee/reset', {
      method: 'POST',
      body: JSON.stringify({ publicKey }),
    }),
  getRoomBundle: (roomId: string) => apiFetch<E2EERoomBundle>(`/api/e2ee/rooms/${roomId}`),
  distributeRoomKeys: (
    roomId: string,
    keys: Array<{
      userId: string
      encryptedKey: string
      senderPublicKey: string
      keyVersion: number
    }>,
  ) =>
    apiFetch<{ ok: boolean; count: number; conflict?: boolean }>(`/api/e2ee/rooms/${roomId}/keys`, {
      method: 'POST',
      body: JSON.stringify({ keys }),
    }),
}
