(() => {
    const E2E_PREFIX = 'e2e:v1:';
    const DB_NAME = 'chatify-e2ee';
    const STORE_NAME = 'keys';
    const PBKDF2_ITERATIONS = 600000;

    let wsConnection = null;
    let identityPromise = null;
    const roomKeyCache = new Map();
    const roomKeyPromises = new Map();

    function bytesToBase64(bytes) {
        let binary = '';
        const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
        for (let i = 0; i < arr.byteLength; i++) {
            binary += String.fromCharCode(arr[i]);
        }
        return btoa(binary);
    }

    function base64ToBytes(b64) {
        const binary = atob(b64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
            bytes[i] = binary.charCodeAt(i);
        }
        return bytes;
    }

    function openKeyDb() {
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(DB_NAME, 1);
            req.onupgradeneeded = () => {
                if (!req.result.objectStoreNames.contains(STORE_NAME)) {
                    req.result.createObjectStore(STORE_NAME);
                }
            };
            req.onsuccess = () => resolve(req.result);
            req.onerror = () => reject(req.error);
        });
    }

    async function idbGet(key) {
        const db = await openKeyDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readonly');
            const req = tx.objectStore(STORE_NAME).get(key);
            req.onsuccess = () => resolve(req.result ?? null);
            req.onerror = () => reject(req.error);
        });
    }

    async function idbSet(key, value) {
        const db = await openKeyDb();
        return new Promise((resolve, reject) => {
            const tx = db.transaction(STORE_NAME, 'readwrite');
            const req = tx.objectStore(STORE_NAME).put(value, key);
            req.onsuccess = () => resolve();
            req.onerror = () => reject(req.error);
        });
    }

    function showStatusAlert(containerId, status, message) {
        const container = document.getElementById(containerId);
        if (!container) return;
        container.replaceChildren();

        const box = document.createElement('div');
        box.className = `alert ${status === 'success' ? 'alert-success' : 'alert-error'} text-xs py-2.5 rounded-xl`;
        const span = document.createElement('span');
        span.textContent = message;
        box.appendChild(span);
        container.appendChild(box);
    }

    async function deriveBackupKey(passphrase, saltBytes, iterations = PBKDF2_ITERATIONS) {
        const baseKey = await crypto.subtle.importKey(
            'raw',
            new TextEncoder().encode(passphrase),
            'PBKDF2',
            false,
            ['deriveKey']
        );
        return crypto.subtle.deriveKey(
            {
                name: 'PBKDF2',
                salt: saltBytes,
                iterations,
                hash: 'SHA-256',
            },
            baseKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    }

    async function ensureIdentityKey(options = { allowAutoGenerate: true }) {
        if (!window.crypto?.subtle) return null;
        if (identityPromise) return identityPromise;

        identityPromise = (async () => {
            const meRes = await fetch('/e2ee/me', { credentials: 'same-origin' });
            if (!meRes.ok) return null;
            const me = await meRes.json();
            const storageKey = `identity:${me.userId}`;
            let stored = await idbGet(storageKey);

            if (!stored?.privateJwk || !stored?.publicJwk) {
                if (me.hasBackup && options.allowAutoGenerate !== 'force') {
                    window.dispatchEvent(
                        new CustomEvent('chatify:e2ee:needs-restore', {
                            detail: { userId: me.userId },
                        })
                    );
                    return null;
                }

                const keyPair = await crypto.subtle.generateKey(
                    { name: 'ECDH', namedCurve: 'P-256' },
                    true,
                    ['deriveKey']
                );
                const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
                const privateJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
                stored = { publicJwk, privateJwk };
                await idbSet(storageKey, stored);
            }

            const publicKeyStr = JSON.stringify(stored.publicJwk);
            if (me.publicKey !== publicKeyStr) {
                await fetch('/e2ee/keys', {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    credentials: 'same-origin',
                    body: JSON.stringify({ publicKey: publicKeyStr }),
                });
            }

            const privateKey = await crypto.subtle.importKey(
                'jwk',
                stored.privateJwk,
                { name: 'ECDH', namedCurve: 'P-256' },
                false,
                ['deriveKey']
            );

            return {
                userId: me.userId,
                publicKeyStr,
                publicJwk: stored.publicJwk,
                privateJwk: stored.privateJwk,
                privateKey,
            };
        })();

        try {
            const result = await identityPromise;
            if (!result) identityPromise = null;
            return result;
        } catch (err) {
            identityPromise = null;
            throw err;
        }
    }

    async function createKeyBackup(passphrase) {
        if (!passphrase || passphrase.length < 8) {
            throw new Error('Passphrase pemulihan minimal 8 karakter');
        }

        const identity = await ensureIdentityKey();
        if (!identity) {
            throw new Error('Kunci identitas belum tersedia di perangkat ini');
        }

        const salt = crypto.getRandomValues(new Uint8Array(16));
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const wrappingKey = await deriveBackupKey(passphrase, salt, PBKDF2_ITERATIONS);

        const payload = new TextEncoder().encode(
            JSON.stringify({
                publicJwk: identity.publicJwk,
                privateJwk: identity.privateJwk,
            })
        );
        const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, wrappingKey, payload);

        const envelope = JSON.stringify({
            v: 1,
            iter: PBKDF2_ITERATIONS,
            salt: bytesToBase64(salt),
            iv: bytesToBase64(iv),
            cipher: bytesToBase64(cipher),
        });

        const res = await fetch('/e2ee/keys', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({
                publicKey: identity.publicKeyStr,
                encryptedPrivateKey: envelope,
            }),
        });
        if (!res.ok) {
            throw new Error('Gagal menyimpan cadangan kunci ke server');
        }
        return true;
    }

    async function restoreKeyBackup(passphrase) {
        if (!passphrase) {
            throw new Error('Passphrase pemulihan wajib diisi');
        }

        const [meRes, backupRes] = await Promise.all([
            fetch('/e2ee/me', { credentials: 'same-origin' }),
            fetch('/e2ee/backup', { credentials: 'same-origin' }),
        ]);
        if (!meRes.ok || !backupRes.ok) {
            throw new Error('Gagal mengambil data cadangan dari server');
        }
        const me = await meRes.json();
        const backupData = await backupRes.json();
        if (!backupData.encryptedPrivateKey) {
            throw new Error('Belum ada cadangan kunci tersimpan untuk akun ini');
        }

        let envelope;
        try {
            envelope = JSON.parse(backupData.encryptedPrivateKey);
        } catch {
            throw new Error('Format cadangan kunci tidak valid');
        }

        const salt = base64ToBytes(envelope.salt);
        const iv = base64ToBytes(envelope.iv);
        const cipher = base64ToBytes(envelope.cipher);
        const iter = Number(envelope.iter) || PBKDF2_ITERATIONS;

        const wrappingKey = await deriveBackupKey(passphrase, salt, iter);
        let decrypted;
        try {
            decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, wrappingKey, cipher);
        } catch {
            throw new Error('Passphrase pemulihan salah');
        }

        const parsed = JSON.parse(new TextDecoder().decode(decrypted));
        if (!parsed?.publicJwk || !parsed?.privateJwk) {
            throw new Error('Isi cadangan kunci rusak');
        }

        await idbSet(`identity:${me.userId}`, {
            publicJwk: parsed.publicJwk,
            privateJwk: parsed.privateJwk,
        });

        identityPromise = null;
        roomKeyCache.clear();
        roomKeyPromises.clear();

        await ensureIdentityKey();
        await decryptVisibleMessages();
        window.dispatchEvent(new CustomEvent('chatify:e2ee:restored'));
        return true;
    }

    async function deriveWrappingKey(myPrivateKey, peerPublicKeyStr) {
        const peerJwk = JSON.parse(peerPublicKeyStr);
        const peerPublicKey = await crypto.subtle.importKey(
            'jwk',
            peerJwk,
            { name: 'ECDH', namedCurve: 'P-256' },
            false,
            []
        );
        return crypto.subtle.deriveKey(
            { name: 'ECDH', public: peerPublicKey },
            myPrivateKey,
            { name: 'AES-GCM', length: 256 },
            false,
            ['encrypt', 'decrypt']
        );
    }

    async function wrapRoomKeyForMember(roomKeyRaw, myPrivateKey, memberPublicKeyStr) {
        const wrappingKey = await deriveWrappingKey(myPrivateKey, memberPublicKeyStr);
        const iv = crypto.getRandomValues(new Uint8Array(12));
        const encrypted = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv },
            wrappingKey,
            roomKeyRaw
        );
        return `${bytesToBase64(iv)}:${bytesToBase64(encrypted)}`;
    }

    async function unwrapRoomKey(encryptedKeyStr, myPrivateKey, senderPublicKeyStr) {
        const [ivB64, cipherB64] = encryptedKeyStr.split(':');
        if (!ivB64 || !cipherB64) throw new Error('Format kunci ruang tidak valid');

        const wrappingKey = await deriveWrappingKey(myPrivateKey, senderPublicKeyStr);
        const rawKey = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
            wrappingKey,
            base64ToBytes(cipherB64)
        );
        return crypto.subtle.importKey('raw', rawKey, { name: 'AES-GCM', length: 256 }, true, [
            'encrypt',
            'decrypt',
        ]);
    }

    async function ensureRoomKey(roomId) {
        if (roomKeyCache.has(roomId)) return roomKeyCache.get(roomId);
        if (roomKeyPromises.has(roomId)) return roomKeyPromises.get(roomId);

        const promise = (async () => {
            const identity = await ensureIdentityKey();
            if (!identity) return null;

            const res = await fetch(`/e2ee/room/${roomId}`, { credentials: 'same-origin' });
            if (!res.ok) return null;
            const bundle = await res.json();

            let roomKey = null;
            if (bundle.myRoomKey) {
                try {
                    roomKey = await unwrapRoomKey(
                        bundle.myRoomKey.encryptedKey,
                        identity.privateKey,
                        bundle.myRoomKey.senderPublicKey
                    );
                } catch {
                    return null;
                }
            } else {
                roomKey = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
                    'encrypt',
                    'decrypt',
                ]);
            }

            const missingMembers = (bundle.members || []).filter(
                (m) => m.publicKey && (!m.hasRoomKey || !bundle.myRoomKey)
            );
            if (missingMembers.length > 0) {
                const rawKey = await crypto.subtle.exportKey('raw', roomKey);
                const keysPayload = [];
                for (const member of missingMembers) {
                    const encryptedKey = await wrapRoomKeyForMember(
                        rawKey,
                        identity.privateKey,
                        member.publicKey
                    );
                    keysPayload.push({
                        userId: member.userId,
                        encryptedKey,
                        senderPublicKey: identity.publicKeyStr,
                        keyVersion: bundle.myRoomKey?.keyVersion ?? 1,
                    });
                }
                if (keysPayload.length > 0) {
                    await fetch(`/e2ee/room/${roomId}/keys`, {
                        method: 'POST',
                        headers: { 'Content-Type': 'application/json' },
                        credentials: 'same-origin',
                        body: JSON.stringify({ keys: keysPayload }),
                    });
                }
            }

            roomKeyCache.set(roomId, roomKey);
            return roomKey;
        })();

        roomKeyPromises.set(roomId, promise);
        try {
            return await promise;
        } finally {
            roomKeyPromises.delete(roomId);
        }
    }

    async function encryptForRoom(roomId, plaintext) {
        const roomKey = await ensureRoomKey(roomId);
        if (!roomKey) return null;

        const iv = crypto.getRandomValues(new Uint8Array(12));
        const encoded = new TextEncoder().encode(plaintext);
        const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, roomKey, encoded);
        return `${E2E_PREFIX}${bytesToBase64(iv)}:${bytesToBase64(cipher)}`;
    }

    async function decryptForRoom(roomId, envelope) {
        if (!envelope?.startsWith(E2E_PREFIX)) return envelope;
        const payload = envelope.slice(E2E_PREFIX.length);
        const [ivB64, cipherB64] = payload.split(':');
        if (!ivB64 || !cipherB64) return null;

        const roomKey = await ensureRoomKey(roomId);
        if (!roomKey) return null;

        const decrypted = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
            roomKey,
            base64ToBytes(cipherB64)
        );
        return new TextDecoder().decode(decrypted);
    }

    async function decryptEditInputs(root = document) {
        const inputs = root.querySelectorAll('input[data-e2e-input-cipher]');
        for (const input of inputs) {
            if (!(input instanceof HTMLInputElement)) continue;
            if (input.dataset.e2eDecrypted === 'true') continue;

            const cipher = input.dataset.e2eInputCipher;
            const roomId = input.dataset.e2eRoom;
            if (!cipher || !roomId) continue;

            const form = input.closest('form');
            const submitBtn = form?.querySelector('[data-e2ee-edit-submit]');

            try {
                const plaintext = await decryptForRoom(roomId, cipher);
                if (plaintext !== null) {
                    input.value = plaintext;
                    input.placeholder = '';
                    input.disabled = false;
                    input.dataset.e2eDecrypted = 'true';
                    if (submitBtn instanceof HTMLButtonElement) {
                        submitBtn.disabled = false;
                    }
                    input.focus();
                    input.setSelectionRange(plaintext.length, plaintext.length);
                } else {
                    input.value = '';
                    input.placeholder = '🔒 Tidak dapat mendekripsi pesan di perangkat ini';
                }
            } catch {
                input.value = '';
                input.placeholder = '🔒 Gagal mendekripsi pesan';
            }
        }
    }

    async function decryptVisibleMessages(root = document) {
        const nodes = root.querySelectorAll('[data-e2e-cipher]');
        for (const el of nodes) {
            if (!(el instanceof HTMLElement)) continue;
            if (el.dataset.e2eDecrypted === 'true') continue;

            const cipher = el.dataset.e2eCipher;
            const roomId = el.dataset.e2eRoom;
            if (!cipher || !roomId) continue;

            try {
                const plaintext = await decryptForRoom(roomId, cipher);
                if (plaintext !== null) {
                    el.textContent = plaintext;
                    el.dataset.e2eDecrypted = 'true';
                } else {
                    el.textContent =
                        '🔒 Pesan terenkripsi (kunci belum dipulihkan di perangkat ini)';
                }
            } catch {
                el.textContent = '🔒 Pesan terenkripsi (gagal mendekripsi)';
            }
        }

        await decryptEditInputs(root);
    }

    window.chatifyE2EE = {
        ensureIdentityKey,
        createKeyBackup,
        restoreKeyBackup,
        ensureRoomKey,
        encryptForRoom,
        decryptForRoom,
        decryptVisibleMessages,
    };

    document.body.addEventListener('htmx:ws:after:connection', (event) => {
        wsConnection = event.detail?.connection ?? null;
    });

    // Tangani form cadangan & pemulihan kunci E2EE sepenuhnya di browser
    document.body.addEventListener('submit', async (event) => {
        const form = event.target;
        if (!(form instanceof HTMLFormElement)) return;

        if (form.matches('[data-e2ee-backup-form]')) {
            event.preventDefault();
            const alertId = form.dataset.alertTarget || 'e2ee-backup-alert';
            const pass = form.querySelector('input[name="passphrase"]')?.value || '';
            const confirmPass = form.querySelector('input[name="confirmPassphrase"]')?.value || '';
            if (pass !== confirmPass) {
                showStatusAlert(alertId, 'error', 'Konfirmasi passphrase tidak cocok');
                return;
            }
            try {
                await createKeyBackup(pass);
                form.reset();
                showStatusAlert(
                    alertId,
                    'success',
                    'Cadangan kunci berhasil dienkripsi di browser dan disimpan ke server.'
                );
            } catch (err) {
                showStatusAlert(
                    alertId,
                    'error',
                    err instanceof Error ? err.message : 'Gagal membuat cadangan kunci'
                );
            }
            return;
        }

        if (form.matches('[data-e2ee-restore-form]')) {
            event.preventDefault();
            const alertId = form.dataset.alertTarget || 'e2ee-restore-alert';
            const pass = form.querySelector('input[name="passphrase"]')?.value || '';
            try {
                await restoreKeyBackup(pass);
                form.reset();
                showStatusAlert(
                    alertId,
                    'success',
                    'Kunci E2EE berhasil dipulihkan di perangkat ini.'
                );
            } catch (err) {
                showStatusAlert(
                    alertId,
                    'error',
                    err instanceof Error ? err.message : 'Gagal memulihkan kunci'
                );
            }
        }
    });

    function getOpenSocket(form) {
        const direct = wsConnection?.socket;
        if (direct && direct.readyState === WebSocket.OPEN) return direct;
        const owner = form?.closest?.('[hx-ws\\:connect]');
        const fallback = owner?._htmx?.ws?.connection?.socket;
        if (fallback && fallback.readyState === WebSocket.OPEN) return fallback;
        return null;
    }

    // Enkripsi pesan keluar sebelum dikirim lewat WebSocket
    document.body.addEventListener(
        'submit',
        async (event) => {
            const form = event.target;
            if (!(form instanceof HTMLFormElement) || form.id !== 'form') return;

            if (form.dataset.e2eeBypass === 'true') {
                delete form.dataset.e2eeBypass;
                return;
            }

            const msgInput = form.querySelector('#input-message');
            const roomInput = form.querySelector('input[name="roomId"]');
            const replyInput = form.querySelector('#reply-to-id');
            if (
                !(msgInput instanceof HTMLInputElement) ||
                !(roomInput instanceof HTMLInputElement)
            ) {
                return;
            }

            const rawText = msgInput.value.trim();
            const roomId = roomInput.value;
            if (!rawText || !roomId || rawText.startsWith(E2E_PREFIX)) return;

            event.preventDefault();
            event.stopImmediatePropagation();

            let messageToSend = rawText;
            try {
                const encrypted = await encryptForRoom(roomId, rawText);
                if (encrypted) {
                    messageToSend = encrypted;
                }
            } catch {
                // Fallback ke teks biasa jika Web Crypto gagal
            }

            const replyToId =
                replyInput instanceof HTMLInputElement && replyInput.value
                    ? Number(replyInput.value)
                    : undefined;

            const socket = getOpenSocket(form);
            if (socket) {
                socket.send(
                    JSON.stringify({
                        type: 'chatting',
                        roomId,
                        message: messageToSend,
                        ...(replyToId ? { replyToId } : {}),
                    })
                );
                msgInput.value = '';
                if (replyInput instanceof HTMLInputElement) replyInput.value = '';
                const replyBar = document.getElementById('reply-preview');
                if (replyBar) {
                    replyBar.classList.add('hidden');
                    replyBar.classList.remove('flex');
                }
                try {
                    socket.send(JSON.stringify({ type: 'typing', roomId, isTyping: false }));
                } catch {
                    // Abaikan jika socket sedang ditutup
                }
            } else {
                msgInput.value = messageToSend;
                form.dataset.e2eeBypass = 'true';
                form.requestSubmit();
            }
        },
        true
    );

    // Enkripsi pesan yang diedit sebelum dikirim lewat HTMX PATCH
    document.body.addEventListener(
        'submit',
        async (event) => {
            const form = event.target;
            if (!(form instanceof HTMLFormElement) || !form.matches('[data-e2ee-edit-form]')) {
                return;
            }

            if (form.dataset.e2eeBypass === 'true') {
                delete form.dataset.e2eeBypass;
                return;
            }

            const contentInput = form.querySelector('input[name="content"]');
            const roomId = form.dataset.e2eRoom;
            if (!(contentInput instanceof HTMLInputElement) || !roomId) return;

            const rawText = contentInput.value.trim();
            if (!rawText || rawText.startsWith(E2E_PREFIX)) return;

            event.preventDefault();
            event.stopImmediatePropagation();

            const submitBtn = form.querySelector('[data-e2ee-edit-submit]');
            if (submitBtn instanceof HTMLButtonElement) {
                submitBtn.disabled = true;
            }

            try {
                const encrypted = await encryptForRoom(roomId, rawText);
                if (encrypted) {
                    form.dataset.e2eePendingCipher = encrypted;
                }
            } catch {
                // Fallback ke teks biasa jika Web Crypto gagal
            } finally {
                if (submitBtn instanceof HTMLButtonElement) {
                    submitBtn.disabled = false;
                }
            }

            form.dataset.e2eeBypass = 'true';
            form.requestSubmit();
        },
        true
    );

    // Ganti body `content` pada request HTMX edit dengan ciphertext tanpa mengubah input
    document.body.addEventListener('htmx:config:request', (event) => {
        const ctx = event.detail?.ctx;
        const source = ctx?.sourceElement;
        if (!(source instanceof HTMLFormElement) || !source.dataset.e2eePendingCipher) return;

        const cipher = source.dataset.e2eePendingCipher;
        delete source.dataset.e2eePendingCipher;

        const body = ctx.request?.body;
        if (body instanceof FormData || body instanceof URLSearchParams) {
            body.set('content', cipher);
        } else if (body && typeof body === 'object') {
            body.content = cipher;
        }
    });

    document.addEventListener('DOMContentLoaded', () => {
        ensureIdentityKey()
            .then(() => decryptVisibleMessages())
            .catch(() => {});
    });

    document.body.addEventListener('htmx:after:swap', (event) => {
        const target =
            event.detail?.target instanceof Element && event.detail.target.isConnected
                ? event.detail.target
                : document;
        decryptVisibleMessages(target).catch(() => {});
    });

    document.body.addEventListener('htmx:ws:after:message:incoming', () => {
        decryptVisibleMessages().catch(() => {});
    });
})();
