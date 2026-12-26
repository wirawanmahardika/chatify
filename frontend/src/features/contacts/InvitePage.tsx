import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, MessageCircle, UserPlus } from 'lucide-react'
import { Link, useNavigate, useParams } from 'react-router'
import { ApiError, contactsApi, roomsApi } from '../../lib/api'
import { Avatar } from '../../shared/components/Avatar'
import { useUiStore } from '../../shared/stores/uiStore'
import { getDisplayName } from '../../shared/utils/format'

export function InvitePage() {
  const { code = '' } = useParams()
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const pushToast = useUiStore((s) => s.pushToast)

  const inviteQuery = useQuery({
    queryKey: ['invite', code],
    queryFn: () => contactsApi.invitePreview(code),
    enabled: Boolean(code),
  })

  const addMutation = useMutation({
    mutationFn: (id: string) => contactsApi.sendRequest(id),
    onSuccess: (res) => {
      pushToast('success', res.message)
      void queryClient.invalidateQueries({ queryKey: ['invite', code] })
      void queryClient.invalidateQueries({ queryKey: ['contacts'] })
    },
    onError: (err) => pushToast('error', err instanceof ApiError ? err.message : 'Gagal mengirim permintaan'),
  })

  const openChatMutation = useMutation({
    mutationFn: (id: string) => roomsApi.openDirect(id),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: ['rooms'] })
      navigate(`/?room=${encodeURIComponent(res.roomId)}`)
    },
  })

  const data = inviteQuery.data
  const target = data?.target
  const displayName = target ? getDisplayName(target.displayName, target.username) : ''

  return (
    <div className="flex h-full items-center justify-center bg-base-200/60 p-4">
      <div className="card w-full max-w-md border border-base-300 bg-base-100 shadow-lg">
        <div className="card-body items-center gap-4 text-center">
          {inviteQuery.isLoading && (
            <span className="loading loading-spinner loading-lg text-primary" />
          )}

          {!inviteQuery.isLoading && data?.isSelf && (
            <>
              <h2 className="text-xl font-bold">Ini Kode Pertemanan Anda</h2>
              <p className="text-sm text-base-content/65">
                Bagikan tautan ini ke teman Anda agar mereka bisa langsung menambahkan Anda.
              </p>
            </>
          )}

          {!inviteQuery.isLoading && !data?.isSelf && !target && (
            <>
              <h2 className="text-xl font-bold">Tautan Undangan Tidak Valid</h2>
              <p className="text-sm text-base-content/65">
                Pengguna dengan kode <span className="font-mono font-semibold">{code}</span> tidak
                ditemukan atau tidak dapat diakses.
              </p>
            </>
          )}

          {target && (
            <>
              <Avatar name={displayName} src={target.avatarUrl} size="xl" />
              <div>
                <h2 className="text-xl font-bold">{displayName}</h2>
                <p className="text-sm text-base-content/65">
                  @{target.username} · <span className="font-mono">{target.friendCode}</span>
                </p>
                {target.bio && <p className="mt-2 text-sm text-base-content/80">{target.bio}</p>}
              </div>

              {target.relationStatus === 'none' && (
                <button
                  type="button"
                  disabled={addMutation.isPending}
                  onClick={() => addMutation.mutate(target.id)}
                  className="btn btn-primary w-full gap-2"
                >
                  <UserPlus className="size-4" />
                  Kirim Permintaan Pertemanan
                </button>
              )}

              {target.relationStatus === 'accepted' && (
                <button
                  type="button"
                  onClick={() => openChatMutation.mutate(target.id)}
                  className="btn btn-primary w-full gap-2"
                >
                  <MessageCircle className="size-4" />
                  Mulai Obrolan
                </button>
              )}

              {target.relationStatus === 'pending_outgoing' && (
                <div className="badge badge-info gap-1.5 py-3 px-4">
                  <Check className="size-3.5" />
                  Permintaan sudah dikirim
                </div>
              )}

              {target.relationStatus === 'pending_incoming' && (
                <Link to="/contacts" className="btn btn-success w-full">
                  Lihat Permintaan Masuk di Kontak
                </Link>
              )}
            </>
          )}

          <Link to="/contacts" className="btn btn-ghost btn-sm gap-1.5">
            <ArrowLeft className="size-4" />
            Kembali ke Kontak
          </Link>
        </div>
      </div>
    </div>
  )
}
