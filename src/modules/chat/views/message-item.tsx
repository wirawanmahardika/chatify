import { Html } from '@elysiajs/html';
import {
    ALLOWED_REACTIONS,
    type ChatMessage,
    isE2ECiphertext,
    MESSAGE_EDIT_WINDOW_MS,
    type MessageType,
} from '../model';

function getMessagePreview(
    type: MessageType,
    content: string,
    attachmentName?: string | null,
    deletedAt?: Date | null
): string {
    if (deletedAt) return '🚫 Pesan telah dihapus';
    if (type === 'image') return '📷 Gambar';
    if (type === 'file') {
        const label = attachmentName || content;
        return isE2ECiphertext(label) ? '🔒 Lampiran terenkripsi' : `📎 ${label}`;
    }
    if (isE2ECiphertext(content)) return '🔒 Pesan terenkripsi';
    return content;
}

function renderMessageContent(
    roomId: string,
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
        if (attachmentUrl.endsWith('.enc')) {
            return (
                <div
                    class="min-w-44 min-h-28 rounded-xl bg-black/10 border border-base-300/50 flex items-center justify-center px-3 py-4 text-xs opacity-80"
                    data-e2e-attachment-url={attachmentUrl}
                    data-e2e-attachment-type="image"
                    data-e2e-room={roomId}
                >
                    🔒 Memuat gambar terenkripsi...
                </div>
            );
        }
        return (
            <a href={attachmentUrl} target="_blank" rel="noopener noreferrer" class="block">
                <img
                    src={attachmentUrl}
                    alt={attachmentName || content}
                    class="max-w-full sm:max-w-xs max-h-64 rounded-xl object-cover border border-base-300/50"
                    loading="lazy"
                />
            </a>
        );
    }

    if (type === 'file' && attachmentUrl) {
        if (attachmentUrl.endsWith('.enc')) {
            const labelCipher = attachmentName || content;
            return (
                <button
                    type="button"
                    data-e2e-attachment-url={attachmentUrl}
                    data-e2e-attachment-type="file"
                    data-e2e-room={roomId}
                    class="flex items-center gap-2.5 max-w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-black/10 hover:bg-black/20 transition font-medium text-xs cursor-pointer text-left"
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
                    <span
                        class="truncate max-w-48 sm:max-w-52 underline"
                        data-msg-body="true"
                        data-e2e-cipher={isE2ECiphertext(labelCipher) ? labelCipher : undefined}
                        data-e2e-room={roomId}
                    >
                        🔒 Lampiran terenkripsi
                    </span>
                </button>
            );
        }
        return (
            <a
                href={attachmentUrl}
                download={attachmentName || content}
                class="flex items-center gap-2.5 max-w-full min-w-0 px-2.5 py-1.5 rounded-lg bg-black/10 hover:bg-black/20 transition font-medium text-xs"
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
                <span class="truncate max-w-48 sm:max-w-52 underline">
                    {attachmentName || content}
                </span>
            </a>
        );
    }

    if (isE2ECiphertext(content)) {
        return (
            <span
                class="whitespace-pre-wrap wrap-break-word"
                data-msg-body="true"
                data-e2e-cipher={content}
                data-e2e-room={roomId}
            >
                🔒 Memuat pesan terenkripsi...
            </span>
        );
    }

    return <span class="whitespace-pre-wrap wrap-break-word">{content}</span>;
}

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

            <div
                class={`flex flex-col sm:flex-row gap-1 sm:gap-1.5 max-w-full ${
                    isSelf
                        ? 'items-end sm:flex-row-reverse sm:items-center'
                        : 'items-start sm:flex-row sm:items-center'
                }`}
            >
                <div
                    class={`max-w-[85%] sm:max-w-md px-3.5 py-2.5 text-sm leading-relaxed shadow-sm ${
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
                                {message.replyTo.isDeleted ? (
                                    '🚫 Pesan telah dihapus'
                                ) : message.replyTo.type === 'image' ? (
                                    '📷 Gambar'
                                ) : message.replyTo.type === 'file' ? (
                                    isE2ECiphertext(message.replyTo.content) ? (
                                        <span
                                            data-e2e-cipher={message.replyTo.content}
                                            data-e2e-room={message.roomId}
                                        >
                                            🔒 Lampiran terenkripsi
                                        </span>
                                    ) : (
                                        `📎 ${message.replyTo.content}`
                                    )
                                ) : isE2ECiphertext(message.replyTo.content) ? (
                                    <span
                                        data-e2e-cipher={message.replyTo.content}
                                        data-e2e-room={message.roomId}
                                    >
                                        🔒 Pesan terenkripsi
                                    </span>
                                ) : (
                                    message.replyTo.content
                                )}
                            </div>
                        </button>
                    )}

                    {renderMessageContent(
                        message.roomId,
                        message.type,
                        message.content,
                        message.attachmentUrl,
                        message.attachmentName,
                        message.deletedAt
                    )}
                </div>

                {!isDeleted && (
                    <div class="opacity-70 sm:opacity-0 sm:group-hover:opacity-100 sm:focus-within:opacity-100 transition-opacity flex items-center gap-0.5 shrink-0">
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

                        <div
                            class={`dropdown dropdown-top ${isSelf ? 'dropdown-end' : 'dropdown-start'}`}
                        >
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
    const encrypted = isE2ECiphertext(message.content);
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
                data-e2ee-edit-form="true"
                data-e2e-room={message.roomId}
                class="flex flex-col gap-2 w-full max-w-md bg-base-200 border border-primary/40 rounded-2xl p-3 shadow-sm"
            >
                <input
                    type="text"
                    name="content"
                    value={encrypted ? '' : message.content}
                    placeholder={encrypted ? '🔒 Mendekripsi pesan...' : undefined}
                    data-e2e-input-cipher={encrypted ? message.content : undefined}
                    data-e2e-room={encrypted ? message.roomId : undefined}
                    maxlength="1000"
                    required
                    disabled={encrypted ? true : undefined}
                    autofocus={!encrypted ? true : undefined}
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
                    <button
                        type="submit"
                        data-e2ee-edit-submit="true"
                        disabled={encrypted ? true : undefined}
                        class="btn btn-primary btn-xs rounded-lg"
                    >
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
                {isSelf ? 'Anda' : message.username}:{' '}
                {!message.deletedAt &&
                message.type === 'text' &&
                isE2ECiphertext(message.content) ? (
                    <span data-e2e-cipher={message.content} data-e2e-room={message.roomId}>
                        🔒 Pesan terenkripsi
                    </span>
                ) : !message.deletedAt &&
                  message.type === 'file' &&
                  isE2ECiphertext(message.attachmentName || message.content) ? (
                    <>
                        📎{' '}
                        <span
                            data-e2e-cipher={message.attachmentName || message.content}
                            data-e2e-room={message.roomId}
                        >
                            🔒 Lampiran terenkripsi
                        </span>
                    </>
                ) : (
                    preview
                )}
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
