import { Elysia } from 'elysia';
import { authService } from './service';

export const sessionPlugin = new Elysia({ name: 'auth-session' }).resolve(
    { as: 'scoped' },
    async ({ cookie: { session } }) => {
        if (!session.value) {
            session.remove();
            return { user: null, sessionId: null };
        }
        const sessionId = session.value as string;
        const user = await authService.validateSession(sessionId);
        if (!user) {
            session.remove();
            return { user: null, sessionId: null };
        }
        return { user, sessionId };
    }
);
