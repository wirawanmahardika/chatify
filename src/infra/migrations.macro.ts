import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { MigrationsJournal } from 'drizzle-orm/migrator';

function parseMigrationTimestamp(folderName: string): number {
    const dateStr = folderName.slice(0, 14);
    const year = Number.parseInt(dateStr.slice(0, 4), 10);
    const month = Number.parseInt(dateStr.slice(4, 6), 10) - 1;
    const day = Number.parseInt(dateStr.slice(6, 8), 10);
    const hour = Number.parseInt(dateStr.slice(8, 10), 10);
    const minute = Number.parseInt(dateStr.slice(10, 12), 10);
    const second = Number.parseInt(dateStr.slice(12, 14), 10);
    return Date.UTC(year, month, day, hour, minute, second);
}

export function loadEmbeddedMigrations(): MigrationsJournal {
    const drizzleDir = join(import.meta.dir, '../../drizzle');
    if (!existsSync(drizzleDir)) {
        return [];
    }

    return readdirSync(drizzleDir)
        .map((name) => ({
            name,
            sqlPath: join(drizzleDir, name, 'migration.sql'),
        }))
        .filter((entry) => existsSync(entry.sqlPath))
        .sort((a, b) => a.name.localeCompare(b.name))
        .map((entry) => ({
            name: entry.name,
            timestamp: parseMigrationTimestamp(entry.name),
            sql: readFileSync(entry.sqlPath, 'utf8'),
        }));
}
