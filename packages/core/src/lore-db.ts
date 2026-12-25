import { and, asc, cosineDistance, eq, isNull, loreEntries, sql, type Db, type LoreEntry, type NewLoreEntry } from "@zt/db";
import { LORE_SEARCH, addByMeaning, matchLore, searchText, validateLoreInput, type LoreContext, type LoreInput, type Matchable } from "./lore";

export { LORE_EMBEDDING_DIMENSIONS } from "@zt/db";

// ── DB access ────────────────────────────────────────────────────────────────

const CACHE_MS = 60_000;
let cache: { at: number; rows: Matchable[] } | null = null;

/** Turns text into vectors. Implemented in @zt/ai, faked in tests. */
export interface LoreEmbedder {
  /** Null when it's slow, rate-limited or down: keywords still work. */
  query(text: string): Promise<number[] | null>;
  /** Throws on failure. */
  document(entry: { title: string; content: string }): Promise<number[]>;
}

/**
 * Lore for a reply: keywords first (enabled entries, cached for a minute, so admin edits show
 * up within ~60s), then meaning search for the free slots when an embedder is given.
 */
export async function getLoreForPrompt(
  db: Db,
  input: { message: string; history?: string[] },
  opts: { now?: number; fresh?: boolean; embedder?: LoreEmbedder | null } = {},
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
  const lore = matchLore(cache.rows, input);
  const text = opts.embedder ? searchText(input.message, lore.matched) : null;
  if (!text) return lore;
  try {
    const vector = await opts.embedder!.query(text);
    return vector ? addByMeaning(lore, await nearestLore(db, vector)) : lore;
  } catch (err) {
    console.warn("[lore] meaning search skipped:", err instanceof Error ? err.message : err);
    return lore;
  }
}

/** Entries meaning search may return: always-on ones are in every prompt, spoilers need a clear ask. */
const searchable = and(eq(loreEntries.enabled, true), eq(loreEntries.alwaysOn, false), eq(loreEntries.spoiler, false));

async function nearestLore(db: Db, vector: number[]) {
  const distance = cosineDistance(loreEntries.embedding, vector);
  return db
    .select({
      title: loreEntries.title,
      content: loreEntries.content,
      spoiler: loreEntries.spoiler,
      score: sql<number>`1 - (${distance})`.mapWith(Number),
    })
    .from(loreEntries)
    .where(and(searchable, sql`${loreEntries.embedding} is not null`))
    .orderBy(distance)
    .limit(LORE_SEARCH.maxEntries + 4); // some may already be matched by keyword
}

/**
 * Index new and edited entries (edits clear the old vector). Safe to run again, and from two
 * places at once. Stops at the first failure; the next run picks up the rest.
 */
export async function indexLore(db: Db, embedder: LoreEmbedder, opts: { all?: boolean } = {}): Promise<{ indexed: number; left: number }> {
  const rows = await db
    .select({ id: loreEntries.id, title: loreEntries.title, content: loreEntries.content })
    .from(loreEntries)
    .where(opts.all ? searchable : and(searchable, isNull(loreEntries.embedding)))
    .orderBy(asc(loreEntries.id));
  let indexed = 0;
  for (const row of rows) {
    let embedding: number[];
    try {
      embedding = await embedder.document(row);
    } catch (err) {
      console.warn("[lore] indexing paused:", err instanceof Error ? err.message : err);
      break;
    }
    // Only if the text is still what was embedded. updatedAt stays: nobody edited the entry.
    await db
      .update(loreEntries)
      .set({ embedding, updatedAt: sql`${loreEntries.updatedAt}` })
      .where(and(eq(loreEntries.id, row.id), eq(loreEntries.title, row.title), eq(loreEntries.content, row.content)));
    indexed++;
  }
  return { indexed, left: rows.length - indexed };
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
    // Content changed → any stored embedding is stale. The bot indexes it again (indexLore).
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

