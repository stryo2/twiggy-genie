import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import type { PgDatabase, PgQueryResultHKT } from "drizzle-orm/pg-core";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate as migratePglite } from "drizzle-orm/pglite/migrator";
import { drizzle as drizzlePostgres } from "drizzle-orm/postgres-js";
import { migrate as migratePostgres } from "drizzle-orm/postgres-js/migrator";
import postgres from "postgres";
import * as schema from "./schema.ts";

export type Db = PgDatabase<PgQueryResultHKT, typeof schema>;
export interface Connection {
  db: Db;
  close: () => Promise<void>;
}

const migrationsFolder = fileURLToPath(new URL("../migrations", import.meta.url));
const localDataDir = fileURLToPath(new URL("../../../.data/pg", import.meta.url));

/** Neon's direct host is its pooled host without "-pooler". Migrations need it; other URLs come back unchanged. */
export function directUrl(url: string) {
  const direct = new URL(url);
  direct.hostname = direct.hostname.replace(/-pooler(?=\.)/, "");
  return direct.toString();
}

/**
 * Opens the database and applies pending migrations.
 * With a URL: Postgres. Without: embedded PGlite in .data/, which only one process can open at a time.
 * "memory": a throwaway PGlite for tests.
 */
export async function connect(target: string | undefined): Promise<Connection> {
  if (target && target !== "memory") {
    const migrator = postgres(directUrl(target), { max: 1, onnotice: () => {} });
    try {
      await migratePostgres(drizzlePostgres(migrator), { migrationsFolder });
    } finally {
      await migrator.end();
    }
    const client = postgres(target, { idle_timeout: 60 });
    const db = drizzlePostgres(client, { schema });
    return { db, close: () => client.end() };
  }
  if (!target) mkdirSync(localDataDir, { recursive: true });
  const client = new PGlite(target ? undefined : localDataDir);
  const db = drizzlePglite(client, { schema });
  await migratePglite(db, { migrationsFolder });
  return { db, close: () => client.close() };
}
