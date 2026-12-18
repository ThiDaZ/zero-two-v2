import { asc, eq, loreEntries, sql, type Db, type LoreEntry, type NewLoreEntry } from "@zt/db";
import { matchLore, validateLoreInput, type LoreContext, type LoreInput, type Matchable } from "./lore";

// ── DB access ────────────────────────────────────────────────────────────────

const CACHE_MS = 60_000;
let cache: { at: number; rows: Matchable[] } | null = null;

/** Enabled lore for the bot, cached for a minute (admin edits show up within ~60s). */
export async function getLoreForPrompt(
  db: Db,
  input: { message: string; history?: string[] },
  opts: { now?: number; fresh?: boolean } = {},
): Promise<LoreContext> {
  const now = opts.now ?? Date.now();
  if (opts.fresh || !cache || now - cache.at > CACHE_MS) {
    const rows = await db
      .select({
        title: loreEntries.title,
        content: loreEntries.content,
        keywords: loreEntries.keywords,
        spoiler: loreEntries.spoiler,
        alwaysOn: loreEntries.alwaysOn,
        enabled: loreEntries.enabled,
        priority: loreEntries.priority,
      })
      .from(loreEntries)
      .where(eq(loreEntries.enabled, true));
    cache = { at: now, rows };
  }
  return matchLore(cache.rows, input);
}

export function clearLoreCache(): void {
  cache = null;
}

/** Admin list row: everything except the (large) embedding, plus whether one exists. */
export type LoreRow = Omit<LoreEntry, "embedding"> & { embedded: boolean };

export async function listLore(db: Db): Promise<LoreRow[]> {
  return db
    .select({
      id: loreEntries.id,
      title: loreEntries.title,
      kind: loreEntries.kind,
      keywords: loreEntries.keywords,
      content: loreEntries.content,
      spoiler: loreEntries.spoiler,
      alwaysOn: loreEntries.alwaysOn,
      enabled: loreEntries.enabled,
      priority: loreEntries.priority,
      createdAt: loreEntries.createdAt,
      updatedAt: loreEntries.updatedAt,
      embedded: sql<boolean>`${loreEntries.embedding} is not null`,
    })
    .from(loreEntries)
    .orderBy(asc(loreEntries.kind), asc(loreEntries.title));
}

/** Postgres unique-violation on the title index → friendly message. */
function isDuplicateTitle(err: unknown): boolean {
  const e = err as { code?: string; cause?: { code?: string } };
  return e?.code === "23505" || e?.cause?.code === "23505";
}

export type LoreWriteResult = { ok: true; id: number } | { ok: false; error: string };

export async function createLore(db: Db, input: LoreInput): Promise<LoreWriteResult> {
  try {
    const [row] = await db.insert(loreEntries).values(input).returning({ id: loreEntries.id });
    clearLoreCache();
    return { ok: true, id: row!.id };
  } catch (err) {
    if (isDuplicateTitle(err)) return { ok: false, error: "An entry with that title already exists." };
    throw err;
  }
}

export async function updateLore(db: Db, id: number, input: LoreInput): Promise<LoreWriteResult> {
  try {
    // Content changed → any stored embedding is stale (Step 2 will re-embed).
    const rows = await db
      .update(loreEntries)
      .set({ ...input, embedding: null })
      .where(eq(loreEntries.id, id))
      .returning({ id: loreEntries.id });
    clearLoreCache();
    return rows.length ? { ok: true, id } : { ok: false, error: "That entry no longer exists." };
  } catch (err) {
    if (isDuplicateTitle(err)) return { ok: false, error: "An entry with that title already exists." };
    throw err;
  }
}

export async function setLoreEnabled(db: Db, id: number, enabled: boolean): Promise<void> {
  await db.update(loreEntries).set({ enabled }).where(eq(loreEntries.id, id));
  clearLoreCache();
}

export async function deleteLore(db: Db, id: number): Promise<void> {
  await db.delete(loreEntries).where(eq(loreEntries.id, id));
  clearLoreCache();
}

/**
 * Insert seed entries that don't exist yet (matched by title, case-insensitive).
 * Never overwrites entries edited in the admin.
 */
export async function seedLore(db: Db, entries: NewLoreEntry[]): Promise<{ inserted: number; skipped: number }> {
  let inserted = 0;
  for (const e of entries) {
    const v = validateLoreInput(e);
    if (!v.ok) throw new Error(`Seed entry "${e.title}": ${v.error}`);
    // The only unique constraint (besides the serial id) is lower(title).
    const rows = await db.insert(loreEntries).values(v.value).onConflictDoNothing().returning({ id: loreEntries.id });
    inserted += rows.length;
  }
  clearLoreCache();
  return { inserted, skipped: entries.length - inserted };
}

