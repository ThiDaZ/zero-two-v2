/**
 * In-memory Postgres (PGlite + pgvector) with the real Drizzle migrations, for tests.
 * No Neon needed.
 */
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { vector } from "@electric-sql/pglite-pgvector";
import { drizzle } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import * as schema from "@zt/db/schema";
import type { Db } from "@zt/db";

export async function createTestDb(): Promise<Db> {
  const pg = drizzle(new PGlite({ extensions: { vector } }), { schema });
  await migrate(pg, { migrationsFolder: fileURLToPath(new URL("../../db/drizzle", import.meta.url)) });
  return pg as unknown as Db; // same query API; only the driver differs
}
