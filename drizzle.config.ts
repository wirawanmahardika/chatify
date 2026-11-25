import { defineConfig } from 'drizzle-kit';

export default defineConfig({
    schema: './src/shared/schema.ts',
    out: './drizzle',
    dialect: 'sqlite',
    dbCredentials: {
        url: process.env.DB_URL || './data/chatify.db',
    },
});
