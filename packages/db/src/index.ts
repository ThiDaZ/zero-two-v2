import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import { optionalEnv, requireEnv } from "@zt/config";
import * as schema from "./schema";

export type Db = PostgresJsDatabase<typeof schema>;

// Reuse one client per process (also survives Next.js dev hot reloads).
const globalForDb = globalThis as unknown as { __ztDb?: Db };

/** Lazily create the Drizzle client so importing this package never needs DATABASE_URL. */
export function getDb(): Db {
  if (!globalForDb.__ztDb) {
    const client = postgres(requireEnv("DATABASE_URL"), {
      max: Number(optionalEnv("DATABASE_POOL_MAX", "5")) || 5,
      // Neon drops idle connections when it goes to sleep; close them ourselves first.
      idle_timeout: 60,
      prepare: false, // safe with Neon's pooled (PgBouncer) connection string
    });
    globalForDb.__ztDb = drizzle(client, { schema });
  }
  return globalForDb.__ztDb;
}

export * from "./schema";
export { and, asc, cosineDistance, count, desc, eq, gt, ilike, inArray, isNotNull, isNull, lt, lte, ne, notInArray, or, sql } from "drizzle-orm";
