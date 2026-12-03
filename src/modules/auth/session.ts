import { Elysia } from 'elysia';
import { authService } from './service';

export const sessionPlugin = new Elysia({ name: 'auth-session' }).resolve(
    { as: 'scoped' },
    async ({ cookie: { session } }) => {
        if (!session.value) {
            session.remove();
            return { user: null };
        }
        const user = await authService.validateSession(session.value as string);
        if (!user) {
            session.remove();
            return { user: null };
        }
        return { user };
    }
);
