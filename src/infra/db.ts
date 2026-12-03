import { Database } from 'bun:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { migrate } from 'drizzle-orm/bun-sqlite/migrator';
import { config } from '../config';
import { loadEmbeddedMigrations } from './migrations.macro' with { type: 'macro' };

export * from './schema';

const dbPath = config.NODE_ENV === 'test' ? config.TEST_DB_URL : config.DB_URL;

if (dbPath !== ':memory:') {
    mkdirSync(dirname(dbPath), { recursive: true });
}

export const sqlite = new Database(dbPath, { create: true });
sqlite.exec('PRAGMA foreign_keys = ON;');
if (dbPath !== ':memory:') {
    sqlite.exec('PRAGMA journal_mode = WAL;');
    sqlite.exec('PRAGMA busy_timeout = 5000;');
}

export const db = drizzle({ client: sqlite });

const embeddedMigrations = loadEmbeddedMigrations();
migrate(db, embeddedMigrations);
