import { Html } from '@elysiajs/html';
import { UserAvatar } from '../../shared/components/avatar';
import {
    DesktopNavigation,
    MobileNavigation,
    ThemeToggleButton,
} from '../../shared/components/navigation';
import { Layout, type Scripts } from '../../shared/views/layout';
import type { PresenceStatus, Session, User } from '../auth/model';

const PRESENCE_META: Record<PresenceStatus, { label: string; dotClass: string }> = {
    online: { label: 'Online', dotClass: 'bg-success' },
    idle: { label: 'Diam (Idle)', dotClass: 'bg-warning' },
    dnd: { label: 'Jangan Ganggu', dotClass: 'bg-error' },
    offline: { label: 'Offline', dotClass: 'bg-base-content/40' },
};

const HTMX_ERROR_SWAP = {
    'hx-status:400': 'swap:innerHTML',
    'hx-status:401': 'swap:innerHTML',
    'hx-status:422': 'swap:innerHTML',
    'hx-status:500': 'swap:innerHTML',
};

function formatUserAgent(ua?: string | null): string {
    if (!ua) return 'Perangkat tidak dikenal';
    if (ua.includes('Mobile') || ua.includes('Android') || ua.includes('iPhone')) {
        return `Perangkat Seluler (${ua.slice(0, 48)}${ua.length > 48 ? '...' : ''})`;
    }
    return `Browser Desktop (${ua.slice(0, 48)}${ua.length > 48 ? '...' : ''})`;
}

export function ActiveSessionsList({
    sessions,
    currentSessionId,
}: {
    sessions: Session[];
    currentSessionId: string | null;
}) {
    const hasOtherSessions = sessions.some((s) => s.id !== currentSessionId);

    return (
        <div id="active-sessions-list" class="space-y-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
                <p class="text-xs text-base-content/60">
                    Total {sessions.length} sesi aktif pada akun Anda
                </p>
                {hasOtherSessions && (
                    <button
                        type="button"
                        hx-post="/profile/sessions/revoke-others"
                        hx-target="#active-sessions-list"
                        hx-swap="outerHTML"
                        hx-confirm="Keluarkan semua perangkat lain?"
                        class="btn btn-ghost btn-xs rounded-lg text-error hover:bg-error/10"
                    >
                        Keluarkan Sesi Lain
                    </button>
                )}
            </div>

            <div class="space-y-2.5">
                {sessions.map((sess) => {
                    const isCurrent = sess.id === currentSessionId;
                    return (
                        <div class="rounded-xl bg-base-100/80 border border-base-300/70 p-3.5 flex items-start sm:items-center justify-between gap-2.5">
                            <div class="min-w-0 flex-1 space-y-0.5">
                                <div class="flex items-center gap-2 min-w-0">
                                    <p class="text-sm font-semibold truncate">
                                        {formatUserAgent(sess.userAgent)}
                                    </p>
                                    {isCurrent && (
                                        <span class="badge badge-success badge-xs rounded-md font-medium shrink-0 whitespace-nowrap">
                                            Sesi Ini
                                        </span>
                                    )}
                                </div>
                                <p class="text-xs text-base-content/60 wrap-break-word">
                                    IP: {sess.ipAddress || 'Tidak diketahui'} • Aktif:{' '}
                                    {new Date(sess.lastActiveAt).toLocaleString('id-ID', {
                                        dateStyle: 'medium',
                                        timeStyle: 'short',
                                    })}
                                </p>
                            </div>
                            {!isCurrent && (
                                <button
                                    type="button"
                                    hx-delete={`/profile/sessions/${sess.id}`}
                                    hx-target="#active-sessions-list"
                                    hx-swap="outerHTML"
                                    hx-confirm="Cabut sesi perangkat ini?"
                                    class="btn btn-ghost btn-xs rounded-lg text-error hover:bg-error/10 shrink-0"
                                >
                                    Cabut
                                </button>
                            )}
                        </div>
                    );
                })}
            </div>
        </div>
    );
}

export function ProfilePage({
    user,
    sessions = [],
    currentSessionId = null,
}: {
    user: User;
    sessions?: Session[];
    currentSessionId?: string | null;
}) {
    const scripts: Scripts = {
        alpine: true,
        htmx: true,
        customScript: [
            { src: '/public/js/e2ee.js', defer: true },
            { src: '/public/js/chat-client.js', defer: true },
        ],
    };

    const presence = PRESENCE_META[user.presenceStatus] ?? PRESENCE_META.online;
    const displayLabel = user.displayName || user.username;

    return (
        <Layout title="Profil Saya" script={scripts}>
            <div class="bg-base-100 h-dvh flex flex-col md:flex-row overflow-hidden text-base-content">
                <DesktopNavigation />

                <div class="flex-1 flex flex-col h-full overflow-y-auto custom-scrollbar pb-20 md:pb-0">
                    {/* Top Header */}
                    <header class="sticky top-0 z-10 px-4 md:px-8 py-3.5 md:py-4 border-b border-base-300/80 bg-base-100/80 backdrop-blur-md flex justify-between items-center gap-3">
                        <div class="min-w-0">
                            <h1 class="text-lg font-bold tracking-tight truncate">
                                Profil & Pengaturan
                            </h1>
                            <p class="text-xs text-base-content/60">
                                Kelola identitas akun, status, keamanan, dan sesi Anda
                            </p>
                        </div>
                        <div class="flex items-center gap-2 shrink-0">
                            <ThemeToggleButton class="md:hidden" />
                            <form method="POST" action="/auth/logout">
                                <button
                                    type="submit"
                                    class="btn btn-ghost btn-sm rounded-xl text-error hover:bg-error/10 gap-1.5"
                                >
                                    <svg
                                        xmlns="http://www.w3.org/2000/svg"
                                        fill="none"
                                        viewBox="0 0 24 24"
                                        stroke-width="1.75"
                                        stroke="currentColor"
                                        class="w-4 h-4"
                                    >
                                        <path
                                            stroke-linecap="round"
                                            stroke-linejoin="round"
                                            d="M15.75 9V5.25A2.25 2.25 0 0013.5 3h-6a2.25 2.25 0 00-2.25 2.25v13.5A2.25 2.25 0 007.5 21h6a2.25 2.25 0 002.25-2.25V15m3 0l3-3m0 0l-3-3m3 3H9"
                                        />
                                    </svg>
                                    <span class="hidden sm:inline">Keluar</span>
                                </button>
                            </form>
                        </div>
                    </header>

                    {/* Content */}
                    <div class="p-4 md:p-8 max-w-3xl mx-auto w-full space-y-6">
                        <div id="avatar-alert"></div>

                        {/* Hero Card */}
                        <div class="relative overflow-hidden rounded-2xl bg-base-200/70 border border-base-300/80 p-4 sm:p-6 flex flex-col sm:flex-row items-center gap-4 sm:gap-6 text-center sm:text-left">
                            <div class="pointer-events-none absolute -top-20 -right-20 w-60 h-60 rounded-full bg-primary/15 blur-3xl"></div>

                            <div class="relative shrink-0">
                                <UserAvatar
                                    username={displayLabel}
                                    avatarUrl={user.avatarUrl}
                                    size="xl"
                                    variant="gradient"
                                    class="shadow-xl ring-2 ring-base-100"
                                />
                                <span
                                    title={presence.label}
                                    class={`absolute -bottom-1 -right-1 w-4 h-4 rounded-full ${presence.dotClass} border-2 border-base-200`}
                                ></span>
                            </div>

                            <div class="space-y-2.5 flex-1 min-w-0 w-full relative">
                                <div class="flex flex-wrap items-center justify-center sm:justify-start gap-2">
                                    <h2 class="text-xl sm:text-2xl font-bold truncate max-w-full">
                                        {displayLabel}
                                    </h2>
                                    <span class="badge badge-ghost badge-sm font-mono rounded-lg max-w-full truncate whitespace-nowrap">
                                        @{user.username}
                                    </span>
                                    <span class="badge badge-primary badge-sm font-medium rounded-lg shrink-0 whitespace-nowrap">
                                        {presence.label}
                                    </span>
                                </div>

                                {(user.customStatus || user.bio) && (
                                    <p class="text-xs text-base-content/75 line-clamp-2">
                                        {user.customStatus ? `${user.customStatus}` : user.bio}
                                    </p>
                                )}

                                <div
                                    x-data={`{ code: '${user.friendCode}', copied: false }`}
                                    class="flex flex-wrap items-center justify-center sm:justify-start gap-2"
                                >
                                    <button
                                        type="button"
                                        x-on:click="navigator.clipboard.writeText(code); copied = true; setTimeout(() => copied = false, 2000)"
                                        class="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-base-100 border border-base-300 hover:border-primary/50 text-xs transition cursor-pointer"
                                    >
                                        <span class="text-base-content/60">Kode:</span>
                                        <span class="font-mono font-semibold text-primary">
                                            {user.friendCode}
                                        </span>
                                        <span
                                            class="text-[11px] font-medium ml-1"
                                            x-bind:class="copied ? 'text-success' : 'text-base-content/50'"
                                            x-text="copied ? 'Tersalin!' : 'Salin'"
                                        ></span>
                                    </button>
                                    <button
                                        type="button"
                                        hx-post="/profile/friend-code/regenerate"
                                        hx-target="#avatar-alert"
                                        hx-confirm="Buat kode pertemanan baru? Link undangan lama tidak akan berlaku lagi."
                                        class="btn btn-ghost btn-xs rounded-lg border border-base-300/80 text-base-content/70 hover:text-primary"
                                    >
                                        Buat Kode Baru
                                    </button>
                                </div>

                                {/* Avatar Upload & Remove */}
                                <div class="flex flex-wrap items-center justify-center sm:justify-start gap-2 pt-1">
                                    <form
                                        hx-post="/profile/avatar"
                                        hx-encoding="multipart/form-data"
                                        hx-target="#avatar-alert"
                                        hx-trigger="change"
                                        hx-indicator="#avatar-upload-spinner"
                                        {...HTMX_ERROR_SWAP}
                                    >
                                        <label class="btn btn-primary btn-xs rounded-lg gap-1.5 cursor-pointer shadow-sm shadow-primary/20">
                                            <input
                                                type="file"
                                                name="avatar"
                                                accept="image/jpeg,image/png,image/gif,image/webp"
                                                class="hidden"
                                            />
                                            <span
                                                id="avatar-upload-spinner"
                                                class="loading loading-spinner loading-xs htmx-indicator"
                                            ></span>
                                            <span>
                                                {user.avatarUrl ? 'Ganti Foto' : 'Unggah Foto'}
                                            </span>
                                        </label>
                                    </form>

                                    {user.avatarUrl && (
                                        <button
                                            type="button"
                                            class="btn btn-ghost btn-xs rounded-lg text-error hover:bg-error/10"
                                            hx-delete="/profile/avatar"
                                            hx-target="#avatar-alert"
                                            hx-confirm="Hapus foto profil Anda?"
                                        >
                                            Hapus Foto
                                        </button>
                                    )}
                                    <span class="text-[11px] text-base-content/50">
                                        Maks. 2 MB (JPG, PNG, WEBP, GIF)
                                    </span>
                                </div>
                            </div>
                        </div>

                        {/* Edit Profile & Status */}
                        <div class="rounded-2xl bg-base-200/50 border border-base-300/80 p-4 sm:p-6 space-y-5">
                            <div class="flex items-center justify-between pb-3 border-b border-base-300/80">
                                <h3 class="text-sm font-bold uppercase tracking-wider text-base-content/70">
                                    Identitas & Status Publik
                                </h3>
                            </div>

                            <div id="profile-info-alert"></div>

                            <form
                                hx-post="/profile/info"
                                hx-target="#profile-info-alert"
                                {...HTMX_ERROR_SWAP}
                                class="space-y-4"
                            >
                                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <label class="form-control w-full">
                                        <span class="label-text text-xs font-semibold mb-1.5 block">
                                            Nama Tampilan
                                        </span>
                                        <input
                                            type="text"
                                            name="displayName"
                                            value={user.displayName ?? ''}
                                            maxlength={50}
                                            placeholder={user.username}
                                            class="input input-bordered input-sm w-full rounded-xl bg-base-100"
                                        />
                                    </label>

                                    <label class="form-control w-full">
                                        <span class="label-text text-xs font-semibold mb-1.5 block">
                                            Email Pemulihan
                                        </span>
                                        <input
                                            type="email"
                                            name="email"
                                            value={user.email ?? ''}
                                            maxlength={100}
                                            placeholder="nama@contoh.com"
                                            class="input input-bordered input-sm w-full rounded-xl bg-base-100"
                                        />
                                    </label>
                                </div>

                                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <label class="form-control w-full">
                                        <span class="label-text text-xs font-semibold mb-1.5 block">
                                            Status Kehadiran
                                        </span>
                                        <select
                                            name="presenceStatus"
                                            class="select select-bordered select-sm w-full rounded-xl bg-base-100"
                                        >
                                            <option
                                                value="online"
                                                selected={user.presenceStatus === 'online'}
                                            >
                                                Online
                                            </option>
                                            <option
                                                value="idle"
                                                selected={user.presenceStatus === 'idle'}
                                            >
                                                Diam (Idle)
                                            </option>
                                            <option
                                                value="dnd"
                                                selected={user.presenceStatus === 'dnd'}
                                            >
                                                Jangan Ganggu
                                            </option>
                                            <option
                                                value="offline"
                                                selected={user.presenceStatus === 'offline'}
                                            >
                                                Tampil Offline
                                            </option>
                                        </select>
                                    </label>

                                    <label class="form-control w-full">
                                        <span class="label-text text-xs font-semibold mb-1.5 block">
                                            Status Kustom
                                        </span>
                                        <input
                                            type="text"
                                            name="customStatus"
                                            value={user.customStatus ?? ''}
                                            maxlength={80}
                                            placeholder="Sedang fokus bekerja..."
                                            class="input input-bordered input-sm w-full rounded-xl bg-base-100"
                                        />
                                    </label>
                                </div>

                                <label class="form-control w-full block">
                                    <span class="label-text text-xs font-semibold mb-1.5 block">
                                        Bio / Tentang Saya
                                    </span>
                                    <textarea
                                        name="bio"
                                        rows="2"
                                        maxlength={200}
                                        placeholder="Ceritakan sedikit tentang diri Anda..."
                                        class="textarea textarea-bordered textarea-sm w-full rounded-xl bg-base-100"
                                    >
                                        {user.bio ?? ''}
                                    </textarea>
                                </label>

                                <div class="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                                    <span class="text-xs text-base-content/50">
                                        Bergabung:{' '}
                                        {new Date(user.createdAt).toLocaleDateString('id-ID', {
                                            year: 'numeric',
                                            month: 'long',
                                            day: 'numeric',
                                        })}
                                    </span>
                                    <button
                                        type="submit"
                                        class="btn btn-primary btn-sm rounded-xl w-full sm:w-auto"
                                    >
                                        Simpan Perubahan
                                    </button>
                                </div>
                            </form>
                        </div>

                        {/* Security: Change Password */}
                        <div class="rounded-2xl bg-base-200/50 border border-base-300/80 p-4 sm:p-6 space-y-5">
                            <div class="flex items-center justify-between pb-3 border-b border-base-300/80">
                                <h3 class="text-sm font-bold uppercase tracking-wider text-base-content/70">
                                    Keamanan Kata Sandi
                                </h3>
                            </div>

                            <div id="password-alert"></div>

                            <form
                                hx-post="/profile/password"
                                hx-target="#password-alert"
                                {...HTMX_ERROR_SWAP}
                                class="space-y-4"
                            >
                                <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                                    <label class="form-control w-full">
                                        <span class="label-text text-xs font-semibold mb-1.5 block">
                                            Kata Sandi Saat Ini
                                        </span>
                                        <input
                                            type="password"
                                            name="currentPassword"
                                            required
                                            class="input input-bordered input-sm w-full rounded-xl bg-base-100"
                                        />
                                    </label>
                                    <label class="form-control w-full">
                                        <span class="label-text text-xs font-semibold mb-1.5 block">
                                            Kata Sandi Baru
                                        </span>
                                        <input
                                            type="password"
                                            name="newPassword"
                                            required
                                            minlength={6}
                                            class="input input-bordered input-sm w-full rounded-xl bg-base-100"
                                        />
                                    </label>
                                    <label class="form-control w-full">
                                        <span class="label-text text-xs font-semibold mb-1.5 block">
                                            Konfirmasi Sandi Baru
                                        </span>
                                        <input
                                            type="password"
                                            name="confirmPassword"
                                            required
                                            minlength={6}
                                            class="input input-bordered input-sm w-full rounded-xl bg-base-100"
                                        />
                                    </label>
                                </div>
                                <div class="flex justify-end">
                                    <button
                                        type="submit"
                                        class="btn btn-outline btn-sm rounded-xl w-full sm:w-auto"
                                    >
                                        Ubah Kata Sandi
                                    </button>
                                </div>
                            </form>
                        </div>

                        {/* E2EE Key Backup & Recovery */}
                        <div class="rounded-2xl bg-base-200/50 border border-base-300/80 p-4 sm:p-6 space-y-5">
                            <div class="flex flex-col sm:flex-row sm:items-start justify-between gap-2.5 pb-3 border-b border-base-300/80">
                                <div class="min-w-0">
                                    <h3 class="text-sm font-bold uppercase tracking-wider text-base-content/70">
                                        Cadangan Kunci E2EE (Zero-Knowledge)
                                    </h3>
                                    <p class="text-xs text-base-content/60 mt-0.5">
                                        Kunci dienkripsi di browser dengan passphrase Anda (PBKDF2 +
                                        AES-GCM). Server tidak pernah mengetahui passphrase ini.
                                    </p>
                                </div>
                                <span
                                    class={`badge badge-sm rounded-lg self-start shrink-0 whitespace-nowrap ${user.encryptedPrivateKey ? 'badge-success' : 'badge-ghost'}`}
                                >
                                    {user.encryptedPrivateKey
                                        ? 'Cadangan Aktif'
                                        : 'Belum Dicadangkan'}
                                </span>
                            </div>

                            <div id="e2ee-backup-alert"></div>

                            <form data-e2ee-backup-form class="space-y-4">
                                <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                                    <label class="form-control w-full">
                                        <span class="label-text text-xs font-semibold mb-1.5 block">
                                            Passphrase Pemulihan (min. 8 karakter)
                                        </span>
                                        <input
                                            type="password"
                                            name="passphrase"
                                            required
                                            minlength={8}
                                            placeholder="Buat passphrase yang kuat..."
                                            class="input input-bordered input-sm w-full rounded-xl bg-base-100"
                                        />
                                    </label>
                                    <label class="form-control w-full">
                                        <span class="label-text text-xs font-semibold mb-1.5 block">
                                            Konfirmasi Passphrase
                                        </span>
                                        <input
                                            type="password"
                                            name="confirmPassphrase"
                                            required
                                            minlength={8}
                                            placeholder="Ulangi passphrase..."
                                            class="input input-bordered input-sm w-full rounded-xl bg-base-100"
                                        />
                                    </label>
                                </div>
                                <div class="flex justify-end">
                                    <button
                                        type="submit"
                                        class="btn btn-primary btn-sm rounded-xl w-full sm:w-auto"
                                    >
                                        Simpan Cadangan Kunci
                                    </button>
                                </div>
                            </form>

                            {user.encryptedPrivateKey && (
                                <div class="pt-4 border-t border-base-300/70 space-y-3">
                                    <p class="text-xs font-semibold text-base-content/75">
                                        Pulihkan Kunci di Perangkat Ini
                                    </p>
                                    <div id="e2ee-restore-alert"></div>
                                    <form
                                        data-e2ee-restore-form
                                        data-alert-target="e2ee-restore-alert"
                                        class="flex flex-col sm:flex-row gap-2"
                                    >
                                        <input
                                            type="password"
                                            name="passphrase"
                                            required
                                            placeholder="Masukkan passphrase pemulihan..."
                                            class="input input-bordered input-sm flex-1 rounded-xl bg-base-100"
                                        />
                                        <button
                                            type="submit"
                                            class="btn btn-outline btn-sm rounded-xl shrink-0"
                                        >
                                            Pulihkan Kunci
                                        </button>
                                    </form>
                                </div>
                            )}

                            <div class="pt-4 border-t border-base-300/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                                <p class="text-[11px] text-base-content/60">
                                    Lupa passphrase cadangan? Buat kunci E2EE baru untuk melanjutkan
                                    obrolan terenkripsi (pesan lama tidak dapat dibaca lagi).
                                </p>
                                <button
                                    type="button"
                                    data-e2ee-reset-btn="true"
                                    data-alert-target="e2ee-backup-alert"
                                    class="btn btn-outline btn-error btn-xs rounded-xl shrink-0"
                                >
                                    Reset Kunci E2EE
                                </button>
                            </div>
                        </div>

                        {/* Active Sessions */}
                        <div class="rounded-2xl bg-base-200/50 border border-base-300/80 p-4 sm:p-6 space-y-4">
                            <div class="flex items-center justify-between pb-3 border-b border-base-300/80">
                                <h3 class="text-sm font-bold uppercase tracking-wider text-base-content/70">
                                    Perangkat & Sesi Aktif
                                </h3>
                            </div>
                            <ActiveSessionsList
                                sessions={sessions}
                                currentSessionId={currentSessionId}
                            />
                        </div>

                        {/* Appearance & Danger Zone */}
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div class="rounded-2xl bg-base-200/50 border border-base-300/80 p-5 flex items-center justify-between gap-4">
                                <div>
                                    <h3 class="text-sm font-bold">Tema Tampilan</h3>
                                    <p class="text-xs text-base-content/60 mt-0.5">
                                        Beralih antara mode gelap dan terang
                                    </p>
                                </div>
                                <ThemeToggleButton class="border border-base-300" />
                            </div>

                            <div class="rounded-2xl bg-error/5 border border-error/20 p-5 space-y-3">
                                <div>
                                    <h3 class="text-sm font-bold text-error">Nonaktifkan Akun</h3>
                                    <p class="text-xs text-base-content/60 mt-0.5">
                                        Menonaktifkan akun dan mengeluarkan semua sesi aktif
                                    </p>
                                </div>
                                <div id="delete-account-alert"></div>
                                <form
                                    hx-post="/profile/delete-account"
                                    hx-target="#delete-account-alert"
                                    hx-confirm="Yakin ingin menonaktifkan akun Anda? Anda tidak dapat masuk kembali setelah ini."
                                    {...HTMX_ERROR_SWAP}
                                    class="flex flex-col sm:flex-row sm:items-center gap-2"
                                >
                                    <input
                                        type="password"
                                        name="password"
                                        placeholder="Konfirmasi kata sandi"
                                        required
                                        class="input input-bordered input-sm sm:input-xs w-full sm:flex-1 min-w-0 rounded-lg bg-base-100"
                                    />
                                    <button
                                        type="submit"
                                        class="btn btn-error btn-sm sm:btn-xs btn-outline rounded-lg w-full sm:w-auto shrink-0"
                                    >
                                        Nonaktifkan
                                    </button>
                                </form>
                            </div>
                        </div>
                    </div>
                </div>

                <MobileNavigation />
            </div>
        </Layout>
    );
}
