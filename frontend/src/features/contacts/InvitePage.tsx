import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowLeft, Check, MessageCircle, ShieldCheck, UserPlus } from 'lucide-react'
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
    <div className="auth-mesh-bg flex h-full items-center justify-center p-4">
      <div className="animate-fade-up w-full max-w-md overflow-hidden rounded-3xl border border-base-300/80 bg-base-100 shadow-2xl">
        {/* Strip gradien dekoratif */}
        <div className="h-24 bg-linear-to-r from-slate-900 via-teal-800 to-emerald-600" />

        <div className="flex flex-col items-center gap-4 px-6 pb-7 text-center">
          {inviteQuery.isLoading && (
            <div className="py-10">
              <span className="loading loading-spinner loading-lg text-primary" />
            </div>
          )}

          {!inviteQuery.isLoading && data?.isSelf && (
            <div className="pt-6">
              <h2 className="text-xl font-extrabold">Ini Kode Pertemanan Anda</h2>
              <p className="mt-1.5 text-sm text-base-content/65">
                Bagikan tautan ini ke teman Anda agar mereka bisa langsung menambahkan Anda di
                Chatify.
              </p>
            </div>
          )}

          {!inviteQuery.isLoading && !data?.isSelf && !target && (
            <div className="pt-6">
              <h2 className="text-xl font-extrabold">Tautan Undangan Tidak Valid</h2>
              <p className="mt-1.5 text-sm text-base-content/65">
                Pengguna dengan kode{' '}
                <span className="rounded-md bg-base-200 px-1.5 py-0.5 font-mono font-semibold">
                  {code}
                </span>{' '}
                tidak ditemukan atau tidak dapat diakses.
              </p>
            </div>
          )}

          {target && (
            <>
              <div className="-mt-12 rounded-full bg-base-100 p-1.5 shadow-md">
                <Avatar name={displayName} src={target.avatarUrl} size="xl" />
              </div>

              <div>
                <h2 className="text-2xl font-extrabold tracking-tight">{displayName}</h2>
                <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5 text-xs text-base-content/65">
                  <span>@{target.username}</span>
                  <span>·</span>
                  <span className="rounded-md bg-base-200 px-2 py-0.5 font-mono font-semibold text-base-content/80">
                    {target.friendCode}
                  </span>
                </div>
                {target.bio && (
                  <p className="mt-3 rounded-2xl bg-base-200/60 px-4 py-2.5 text-sm text-base-content/80">
                    {target.bio}
                  </p>
                )}
              </div>

              <div className="mt-1 w-full">
                {target.relationStatus === 'none' && (
                  <button
                    type="button"
                    disabled={addMutation.isPending}
                    onClick={() => addMutation.mutate(target.id)}
                    className="btn btn-primary h-11 w-full gap-2 rounded-2xl border-0 bg-linear-to-r from-primary to-secondary font-semibold shadow-md shadow-primary/20"
                  >
                    <UserPlus className="size-4" />
                    Kirim Permintaan Pertemanan
                  </button>
                )}

                {target.relationStatus === 'accepted' && (
                  <button
                    type="button"
                    onClick={() => openChatMutation.mutate(target.id)}
                    className="btn btn-primary h-11 w-full gap-2 rounded-2xl border-0 bg-linear-to-r from-primary to-secondary font-semibold shadow-md shadow-primary/20"
                  >
                    <MessageCircle className="size-4" />
                    Mulai Obrolan
                  </button>
                )}

                {target.relationStatus === 'pending_outgoing' && (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-info/30 bg-info/12 px-4 py-2 text-xs font-semibold text-info">
                    <Check className="size-3.5" />
                    Permintaan pertemanan sudah dikirim
                  </div>
                )}

                {target.relationStatus === 'pending_incoming' && (
                  <Link to="/contacts" className="btn btn-success h-11 w-full rounded-2xl">
                    Lihat Permintaan Masuk di Kontak
                  </Link>
                )}
              </div>

              <p className="inline-flex items-center gap-1.5 text-[11px] text-base-content/55">
                <ShieldCheck className="size-3.5 text-success" />
                Percakapan di Chatify dilindungi enkripsi End-to-End
              </p>
            </>
          )}

          <Link
            to="/contacts"
            className="btn btn-ghost btn-sm gap-1.5 rounded-xl text-base-content/70"
          >
            <ArrowLeft className="size-4" />
            Kembali ke Kontak
          </Link>
        </div>
      </div>
    </div>
  )
}
