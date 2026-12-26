import { Html } from '@elysiajs/html';
import { UserAvatar } from '../../../shared/components/avatar';
import type { ChatMessage, RoomType } from '../model';
import type { MessageSearchResult } from '../services/message.service';
import { Chats } from './message-item';

export const TypingPartial = (roomId: string, username: string, isTyping: boolean) => {
    return (
        <div id={`typing-indicator-${roomId}`} hx-swap-oob="innerHTML">
            {isTyping ? `${username} sedang mengetik...` : ''}
        </div>
    );
};

export const PresencePartial = (userId: string, isOnline: boolean, lastSeenAt?: Date | null) => {
    return (
        <>
            <span
                id={`presence-dot-${userId}`}
                hx-swap-oob="outerHTML"
                class={`w-2.5 h-2.5 rounded-full border-2 border-base-100 absolute -bottom-0.5 -right-0.5 ${isOnline ? 'bg-success' : 'bg-base-content/30'}`}
            ></span>
            <span
                id={`presence-panel-${userId}`}
                hx-swap-oob="outerHTML"
                class={`text-[11px] flex items-center gap-1.5 mt-0.5 min-w-0 ${isOnline ? 'text-success' : 'text-base-content/50'}`}
            >
                <span
                    class={`w-1.5 h-1.5 rounded-full inline-block shrink-0 ${isOnline ? 'bg-success' : 'bg-base-content/40'}`}
                ></span>
                {isOnline ? (
                    <span class="truncate">Online</span>
                ) : lastSeenAt ? (
                    <span
                        class="truncate"
                        x-data={`{ time: '${lastSeenAt.toISOString()}' }`}
                        x-text="formatLastSeen(time)"
                    >
                        Offline
                    </span>
                ) : (
                    <span class="truncate">Offline</span>
                )}
            </span>
        </>
    );
};

export const MuteButtonPartial = ({
    roomId,
    isMuted,
    includeOob = false,
}: {
    roomId: string;
    isMuted: boolean;
    includeOob?: boolean;
}) => {
    return (
        <>
            <button
                id={`mute-btn-${roomId}`}
                type="button"
                hx-post={`/room/${roomId}/mute`}
                hx-target={`#mute-btn-${roomId}`}
                hx-swap="outerHTML"
                class={`btn btn-ghost btn-xs sm:btn-sm btn-square rounded-xl border ${
                    isMuted
                        ? 'border-warning/40 text-warning bg-warning/10'
                        : 'border-base-300 text-base-content/70 hover:border-primary/40'
                }`}
                title={isMuted ? 'Bunyikan notifikasi room' : 'Bisukan notifikasi room'}
                aria-label={isMuted ? 'Bunyikan notifikasi room' : 'Bisukan notifikasi room'}
            >
                {isMuted ? '🔇' : '🔔'}
            </button>
            {includeOob && (
                <span
                    id={`room-muted-${roomId}`}
                    hx-swap-oob="outerHTML"
                    data-muted={isMuted ? 'true' : 'false'}
                    class={`text-[10px] text-base-content/45 shrink-0 ${isMuted ? '' : 'hidden'}`}
                    title="Notifikasi dibisukan"
                >
                    🔇
                </span>
            )}
        </>
    );
};

export const MessageSearchResults = ({
    query,
    results,
}: {
    query: string;
    results: MessageSearchResult[];
}) => {
    if (query.trim().length < 2) {
        return (
            <p class="text-[11px] text-base-content/50 px-1 py-1">
                Ketik minimal 2 karakter untuk mencari pesan.
            </p>
        );
    }

    if (results.length === 0) {
        return (
            <p class="text-[11px] text-base-content/60 px-1 py-2">
                Tidak ada pesan yang cocok dengan "{query}".
            </p>
        );
    }

    return (
        <div class="max-h-48 overflow-y-auto space-y-1 custom-scrollbar">
            {results.map((r) => (
                <button
                    type="button"
                    data-jump-msg-id={String(r.id)}
                    class="w-full text-left px-2.5 py-1.5 rounded-lg bg-base-100/80 hover:bg-base-100 border border-base-300/70 transition cursor-pointer"
                >
                    <div class="flex items-center justify-between gap-2 text-[11px]">
                        <span class="font-semibold text-primary truncate">{r.username}</span>
                        <span
                            class="text-base-content/45 shrink-0"
                            x-data={`{ time: '${r.createdAt.toISOString()}' }`}
                            x-text="formatChatTime(time)"
                        ></span>
                    </div>
                    <p class="text-xs text-base-content/85 truncate mt-0.5">{r.content}</p>
                </button>
            ))}
        </div>
    );
};

export const ChatPanel = ({
    currentUserId,
    canModerate = false,
    messages,
    room,
}: {
    currentUserId: string;
    canModerate?: boolean;
    messages: ChatMessage[];
    room: {
        id: string;
        name: string;
        type: RoomType;
        opponentId: string;
        opponentName: string;
        opponentAvatarUrl?: string | null;
        opponentLastSeenAt?: Date | null;
        isOpponentOnline: boolean;
        memberCount: number;
        isMuted: boolean;
        readUpTo: Date | null;
    };
}) => {
    const title =
        room.type === 'group'
            ? room.name || 'Grup'
            : room.opponentName || room.name || 'Direct Message';

    return (
        <div
            id="chat-panel"
            x-ref="chatPanel"
            x-data="{ searchOpen: false }"
            class="flex-1 flex flex-col h-dvh md:h-full bg-base-100 overflow-hidden w-full fixed inset-0 z-20 md:static"
        >
            {/* Chat Header */}
            <header class="px-2.5 sm:px-4 py-2.5 sm:py-3 bg-base-200/70 backdrop-blur-md border-b border-base-300/80 flex justify-between items-center z-10 shrink-0 gap-2">
                <div class="flex items-center gap-2 sm:gap-3 min-w-0 flex-1">
                    <button
                        type="button"
                        x-on:click="$refs.chatPanel.innerHTML = ''; activeRoomId = null; groupInfoOpen = false; window.__activeRoomId = null;"
                        class="btn btn-ghost btn-square btn-sm rounded-xl md:hidden"
                        aria-label="Kembali ke daftar percakapan"
                    >
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke-width="2"
                            stroke="currentColor"
                            class="w-5 h-5"
                        >
                            <path
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18"
                            />
                        </svg>
                    </button>
                    <UserAvatar
                        username={title}
                        avatarUrl={room.type === 'direct' ? room.opponentAvatarUrl : null}
                        size="md"
                        variant="primary"
                        class="border border-primary/20"
                    />
                    <div class="min-w-0">
                        <h1 class="font-bold text-sm sm:text-base leading-tight truncate">
                            {title}
                        </h1>
                        {room.type === 'group' ? (
                            <span class="text-[11px] text-base-content/60 flex items-center gap-1 mt-0.5">
                                {room.memberCount} anggota
                            </span>
                        ) : (
                            <span
                                id={`presence-panel-${room.opponentId}`}
                                class={`text-[11px] flex items-center gap-1.5 mt-0.5 min-w-0 ${room.isOpponentOnline ? 'text-success' : 'text-base-content/50'}`}
                            >
                                <span
                                    class={`w-1.5 h-1.5 rounded-full inline-block shrink-0 ${room.isOpponentOnline ? 'bg-success' : 'bg-base-content/40'}`}
                                ></span>
                                {room.isOpponentOnline ? (
                                    <span class="truncate">Online</span>
                                ) : room.opponentLastSeenAt ? (
                                    <span
                                        class="truncate"
                                        x-data={`{ time: '${room.opponentLastSeenAt.toISOString()}' }`}
                                        x-text="formatLastSeen(time)"
                                    >
                                        Offline
                                    </span>
                                ) : (
                                    <span class="truncate">Offline</span>
                                )}
                            </span>
                        )}
                    </div>
                </div>

                <div class="flex items-center gap-1.5 shrink-0">
                    <span
                        class="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-success/10 text-success text-[11px] font-medium border border-success/20"
                        title="Pesan dienkripsi End-to-End di perangkat Anda"
                    >
                        🔒 E2EE
                    </span>
                    <button
                        type="button"
                        x-on:click="searchOpen = !searchOpen"
                        class="btn btn-ghost btn-xs sm:btn-sm btn-square rounded-xl border border-base-300 hover:border-primary/40"
                        title="Cari pesan di obrolan ini"
                        aria-label="Cari pesan di obrolan ini"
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
                                d="M21 21l-5.197-5.197m0 0A7.5 7.5 0 105.196 5.196a7.5 7.5 0 0010.607 10.607z"
                            />
                        </svg>
                    </button>

                    <MuteButtonPartial roomId={room.id} isMuted={room.isMuted} />

                    {room.type === 'group' && (
                        <button
                            type="button"
                            class="btn btn-ghost btn-xs sm:btn-sm rounded-xl border border-base-300 hover:border-primary/40 gap-1.5"
                            hx-get={`/group/${room.id}/members`}
                            hx-target="#group-members-content"
                            x-on:click="groupInfoOpen = true"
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
                                    d="M15 19.128a9.38 9.38 0 002.625.372 9.337 9.337 0 004.121-.952 4.125 4.125 0 00-7.533-2.493M15 19.128v-.003c0-1.113-.285-2.16-.786-3.07M15 19.128v.106A12.318 12.318 0 018.624 21c-2.331 0-4.512-.645-6.374-1.766l-.001-.109a6.375 6.375 0 0111.964-3.07M12 6.375a3.375 3.375 0 11-6.75 0 3.375 3.375 0 016.75 0zm8.25 2.25a2.625 2.625 0 11-5.25 0 2.625 2.625 0 015.25 0z"
                                />
                            </svg>
                            <span class="hidden sm:inline">Anggota</span>
                        </button>
                    )}
                </div>
            </header>

            {/* In-Room Message Search Bar */}
            <div
                x-show="searchOpen"
                x-cloak
                class="px-4 py-2.5 bg-base-200/80 border-b border-base-300/80 space-y-2 shrink-0"
            >
                <div class="flex items-center gap-2">
                    <input
                        type="search"
                        name="q"
                        hx-get={`/room/${room.id}/search`}
                        hx-trigger="input changed delay:300ms, keyup[key=='Enter']"
                        hx-target="#room-search-results"
                        placeholder="Cari teks pesan di obrolan ini..."
                        class="input input-sm bg-base-100 border-base-300 focus:border-primary flex-1 rounded-xl text-xs"
                    />
                    <button
                        type="button"
                        x-on:click="searchOpen = false"
                        class="btn btn-ghost btn-xs btn-square rounded-lg"
                        aria-label="Tutup pencarian"
                    >
                        ✕
                    </button>
                </div>
                <div id="room-search-results"></div>
            </div>

            {/* Chat Window */}
            <div
                id={`chat-${room.id}`}
                class="flex-1 overflow-y-auto px-4 sm:px-6 py-4 space-y-3.5 bg-base-100 custom-scrollbar"
                chat-window
            >
                <div id="message-loader" class="w-full grid place-items-center py-2">
                    <button
                        id="message-loader-btn"
                        type="button"
                        x-init={`$el.disabled = ${messages.length > 0 ? 'false' : 'true'}`}
                        class="btn btn-ghost btn-xs rounded-full border border-base-300/80 text-base-content/70 hover:text-base-content disabled:opacity-40"
                        hx-get={`/messages/${room.id}`}
                        hx-target="#message-loader"
                        hx-swap="afterend"
                        {...{
                            'hx-on:htmx:config:request':
                                "const beforeId = htmx.find('#message-loader')?.nextElementSibling?.dataset?.msgId; if (beforeId) event.detail.ctx.request.body.set('beforeId', beforeId);",
                        }}
                    >
                        {messages.length > 0
                            ? 'Lihat percakapan sebelumnya'
                            : 'Tidak ada lagi pesan'}
                    </button>
                </div>

                {Chats(currentUserId, messages, { canModerate, readUpTo: room.readUpTo })}
            </div>

            {/* Typing Indicator & Upload Alert */}
            <div
                id={`typing-indicator-${room.id}`}
                class="px-5 py-1 text-[11px] italic text-primary min-h-5 bg-base-100"
            ></div>
            <div id="upload-alert" class="px-4"></div>

            {/* Reply Preview Bar */}
            <div
                id="reply-preview"
                class="hidden px-4 py-2 bg-base-200/80 border-t border-base-300/80 items-center justify-between gap-2 text-xs shrink-0"
            >
                <div class="min-w-0 border-l-2 border-primary pl-2.5">
                    <div class="font-semibold text-primary truncate">
                        Membalas <span id="reply-preview-user"></span>
                    </div>
                    <div id="reply-preview-text" class="text-base-content/70 truncate"></div>
                </div>
                <button
                    type="button"
                    id="reply-cancel-btn"
                    class="btn btn-ghost btn-xs btn-square rounded-lg shrink-0"
                    title="Batal balas"
                    aria-label="Batal balas"
                >
                    ✕
                </button>
            </div>

            {/* Message Composer */}
            <div class="px-2.5 sm:px-4 py-2.5 sm:py-3 bg-base-200/50 border-t border-base-300/80 flex gap-2 items-center shrink-0">
                <form
                    class="shrink-0"
                    hx-post={`/room/${room.id}/upload`}
                    hx-encoding="multipart/form-data"
                    hx-target="#upload-alert"
                    hx-trigger="change"
                    data-e2ee-upload-form="true"
                    data-e2e-room={room.id}
                    {...{
                        'hx-status:400': 'swap:innerHTML',
                        'hx-status:403': 'swap:innerHTML',
                        'hx-status:429': 'swap:innerHTML',
                        'hx-status:500': 'swap:innerHTML',
                    }}
                >
                    <label
                        class="btn btn-ghost btn-square btn-sm rounded-xl text-base-content/70 hover:text-primary hover:bg-primary/10 cursor-pointer"
                        title="Kirim Gambar atau File (maks. 5 MB)"
                    >
                        <input
                            type="file"
                            name="file"
                            accept="image/jpeg,image/png,image/gif,image/webp,application/pdf,text/plain,application/zip"
                            class="hidden"
                        />
                        <svg
                            xmlns="http://www.w3.org/2000/svg"
                            fill="none"
                            viewBox="0 0 24 24"
                            stroke-width="1.75"
                            stroke="currentColor"
                            class="w-5 h-5"
                        >
                            <path
                                stroke-linecap="round"
                                stroke-linejoin="round"
                                d="M18.375 12.739l-7.693 7.693a4.5 4.5 0 01-6.364-6.364l10.94-10.94A3 3 0 1119.5 7.372L8.552 18.32m.009-.01l-.01.01m5.699-9.941l-7.81 7.81a1.5 1.5 0 002.112 2.13"
                            />
                        </svg>
                    </label>
                </form>

                <form id="form" class="flex-1 min-w-0 flex gap-2 items-center" hx-ws:send>
                    <input type="hidden" name="type" value="chatting" />
                    <input type="hidden" name="roomId" value={room.id} />
                    <input id="reply-to-id" type="hidden" name="replyToId" value="" />
                    <input
                        id="input-message"
                        type="text"
                        name="message"
                        data-room-id={room.id}
                        class="input bg-base-100 border-base-300 focus:border-primary focus:outline-none flex-1 min-w-0 w-full rounded-xl text-sm"
                        autocomplete="off"
                        required
                        placeholder="Tulis pesan..."
                    />
                    <button
                        type="submit"
                        class="btn btn-primary rounded-xl px-3 sm:px-5 shadow-md shadow-primary/20 gap-1.5 shrink-0"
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
                                d="M6 12L3.269 3.126A59.768 59.768 0 0121.485 12 59.77 59.77 0 013.27 20.876L5.999 12zm0 0h7.5"
                            />
                        </svg>
                        <span class="hidden sm:inline">Kirim</span>
                    </button>
                </form>
            </div>
        </div>
    );
};
