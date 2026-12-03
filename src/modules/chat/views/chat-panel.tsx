import { Html } from '@elysiajs/html';
import {
    ALLOWED_REACTIONS,
    MESSAGE_EDIT_WINDOW_MS,
    type ChatMessage,
    type MessageType,
    type RoomType,
} from '../model';
import type { MessageSearchResult } from '../services/message.service';
import { UserAvatar } from '../../../shared/components/avatar';

function getMessagePreview(
    type: MessageType,
    content: string,
    attachmentName?: string | null,
    deletedAt?: Date | null
): string {
    if (deletedAt) return '🚫 Pesan telah dihapus';
    if (type === 'image') return '📷 Gambar';
    if (type === 'file') return `📎 ${attachmentName || content}`;
    return content;
}

function renderMessageContent(
    type: MessageType,
    content: string,
    attachmentUrl?: string | null,
    attachmentName?: string | null,
    deletedAt?: Date | null
) {
    if (deletedAt) {
        return <span class="italic opacity-70 text-xs">🚫 Pesan telah dihapus</span>;
    }

    if (type === 'image' && attachmentUrl) {
        return (
            <a href={attachmentUrl} target="_blank" rel="noopener noreferrer" class="block">
                <img
                    src={attachmentUrl}
                    alt={attachmentName || content}
                    class="max-w-xs max-h-64 rounded-xl object-cover border border-base-300/50"
                    loading="lazy"
                />
            </a>
        );
    }

    if (type === 'file' && attachmentUrl) {
        return (
            <a
                href={attachmentUrl}
                download={attachmentName || content}
                class="flex items-center gap-2.5 px-2.5 py-1.5 rounded-lg bg-black/10 hover:bg-black/20 transition font-medium text-xs"
            >
                <svg
                    xmlns="http://www.w3.org/2000/svg"
                    fill="none"
                    viewBox="0 0 24 24"
                    stroke-width="1.75"
                    stroke="currentColor"
                    class="w-4 h-4 shrink-0"
                >
                    <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        d="M18.375 12.739l-7.693 7.693a4.5 4.5 0 01-6.364-6.364l10.94-10.94A3 3 0 1119.5 7.372L8.552 18.32m.009-.01l-.01.01m5.699-9.941l-7.81 7.81a1.5 1.5 0 002.112 2.13"
                    />
                </svg>
                <span class="truncate max-w-52 underline">{attachmentName || content}</span>
            </a>
        );
    }

    return <span class="whitespace-pre-wrap wrap-break-word">{content}</span>;
}

export const TypingPartial = (roomId: string, username: string, isTyping: boolean) => {
    return (
        <div id={`typing-indicator-${roomId}`} hx-swap-oob="innerHTML">
            {isTyping ? `${username} sedang mengetik...` : ''}
        </div>
    );
};

export const PresencePartial = (
    userId: string,
    isOnline: boolean,
    lastSeenAt?: Date | null
) => {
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
                class={`text-[11px] flex items-center gap-1.5 mt-0.5 ${isOnline ? 'text-success' : 'text-base-content/50'}`}
            >
                <span
                    class={`w-1.5 h-1.5 rounded-full inline-block ${isOnline ? 'bg-success' : 'bg-base-content/40'}`}
                ></span>
                {isOnline ? (
                    'Online'
                ) : lastSeenAt ? (
                    <span
                        x-data={`{ time: '${lastSeenAt.toISOString()}' }`}
                        x-text="formatLastSeen(time)"
                    >
                        Offline
                    </span>
                ) : (
                    'Offline'
                )}
            </span>
        </>
    );
};

export const ReadReceiptOobPartial = (messageIds: number[]) => {
    return (
        <>
            {messageIds.map((id) => (
                <span
                    id={`msg-status-${id}`}
                    hx-swap-oob="outerHTML"
                    class="text-info font-semibold"
                    title="Dibaca"
                >
                    ✓✓
                </span>
            ))}
        </>
    );
};

export const MessageItem = ({
    message,
    currentUserId,
    canModerate = false,
    isRead = false,
    isWsNew = false,
    oob = false,
}: {
    message: ChatMessage;
    currentUserId: string;
    canModerate?: boolean;
    isRead?: boolean;
    isWsNew?: boolean;
    oob?: boolean;
}) => {
    const isSelf = message.userId === currentUserId;
    const isDeleted = message.deletedAt !== null;
    const canEdit =
        isSelf &&
        !isDeleted &&
        message.type === 'text' &&
        Date.now() - message.createdAt.getTime() <= MESSAGE_EDIT_WINDOW_MS;
    const canDelete = !isDeleted && (isSelf || canModerate);
    const preview = getMessagePreview(
        message.type,
        message.content,
        message.attachmentName,
        message.deletedAt
    );

    return (
        <div
            id={`msg-${message.id}`}
            hx-swap-oob={oob ? 'outerHTML' : undefined}
            data-msg-id={String(message.id)}
            data-ws-msg={isWsNew ? 'true' : undefined}
            data-room-id={isWsNew ? message.roomId : undefined}
            data-sender={isWsNew ? message.username : undefined}
            data-preview={isWsNew ? preview : undefined}
            data-is-self={isWsNew ? (isSelf ? 'true' : 'false') : undefined}
            class={`group flex flex-col ${isWsNew ? 'chat-animate-in ' : ''}${isSelf ? 'items-end' : 'items-start'}`}
        >
            <span class="text-[11px] font-medium text-base-content/50 mb-1 px-1">
                {isSelf ? 'Anda' : message.username}
            </span>

            <div class={`flex items-center gap-1.5 max-w-full ${isSelf ? 'flex-row-reverse' : 'flex-row'}`}>
                <div
                    class={`max-w-[80vw] sm:max-w-md px-3.5 py-2.5 text-sm leading-relaxed shadow-sm ${
                        isSelf
                            ? 'bg-primary text-primary-content rounded-2xl rounded-br-sm shadow-primary/15'
                            : 'bg-base-200 border border-base-300/80 text-base-content rounded-2xl rounded-bl-sm'
                    }`}
                >
                    {message.replyTo && !isDeleted && (
                        <button
                            type="button"
                            data-jump-msg-id={String(message.replyTo.id)}
                            class={`block w-full text-left mb-2 px-2.5 py-1.5 rounded-lg border-l-2 text-xs cursor-pointer transition ${
                                isSelf
                                    ? 'bg-black/15 border-primary-content/70 hover:bg-black/25'
                                    : 'bg-base-300/60 border-primary hover:bg-base-300'
                            }`}
                        >
                            <div class="font-semibold truncate">{message.replyTo.username}</div>
                            <div class="opacity-80 truncate">
                                {message.replyTo.isDeleted
                                    ? '🚫 Pesan telah dihapus'
                                    : message.replyTo.type === 'image'
                                      ? '📷 Gambar'
                                      : message.replyTo.type === 'file'
                                        ? `📎 ${message.replyTo.content}`
                                        : message.replyTo.content}
                            </div>
                        </button>
                    )}

                    {renderMessageContent(
                        message.type,
                        message.content,
                        message.attachmentUrl,
                        message.attachmentName,
                        message.deletedAt
                    )}
                </div>

                {!isDeleted && (
                    <div class="opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity flex items-center gap-0.5 shrink-0">
                        <button
                            type="button"
                            data-reply-id={String(message.id)}
                            data-reply-user={message.username}
                            data-reply-preview={preview.slice(0, 80)}
                            class="btn btn-ghost btn-xs btn-square rounded-lg text-base-content/60 hover:text-primary"
                            title="Balas pesan"
                        >
                            ↩
                        </button>

                        <div class={`dropdown ${isSelf ? 'dropdown-left' : 'dropdown-right'}`}>
                            <button
                                type="button"
                                tabindex="0"
                                class="btn btn-ghost btn-xs btn-square rounded-lg text-base-content/60 hover:text-primary"
                                title="Beri reaksi"
                            >
                                ☺
                            </button>
                            <div
                                tabindex="0"
                                class="dropdown-content z-30 flex items-center gap-0.5 p-1 rounded-xl bg-base-200 border border-base-300 shadow-lg"
                            >
                                {ALLOWED_REACTIONS.map((emoji) => (
                                    <button
                                        type="button"
                                        hx-post={`/message/${message.id}/react`}
                                        hx-vals={JSON.stringify({ emoji })}
                                        hx-target={`#msg-${message.id}`}
                                        hx-swap="outerHTML"
                                        class="btn btn-ghost btn-xs btn-square rounded-lg text-sm hover:scale-110 transition-transform"
                                        title={`Reaksi ${emoji}`}
                                    >
                                        {emoji}
                                    </button>
                                ))}
                            </div>
                        </div>

                        {canEdit && (
                            <button
                                type="button"
                                hx-get={`/message/${message.id}/edit`}
                                hx-target={`#msg-${message.id}`}
                                hx-swap="outerHTML"
                                class="btn btn-ghost btn-xs btn-square rounded-lg text-base-content/60 hover:text-primary"
                                title="Edit pesan"
                            >
                                ✎
                            </button>
                        )}

                        {canDelete && (
                            <button
                                type="button"
                                hx-delete={`/message/${message.id}`}
                                hx-confirm="Hapus pesan ini untuk semua orang?"
                                hx-target={`#msg-${message.id}`}
                                hx-swap="outerHTML"
                                class="btn btn-ghost btn-xs btn-square rounded-lg text-base-content/60 hover:text-error"
                                title="Hapus pesan"
                            >
                                🗑
                            </button>
                        )}
                    </div>
                )}
            </div>

            {!isDeleted && message.reactions.length > 0 && (
                <div class="flex flex-wrap items-center gap-1 mt-1 px-1">
                    {message.reactions.map((r) => {
                        const reactedByMe = r.userIds.includes(currentUserId);
                        return (
                            <button
                                type="button"
                                hx-post={`/message/${message.id}/react`}
                                hx-vals={JSON.stringify({ emoji: r.emoji })}
                                hx-target={`#msg-${message.id}`}
                                hx-swap="outerHTML"
                                class={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[11px] border cursor-pointer transition ${
                                    reactedByMe
                                        ? 'bg-primary/15 border-primary/40 text-primary font-semibold'
                                        : 'bg-base-200 border-base-300/80 text-base-content/80 hover:border-primary/30'
                                }`}
                            >
                                <span>{r.emoji}</span>
                                <span>{r.userIds.length}</span>
                            </button>
                        );
                    })}
                </div>
            )}

            <div class="flex items-center gap-1.5 text-[10px] text-base-content/45 mt-1 px-1">
                <span
                    x-data={`{ time: '${message.createdAt.toISOString()}' }`}
                    x-text="formatChatTime(time)"
                ></span>
                {message.editedAt && !isDeleted && <span class="italic">(diedit)</span>}
                {isSelf && !isDeleted && (
                    <span
                        id={`msg-status-${message.id}`}
                        class={isRead ? 'text-info font-semibold' : 'text-base-content/40'}
                        title={isRead ? 'Dibaca' : 'Terkirim'}
                    >
                        {isRead ? '✓✓' : '✓'}
                    </span>
                )}
            </div>
        </div>
    );
};

export const EditMessageForm = ({ message }: { message: ChatMessage }) => {
    return (
        <div
            id={`msg-${message.id}`}
            data-msg-id={String(message.id)}
            class="flex flex-col items-end"
        >
            <span class="text-[11px] font-medium text-base-content/50 mb-1 px-1">Edit pesan</span>
            <form
                hx-patch={`/message/${message.id}`}
                hx-target={`#msg-${message.id}`}
                hx-swap="outerHTML"
                class="flex flex-col gap-2 w-full max-w-md bg-base-200 border border-primary/40 rounded-2xl p-3 shadow-sm"
            >
                <input
                    type="text"
                    name="content"
                    value={message.content}
                    maxlength="1000"
                    required
                    autofocus
                    class="input input-sm bg-base-100 border-base-300 focus:border-primary w-full rounded-xl text-sm"
                />
                <div class="flex justify-end gap-1.5">
                    <button
                        type="button"
                        hx-get={`/message/${message.id}`}
                        hx-target={`#msg-${message.id}`}
                        hx-swap="outerHTML"
                        class="btn btn-ghost btn-xs rounded-lg"
                    >
                        Batal
                    </button>
                    <button type="submit" class="btn btn-primary btn-xs rounded-lg">
                        Simpan
                    </button>
                </div>
            </form>
        </div>
    );
};

export const ChatPartial = ({
    message,
    currentUserId,
    canModerate = false,
    isRead = false,
}: {
    message: ChatMessage;
    currentUserId: string;
    canModerate?: boolean;
    isRead?: boolean;
}) => {
    const isSelf = message.userId === currentUserId;
    const preview = getMessagePreview(
        message.type,
        message.content,
        message.attachmentName,
        message.deletedAt
    );

    return (
        <>
            <div id={'chat-' + message.roomId} hx-swap-oob="beforeend">
                <MessageItem
                    message={message}
                    currentUserId={currentUserId}
                    canModerate={canModerate}
                    isRead={isRead}
                    isWsNew={true}
                />
            </div>
            <p id={message.roomId} hx-swap-oob="innerHTML">
                {isSelf ? 'Anda' : message.username}: {preview}
            </p>
        </>
    );
};

export const MessageUpdateOobPartial = ({
    message,
    currentUserId,
    canModerate = false,
    isRead = false,
}: {
    message: ChatMessage;
    currentUserId: string;
    canModerate?: boolean;
    isRead?: boolean;
}) => {
    return (
        <MessageItem
            message={message}
            currentUserId={currentUserId}
            canModerate={canModerate}
            isRead={isRead}
            oob={true}
        />
    );
};

export const Chats = (
    currentUserId: string,
    messages: ChatMessage[],
    options: { canModerate?: boolean; readUpTo?: Date | null } = {}
) => {
    return (
        <>
            {messages.map((m) => (
                <MessageItem
                    message={m}
                    currentUserId={currentUserId}
                    canModerate={options.canModerate}
                    isRead={
                        m.userId === currentUserId &&
                        options.readUpTo !== null &&
                        options.readUpTo !== undefined &&
                        m.createdAt.getTime() <= options.readUpTo.getTime()
                    }
                />
            ))}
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
            class="flex-1 flex flex-col h-full bg-base-100 overflow-hidden w-full fixed inset-0 z-20 md:static"
        >
            {/* Chat Header */}
            <header class="px-4 py-3 bg-base-200/70 backdrop-blur-md border-b border-base-300/80 flex justify-between items-center z-10 shrink-0 gap-2">
                <div class="flex items-center gap-3 min-w-0">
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
                                class={`text-[11px] flex items-center gap-1.5 mt-0.5 ${room.isOpponentOnline ? 'text-success' : 'text-base-content/50'}`}
                            >
                                <span
                                    class={`w-1.5 h-1.5 rounded-full inline-block ${room.isOpponentOnline ? 'bg-success' : 'bg-base-content/40'}`}
                                ></span>
                                {room.isOpponentOnline ? (
                                    'Online'
                                ) : room.opponentLastSeenAt ? (
                                    <span
                                        x-data={`{ time: '${room.opponentLastSeenAt.toISOString()}' }`}
                                        x-text="formatLastSeen(time)"
                                    >
                                        Offline
                                    </span>
                                ) : (
                                    'Offline'
                                )}
                            </span>
                        )}
                    </div>
                </div>

                <div class="flex items-center gap-1.5 shrink-0">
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
                id={'chat-' + room.id}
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
                class="hidden px-4 py-2 bg-base-200/80 border-t border-base-300/80 flex items-center justify-between gap-2 text-xs shrink-0"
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
            <div class="px-4 py-3 bg-base-200/50 border-t border-base-300/80 flex gap-2 items-center shrink-0">
                <form
                    hx-post={`/room/${room.id}/upload`}
                    hx-encoding="multipart/form-data"
                    hx-target="#upload-alert"
                    hx-trigger="change"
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

                <form id="form" class="flex-1 flex gap-2 items-center" hx-ws:send>
                    <input type="hidden" name="type" value="chatting" />
                    <input type="hidden" name="roomId" value={room.id} />
                    <input id="reply-to-id" type="hidden" name="replyToId" value="" />
                    <input
                        id="input-message"
                        type="text"
                        name="message"
                        data-room-id={room.id}
                        class="input bg-base-100 border-base-300 focus:border-primary focus:outline-none flex-1 rounded-xl text-sm"
                        autocomplete="off"
                        required
                        placeholder="Tulis pesan..."
                    />
                    <button
                        type="submit"
                        class="btn btn-primary rounded-xl px-4 sm:px-5 shadow-md shadow-primary/20 gap-1.5"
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
