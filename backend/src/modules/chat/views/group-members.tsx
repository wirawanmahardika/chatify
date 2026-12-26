import { Html } from '@elysiajs/html';
import { UserAvatar } from '../../../shared/components/avatar';

export function GroupMembersModalContent({
    roomId,
    roomName,
    members,
    currentUserId,
    currentUserRole,
    addableContacts,
}: {
    roomId: string;
    roomName: string;
    members: { userId: string; username: string; avatarUrl?: string | null; role: string }[];
    currentUserId: string;
    currentUserRole: string;
    addableContacts: { id: string; username: string }[];
}) {
    const canManage = currentUserRole === 'owner' || currentUserRole === 'admin';

    return (
        <div class="space-y-4">
            <div>
                <h3 class="font-bold text-base truncate">{roomName}</h3>
                <p class="text-[11px] text-base-content/60">{members.length} anggota terdaftar</p>
            </div>

            <div id="group-member-alert"></div>

            {canManage && addableContacts.length > 0 && (
                <form
                    hx-post={`/group/${roomId}/members`}
                    hx-target="#group-member-alert"
                    class="flex gap-2"
                >
                    <select
                        name="userId"
                        class="select select-bordered bg-base-100 select-sm flex-1 min-w-0 rounded-xl text-xs"
                        required
                    >
                        <option value="" disabled selected>
                            Tambah anggota...
                        </option>
                        {addableContacts.map((c) => (
                            <option value={c.id}>{c.username}</option>
                        ))}
                    </select>
                    <button type="submit" class="btn btn-primary btn-sm rounded-xl shrink-0">
                        Tambah
                    </button>
                </form>
            )}

            <div class="space-y-1.5">
                {members.map((m) => (
                    <div class="flex items-center justify-between gap-2 p-2.5 rounded-xl bg-base-100/70 border border-base-300/70">
                        <div class="flex items-center gap-2.5 min-w-0">
                            <UserAvatar
                                username={m.username}
                                avatarUrl={m.avatarUrl}
                                size="xs"
                                variant="primary"
                            />
                            <div class="min-w-0">
                                <p class="text-sm font-semibold truncate">{m.username}</p>
                                <span class="text-[11px] text-base-content/60 capitalize">
                                    {m.role === 'owner'
                                        ? 'Pemilik'
                                        : m.role === 'admin'
                                          ? 'Admin'
                                          : 'Anggota'}
                                </span>
                            </div>
                        </div>

                        {m.userId === currentUserId ? (
                            <button
                                type="button"
                                class="btn btn-ghost btn-xs rounded-lg text-error hover:bg-error/10 shrink-0"
                                hx-confirm="Keluar dari grup ini?"
                                hx-delete={`/group/${roomId}/members/${m.userId}`}
                            >
                                Keluar
                            </button>
                        ) : (
                            canManage &&
                            m.role !== 'owner' && (
                                <button
                                    type="button"
                                    class="btn btn-ghost btn-xs rounded-lg text-error hover:bg-error/10 shrink-0"
                                    hx-confirm={`Keluarkan ${m.username} dari grup?`}
                                    hx-delete={`/group/${roomId}/members/${m.userId}`}
                                >
                                    Keluarkan
                                </button>
                            )
                        )}
                    </div>
                ))}
            </div>
        </div>
    );
}
