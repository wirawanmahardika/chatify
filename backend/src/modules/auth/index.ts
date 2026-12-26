import { Elysia } from 'elysia';
import { authRoutes } from './routes/auth.routes';

export const authModule = new Elysia().use(authRoutes);

export default authModule;
