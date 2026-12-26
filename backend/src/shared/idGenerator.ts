import { randomInt } from 'node:crypto';

/**
 * Alfabet Crockford-style (31 karakter) tanpa karakter ambigu (0, O, 1, I, L)
 * sehingga mudah dibaca dan diketik ulang oleh pengguna.
 * 31^8 ≈ 852 miliar kombinasi.
 */
const FRIEND_CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const FRIEND_CODE_LENGTH = 8;
const FRIEND_CODE_REGEX = /^[A-HJ-NP-Z2-9]{8}$/;

/**
 * Menghasilkan primary key internal berupa UUIDv7 (time-ordered, 128-bit)
 * yang optimal untuk indeks B-tree SQLite dan bebas risiko tabrakan.
 */
export function generateUserId(): string {
    return Bun.randomUUIDv7();
}

/**
 * Menghasilkan kode pertemanan publik acak yang aman secara kriptografis (CSPRNG)
 * dengan format XXXX-XXXX (contoh: K7M9-P4X2).
 */
export function generateFriendCode(): string {
    let raw = '';
    for (let i = 0; i < FRIEND_CODE_LENGTH; i++) {
        raw += FRIEND_CODE_ALPHABET[randomInt(0, FRIEND_CODE_ALPHABET.length)];
    }
    return `${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/**
 * Menormalisasi input kode pertemanan pengguna (case-insensitive, strip/spasi opsional)
 * menjadi format kanonis XXXX-XXXX, atau null jika tidak valid.
 */
export function normalizeFriendCode(input: string): string | null {
    const cleaned = input
        .trim()
        .toUpperCase()
        .replace(/[\s-]+/g, '');
    if (!FRIEND_CODE_REGEX.test(cleaned)) {
        return null;
    }
    return `${cleaned.slice(0, 4)}-${cleaned.slice(4)}`;
}
