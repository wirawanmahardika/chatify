type DisconnectSessionHandler = (sessionId: string, reason?: string) => void;
type DisconnectUserHandler = (
    userId: string,
    options?: { exceptSessionId?: string | null; reason?: string }
) => void;

let onDisconnectSession: DisconnectSessionHandler | null = null;
let onDisconnectUser: DisconnectUserHandler | null = null;

/**
 * Jembatan ringan di layer infra agar modul `auth` dan `profile` dapat memutus
 * koneksi WebSocket aktif tanpa membuat ketergantungan sirkular dengan modul `chat`.
 */
export const socketBus = {
    registerHandlers(handlers: {
        disconnectSession: DisconnectSessionHandler;
        disconnectUser: DisconnectUserHandler;
    }): void {
        onDisconnectSession = handlers.disconnectSession;
        onDisconnectUser = handlers.disconnectUser;
    },

    disconnectSession(sessionId: string, reason = 'Sesi Anda telah diakhiri'): void {
        onDisconnectSession?.(sessionId, reason);
    },

    disconnectUser(
        userId: string,
        options?: { exceptSessionId?: string | null; reason?: string }
    ): void {
        onDisconnectUser?.(userId, options);
    },
};
