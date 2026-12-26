(() => {
    const E2E_CIPHER_REGEX = /^e2e:v([1-9]\d*):/;
    const E2E_BLOB_MAGIC = [0x45, 0x32, 0x45, 0x31]; // "E2E1"
    const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;
    const ALLOWED_UPLOAD_MIMES = new Set([
        'image/jpeg',
        'image/png',
        'image/gif',
        'image/webp',
        'application/pdf',
        'text/plain',
        'application/zip',
        'application/x-zip-compressed',
    ]);
    const DB_NAME = 'chatify-e2ee';
    const STORE_NAME = 'keys';
    const PBKDF2_ITERATIONS = 600000;

    let wsConnection = null;
    let identityPromise = null;
    const roomKeyCache = new Map(); // `${roomId}:${version}` -> CryptoKey
    const roomCurrentVersionCache = new Map(); // roomId -> number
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
        roomCurrentVersionCache.clear();
        roomKeyPromises.clear();

        await ensureIdentityKey();
        await decryptVisibleMessages();
        window.dispatchEvent(new CustomEvent('chatify:e2ee:restored'));
        return true;
    }

    async function resetIdentityKey() {
        if (!window.crypto?.subtle) {
            throw new Error('Web Crypto API tidak tersedia di browser ini');
        }

        const meRes = await fetch('/e2ee/me', { credentials: 'same-origin' });
        if (!meRes.ok) {
            throw new Error('Gagal memeriksa akun Anda');
        }
        const me = await meRes.json();

        const keyPair = await crypto.subtle.generateKey(
            { name: 'ECDH', namedCurve: 'P-256' },
            true,
            ['deriveKey']
        );
        const publicJwk = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
        const privateJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
        const publicKeyStr = JSON.stringify(publicJwk);

        const res = await fetch('/e2ee/reset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            credentials: 'same-origin',
            body: JSON.stringify({ publicKey: publicKeyStr }),
        });
        if (!res.ok) {
            throw new Error('Gagal mereset kunci enkripsi di server');
        }

        await idbSet(`identity:${me.userId}`, { publicJwk, privateJwk });

        identityPromise = null;
        roomKeyCache.clear();
        roomCurrentVersionCache.clear();
        roomKeyPromises.clear();

        await ensureIdentityKey();
        window.dispatchEvent(new CustomEvent('chatify:e2ee:restored'));
        window.dispatchEvent(new CustomEvent('chatify:e2ee:reset'));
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

    async function ensureRoomKey(roomId, requestedVersion = null) {
        if (requestedVersion !== null) {
            const cached = roomKeyCache.get(`${roomId}:${requestedVersion}`);
            if (cached) return { key: cached, version: requestedVersion };
        } else {
            const currentVer = roomCurrentVersionCache.get(roomId);
            if (currentVer !== undefined) {
                const cached = roomKeyCache.get(`${roomId}:${currentVer}`);
                if (cached) return { key: cached, version: currentVer };
            }
        }

        const inflightKey = `${roomId}:${requestedVersion ?? 'current'}`;
        if (roomKeyPromises.has(inflightKey)) return roomKeyPromises.get(inflightKey);

        const promise = (async () => {
            const identity = await ensureIdentityKey();
            if (!identity) return null;

            const res = await fetch(`/e2ee/room/${roomId}`, { credentials: 'same-origin' });
            if (!res.ok) return null;
            const bundle = await res.json();

            const currentVersion = Number(bundle.currentKeyVersion) || 1;
            roomCurrentVersionCache.set(roomId, currentVersion);

            // Unwrap semua versi kunci yang tersedia agar pesan lama tetap bisa dibaca
            const allKeys = Array.isArray(bundle.myRoomKeys)
                ? bundle.myRoomKeys
                : bundle.myRoomKey
                  ? [bundle.myRoomKey]
                  : [];

            for (const item of allKeys) {
                const ver = Number(item.keyVersion) || 1;
                const cacheKey = `${roomId}:${ver}`;
                if (roomKeyCache.has(cacheKey)) continue;
                try {
                    const unwrapped = await unwrapRoomKey(
                        item.encryptedKey,
                        identity.privateKey,
                        item.senderPublicKey
                    );
                    roomKeyCache.set(cacheKey, unwrapped);
                } catch {
                    // Lewati jika versi kunci tertentu tidak bisa dibuka oleh kunci identitas saat ini
                }
            }

            if (requestedVersion !== null) {
                const targetKey = roomKeyCache.get(`${roomId}:${requestedVersion}`) ?? null;
                return targetKey ? { key: targetKey, version: requestedVersion } : null;
            }

            const currentCacheKey = `${roomId}:${currentVersion}`;
            let currentKey = roomKeyCache.get(currentCacheKey) ?? null;
            const createdFreshKey = !currentKey;

            if (!currentKey) {
                currentKey = await crypto.subtle.generateKey(
                    { name: 'AES-GCM', length: 256 },
                    true,
                    ['encrypt', 'decrypt']
                );
                roomKeyCache.set(currentCacheKey, currentKey);
            }

            const missingMembers = (bundle.members || []).filter(
                (m) => m.publicKey && (!m.hasRoomKey || createdFreshKey)
            );
            if (missingMembers.length > 0) {
                const rawKey = await crypto.subtle.exportKey('raw', currentKey);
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
                        keyVersion: currentVersion,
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

            return { key: currentKey, version: currentVersion };
        })();

        roomKeyPromises.set(inflightKey, promise);
        try {
            return await promise;
        } finally {
            roomKeyPromises.delete(inflightKey);
        }
    }

    async function encryptForRoom(roomId, plaintext) {
        const entry = await ensureRoomKey(roomId);
        if (!entry) return null;

        const iv = crypto.getRandomValues(new Uint8Array(12));
        const encoded = new TextEncoder().encode(plaintext);
        const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, entry.key, encoded);
        return `e2e:v${entry.version}:${bytesToBase64(iv)}:${bytesToBase64(cipher)}`;
    }

    async function decryptForRoom(roomId, envelope) {
        if (typeof envelope !== 'string') return envelope;
        const match = envelope.match(E2E_CIPHER_REGEX);
        if (!match) return envelope;

        const version = Number(match[1]);
        const payload = envelope.slice(match[0].length);
        const [ivB64, cipherB64] = payload.split(':');
        if (!ivB64 || !cipherB64) return null;

        const entry = await ensureRoomKey(roomId, version);
        if (!entry) return null;

        const decrypted = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv: base64ToBytes(ivB64) },
            entry.key,
            base64ToBytes(cipherB64)
        );
        return new TextDecoder().decode(decrypted);
    }

    async function encryptAttachmentForRoom(roomId, file) {
        const entry = await ensureRoomKey(roomId);
        if (!entry) return null;

        const normalizedMime = (file.type || 'application/octet-stream')
            .split(';')[0]
            .trim()
            .toLowerCase();
        const metaBytes = new TextEncoder().encode(
            JSON.stringify({
                name: file.name || 'lampiran',
                mime: normalizedMime,
            })
        );
        if (metaBytes.byteLength > 65535) {
            throw new Error('Metadata file terlalu besar');
        }

        const fileBytes = new Uint8Array(await file.arrayBuffer());
        const plainPayload = new Uint8Array(2 + metaBytes.byteLength + fileBytes.byteLength);
        const plainView = new DataView(plainPayload.buffer);
        plainView.setUint16(0, metaBytes.byteLength, false);
        plainPayload.set(metaBytes, 2);
        plainPayload.set(fileBytes, 2 + metaBytes.byteLength);

        const iv = crypto.getRandomValues(new Uint8Array(12));
        const cipherBuffer = await crypto.subtle.encrypt(
            { name: 'AES-GCM', iv },
            entry.key,
            plainPayload
        );
        const cipherBytes = new Uint8Array(cipherBuffer);

        const output = new Uint8Array(4 + 4 + 12 + cipherBytes.byteLength);
        output.set(E2E_BLOB_MAGIC, 0);
        new DataView(output.buffer).setUint32(4, entry.version, false);
        output.set(iv, 8);
        output.set(cipherBytes, 20);
        return output;
    }

    async function decryptAttachmentBlob(roomId, url) {
        const res = await fetch(url, { credentials: 'same-origin' });
        if (!res.ok) throw new Error('Gagal mengunduh lampiran terenkripsi');

        const bytes = new Uint8Array(await res.arrayBuffer());
        if (bytes.byteLength <= 20) throw new Error('Berkas terenkripsi rusak');
        for (let i = 0; i < E2E_BLOB_MAGIC.length; i++) {
            if (bytes[i] !== E2E_BLOB_MAGIC[i]) {
                throw new Error('Header berkas terenkripsi tidak valid');
            }
        }

        const version = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(
            4,
            false
        );
        const iv = bytes.slice(8, 20);
        const cipher = bytes.slice(20);

        const entry = await ensureRoomKey(roomId, version);
        if (!entry) return null;

        const decryptedBuffer = await crypto.subtle.decrypt(
            { name: 'AES-GCM', iv },
            entry.key,
            cipher
        );
        const plain = new Uint8Array(decryptedBuffer);
        if (plain.byteLength < 2) throw new Error('Payload lampiran rusak');

        const metaLen = new DataView(plain.buffer, plain.byteOffset, plain.byteLength).getUint16(
            0,
            false
        );
        if (2 + metaLen > plain.byteLength) throw new Error('Metadata lampiran rusak');

        const meta = JSON.parse(new TextDecoder().decode(plain.slice(2, 2 + metaLen)));
        const fileBytes = plain.slice(2 + metaLen);
        const mime = typeof meta?.mime === 'string' ? meta.mime : 'application/octet-stream';
        const name = typeof meta?.name === 'string' && meta.name ? meta.name : 'lampiran';
        return {
            blob: new Blob([fileBytes], { type: mime }),
            name,
            mime,
        };
    }

    async function decryptVisibleAttachments(root = document) {
        const imageContainers = root.querySelectorAll(
            '[data-e2e-attachment-url][data-e2e-attachment-type="image"]'
        );
        for (const el of imageContainers) {
            if (!(el instanceof HTMLElement)) continue;
            if (el.dataset.e2eDecrypted === 'true' || el.dataset.e2eLoading === 'true') continue;

            const url = el.dataset.e2eAttachmentUrl;
            const roomId = el.dataset.e2eRoom;
            if (!url || !roomId) continue;

            el.dataset.e2eLoading = 'true';
            try {
                const decrypted = await decryptAttachmentBlob(roomId, url);
                if (!decrypted) {
                    el.textContent = '🔒 Gambar terenkripsi (kunci belum dipulihkan)';
                    continue;
                }
                const blobUrl = URL.createObjectURL(decrypted.blob);
                const link = document.createElement('a');
                link.href = blobUrl;
                link.target = '_blank';
                link.rel = 'noopener noreferrer';
                link.className = 'block';

                const img = document.createElement('img');
                img.src = blobUrl;
                img.alt = decrypted.name;
                img.className =
                    'max-w-xs max-h-64 rounded-xl object-cover border border-base-300/50';
                img.loading = 'lazy';

                link.appendChild(img);
                el.replaceChildren(link);
                el.className = '';
                el.dataset.e2eDecrypted = 'true';
            } catch {
                el.textContent = '🔒 Gagal mendekripsi gambar';
            } finally {
                delete el.dataset.e2eLoading;
            }
        }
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
        await decryptVisibleAttachments(root);
    }

    window.chatifyE2EE = {
        ensureIdentityKey,
        createKeyBackup,
        restoreKeyBackup,
        resetIdentityKey,
        ensureRoomKey,
        encryptForRoom,
        decryptForRoom,
        encryptAttachmentForRoom,
        decryptAttachmentBlob,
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
            if (!rawText || !roomId || E2E_CIPHER_REGEX.test(rawText)) return;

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
            if (!rawText || E2E_CIPHER_REGEX.test(rawText)) return;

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

    // Enkripsi file/gambar di browser sebelum diunggah
    document.body.addEventListener(
        'change',
        async (event) => {
            const input = event.target;
            if (!(input instanceof HTMLInputElement) || input.type !== 'file') return;
            const form = input.closest('[data-e2ee-upload-form]');
            if (!(form instanceof HTMLFormElement)) return;
            if (!window.crypto?.subtle) return; // Fallback ke upload biasa di non-HTTPS

            const file = input.files?.[0];
            const roomId = form.dataset.e2eRoom;
            const uploadUrl = form.getAttribute('hx-post');
            if (!file || !roomId || !uploadUrl) return;

            event.preventDefault();
            event.stopImmediatePropagation();

            const normalizedMime = (file.type || '').split(';')[0].trim().toLowerCase();
            if (file.size <= 0 || file.size > MAX_UPLOAD_BYTES) {
                showStatusAlert('upload-alert', 'error', 'Ukuran file maksimal 5 MB');
                input.value = '';
                return;
            }
            if (!ALLOWED_UPLOAD_MIMES.has(normalizedMime)) {
                showStatusAlert(
                    'upload-alert',
                    'error',
                    'Format file tidak didukung (gunakan JPG, PNG, GIF, WEBP, PDF, TXT, atau ZIP)'
                );
                input.value = '';
                return;
            }

            try {
                const [encryptedBytes, encryptedName] = await Promise.all([
                    encryptAttachmentForRoom(roomId, file),
                    encryptForRoom(roomId, file.name || 'lampiran'),
                ]);
                if (!encryptedBytes || !encryptedName) {
                    showStatusAlert(
                        'upload-alert',
                        'error',
                        'Kunci E2EE belum siap. Pulihkan kunci terlebih dahulu sebelum mengirim lampiran.'
                    );
                    input.value = '';
                    return;
                }

                const formData = new FormData();
                formData.set('e2ee', '1');
                formData.set('e2eeType', normalizedMime.startsWith('image/') ? 'image' : 'file');
                formData.set('e2eeName', encryptedName);
                formData.set(
                    'file',
                    new File([encryptedBytes], 'encrypted.enc', {
                        type: 'application/octet-stream',
                    })
                );

                const res = await fetch(uploadUrl, {
                    method: 'POST',
                    credentials: 'same-origin',
                    body: formData,
                });

                const alertContainer = document.getElementById('upload-alert');
                if (res.status === 204 || res.ok) {
                    if (alertContainer) alertContainer.replaceChildren();
                } else {
                    const msg = await res.text();
                    showStatusAlert(
                        'upload-alert',
                        'error',
                        msg && !msg.includes('<') ? msg : 'Gagal mengunggah lampiran terenkripsi'
                    );
                }
            } catch {
                showStatusAlert('upload-alert', 'error', 'Gagal mengenkripsi atau mengunggah file');
            } finally {
                input.value = '';
            }
        },
        true
    );

    // Dekripsi & unduh file lampiran terenkripsi saat diklik
    document.body.addEventListener('click', async (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const btn = target?.closest('[data-e2e-attachment-url][data-e2e-attachment-type="file"]');
        if (!(btn instanceof HTMLElement)) return;

        const url = btn.dataset.e2eAttachmentUrl;
        const roomId = btn.dataset.e2eRoom;
        if (!url || !roomId || btn.dataset.e2eDownloading === 'true') return;

        btn.dataset.e2eDownloading = 'true';
        try {
            const decrypted = await decryptAttachmentBlob(roomId, url);
            if (!decrypted) {
                showStatusAlert(
                    'upload-alert',
                    'error',
                    'Kunci E2EE belum dipulihkan di perangkat ini'
                );
                return;
            }
            const blobUrl = URL.createObjectURL(decrypted.blob);
            const link = document.createElement('a');
            link.href = blobUrl;
            link.download = decrypted.name;
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(blobUrl), 10000);
        } catch {
            showStatusAlert('upload-alert', 'error', 'Gagal mendekripsi file lampiran');
        } finally {
            delete btn.dataset.e2eDownloading;
        }
    });

    // Reset kunci E2EE jika pengguna lupa passphrase pemulihan
    document.body.addEventListener('click', async (event) => {
        const target = event.target instanceof Element ? event.target : null;
        const btn = target?.closest('[data-e2ee-reset-btn]');
        if (!(btn instanceof HTMLButtonElement)) return;

        const confirmed = window.confirm(
            'Buat kunci enkripsi baru? Pesan terenkripsi lama tidak akan bisa dibaca lagi, namun Anda dapat kembali mengirim dan menerima pesan baru yang terenkripsi.'
        );
        if (!confirmed) return;

        const alertId = btn.dataset.alertTarget || 'e2ee-backup-alert';
        btn.disabled = true;
        try {
            await resetIdentityKey();
            showStatusAlert(
                alertId,
                'success',
                'Kunci E2EE baru berhasil dibuat. Buat cadangan passphrase baru di halaman Profil agar tidak hilang lagi.'
            );
        } catch (err) {
            showStatusAlert(
                alertId,
                'error',
                err instanceof Error ? err.message : 'Gagal mereset kunci E2EE'
            );
        } finally {
            btn.disabled = false;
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
