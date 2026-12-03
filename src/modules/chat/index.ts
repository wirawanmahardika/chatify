import { Elysia } from 'elysia';
import { e2eeRoutes } from './routes/e2ee.routes';
import { groupRoutes } from './routes/group.routes';
import { messageRoutes } from './routes/message.routes';
import { roomRoutes } from './routes/room.routes';
import { uploadRoutes } from './routes/upload.routes';
import { wsRoutes } from './routes/ws.routes';

export const chatModule = new Elysia()
    .use(e2eeRoutes)
    .use(roomRoutes)
    .use(groupRoutes)
    .use(messageRoutes)
    .use(uploadRoutes)
    .use(wsRoutes);

export default chatModule;
