let activeWsConnection = null;
let typingTimeout = null;
let lastTypingRoomId = null;

document.body.addEventListener('htmx:ws:after:connection', (event) => {
    activeWsConnection = event.detail?.connection ?? null;
});

document.body.addEventListener('htmx:ws:after:message:outgoing', () => {
    const input = document.querySelector('#input-message');
    if (input) {
        sendTypingState(input.dataset.roomId, false);
        input.value = '';
    }
    clearReplyTarget();
});

document.body.addEventListener('htmx:ws:after:message:incoming', () => {
    const wsMessages = document.querySelectorAll('[data-ws-msg="true"]');
    const latest = wsMessages[wsMessages.length - 1];
    if (!latest) return;

    scrollToBottom();

    latest.removeAttribute('data-ws-msg');
    const roomId = latest.dataset.roomId;
    const isSelf = latest.dataset.isSelf === 'true';
    const sender = latest.dataset.sender || 'Seseorang';
    const preview = latest.dataset.preview || '';

    if (isSelf || !roomId) return;

    if (window.__activeRoomId === roomId) {
        fetch(`/room/${roomId}/read`, { method: 'POST' }).catch(() => {});
        return;
    }

    incrementUnreadBadge(roomId);
    if (!isRoomMuted(roomId)) {
        showMessageToast(sender, preview);
    }
});

document.body.addEventListener('click', (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const replyBtn = target.closest('[data-reply-id]');
    if (replyBtn instanceof HTMLElement) {
        const replyId = replyBtn.dataset.replyId || '';
        const msgEl = replyId ? document.getElementById(`msg-${replyId}`) : null;
        const decryptedBody = msgEl?.querySelector('[data-msg-body][data-e2e-decrypted="true"]');
        const previewText = decryptedBody?.textContent?.trim()
            ? decryptedBody.textContent.trim().slice(0, 80)
            : replyBtn.dataset.replyPreview || '';
        setReplyTarget(replyId, replyBtn.dataset.replyUser || 'Pengguna', previewText);
        return;
    }

    if (target.closest('#reply-cancel-btn')) {
        clearReplyTarget();
        return;
    }

    const jumpBtn = target.closest('[data-jump-msg-id]');
    if (jumpBtn instanceof HTMLElement) {
        const msgId = jumpBtn.dataset.jumpMsgId;
        if (!msgId) return;
        const el = document.getElementById(`msg-${msgId}`);
        if (el) {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
            el.classList.add('ring-2', 'ring-primary', 'rounded-2xl');
            setTimeout(() => {
                el.classList.remove('ring-2', 'ring-primary', 'rounded-2xl');
            }, 1500);
        }
    }
});

document.body.addEventListener('input', (event) => {
    const target = event.target;
    if (!(target instanceof HTMLInputElement) || target.id !== 'input-message') return;

    const roomId = target.dataset.roomId;
    if (!roomId) return;

    sendTypingState(roomId, true);
    clearTimeout(typingTimeout);
    typingTimeout = setTimeout(() => {
        sendTypingState(roomId, false);
    }, 2000);
});

function setReplyTarget(messageId, username, preview) {
    const hiddenInput = document.getElementById('reply-to-id');
    const previewBar = document.getElementById('reply-preview');
    const userEl = document.getElementById('reply-preview-user');
    const textEl = document.getElementById('reply-preview-text');
    const msgInput = document.getElementById('input-message');
    if (!hiddenInput || !previewBar || !userEl || !textEl) return;

    hiddenInput.value = messageId;
    userEl.textContent = username;
    textEl.textContent = preview;
    previewBar.classList.remove('hidden');
    previewBar.classList.add('flex');
    if (msgInput) msgInput.focus();
}

function clearReplyTarget() {
    const hiddenInput = document.getElementById('reply-to-id');
    const previewBar = document.getElementById('reply-preview');
    if (hiddenInput) hiddenInput.value = '';
    if (previewBar) {
        previewBar.classList.add('hidden');
        previewBar.classList.remove('flex');
    }
}

function isRoomMuted(roomId) {
    const badge = document.getElementById(`room-muted-${roomId}`);
    if (badge && badge.dataset.muted !== undefined) {
        return badge.dataset.muted === 'true';
    }
    const item = document.getElementById(`room-item-${roomId}`);
    return item?.dataset?.muted === 'true';
}

function sendTypingState(roomId, isTyping) {
    const socket = activeWsConnection?.socket;
    if (!roomId || !socket || socket.readyState !== WebSocket.OPEN) return;
    if (!isTyping && lastTypingRoomId !== roomId) return;

    lastTypingRoomId = isTyping ? roomId : null;
    try {
        socket.send(JSON.stringify({ type: 'typing', roomId, isTyping }));
    } catch {
        // Ignore if socket is closing
    }
}

function clearUnreadBadge(roomId) {
    const badge = document.getElementById(`unread-badge-${roomId}`);
    if (!badge) return;
    badge.textContent = '0';
    badge.classList.add('hidden');
}

function incrementUnreadBadge(roomId) {
    const badge = document.getElementById(`unread-badge-${roomId}`);
    if (!badge) return;
    const next = (parseInt(badge.textContent || '0', 10) || 0) + 1;
    badge.textContent = String(next);
    badge.classList.remove('hidden');
}

function showMessageToast(sender, preview) {
    const container = document.getElementById('toast-container');
    if (!container) return;

    const toast = document.createElement('div');
    toast.className =
        'alert alert-info shadow-lg text-sm max-w-[calc(100vw-2rem)] sm:max-w-xs wrap-break-word';
    const textSpan = document.createElement('span');
    textSpan.textContent = `${sender}: ${preview}`;
    toast.appendChild(textSpan);

    container.appendChild(toast);
    setTimeout(() => toast.remove(), 4000);
}

function scrollToBottom() {
    const chatWindow = document.querySelector('[chat-window]');
    if (chatWindow) chatWindow.scrollTop = chatWindow.scrollHeight;
}

function formatChatTime(dateInput) {
    const date = new Date(dateInput);
    const now = new Date();

    const isToday = date.toDateString() === now.toDateString();

    const yesterday = new Date(now);
    yesterday.setDate(now.getDate() - 1);
    const isYesterday = date.toDateString() === yesterday.toDateString();

    const timeStr = date.toLocaleTimeString('id-ID', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
    });

    if (isToday) {
        return timeStr;
    }

    if (isYesterday) {
        return `Kemarin ${timeStr}`;
    }

    const dateStr = date.toLocaleDateString('id-ID', {
        day: '2-digit',
        month: 'short',
    });

    return `${dateStr} ${timeStr}`;
}

function formatLastSeen(dateInput) {
    if (!dateInput) return 'Offline';
    const date = new Date(dateInput);
    const diffMs = Date.now() - date.getTime();
    if (diffMs < 60_000) return 'Terakhir dilihat baru saja';
    if (diffMs < 3_600_000) {
        const mins = Math.floor(diffMs / 60_000);
        return `Terakhir dilihat ${mins} menit lalu`;
    }
    return `Terakhir dilihat ${formatChatTime(date)}`;
}
