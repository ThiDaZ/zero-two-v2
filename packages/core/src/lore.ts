/**
 * Lore matching + validation. Pure (no DB/driver imports), so the admin's client
 * components can import it as `@zt/core/lore`. DB access lives in lore-db.ts.
 */

/** What goes into the prompt for one entry. */
export interface LoreItem {
  title: string;
  content: string;
  spoiler: boolean;
  /** How a matched entry was found (for the admin's test box). */
  via?: "keyword" | "meaning";
}

export interface LoreContext {
  /** Always-on world summary. */
  core: LoreItem[];
  /** Entries triggered by this message / recent chat, best first. */
  matched: LoreItem[];
}

export const LORE_KINDS = ["character", "place", "term", "event", "self"] as const;
export type LoreKind = (typeof LORE_KINDS)[number];

export const LORE_LIMITS = {
  title: 80,
  content: 1200,
  keyword: 40,
  keywords: 20,
  /** Per reply: at most this many matched entries and this many characters of them. */
  maxEntries: 4,
  maxChars: 2400,
  /** Recent turns scanned for triggers (with lower weight than the new message). */
  historyTurns: 4,
} as const;

/**
 * Meaning search (embeddings) for questions that name no trigger word. `minScore` belongs to
 * the embedding model in @zt/ai: after changing that model, its text format or a lot of lore,
 * run `pnpm lore:eval` and set it again.
 */
export const LORE_SEARCH = {
  /** Cosine similarity. Everyday chat scores below this, real questions above it. */
  minScore: 0.635,
  /** At most this many entries per reply come from meaning search. */
  maxEntries: 2,
  /** Shorter messages ("lol", "hi there") aren't worth a search. */
  minChars: 8,
  maxChars: 500,
} as const;

const MESSAGE_WEIGHT = 3;
const HISTORY_WEIGHT = 1;

export interface Matchable {
  title: string;
  content: string;
  keywords: string[];
  spoiler: boolean;
  alwaysOn: boolean;
  enabled: boolean;
  priority: number;
}

/** Lowercase, collapse spaces, and strip Discord mention syntax so `<@123>` can't match "123". */
export function normalizeForMatch(text: string): string {
  return text
    .toLowerCase()
    .replace(/<a?:\w+:\d+>|<[@#][!&]?\d+>/g, " ")
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const regexCache = new Map<string, RegExp>();

/** Whole-word / whole-phrase match: "hiro" matches "Hiro's" but not "hirohito"; "016" not "0160". */
export function hasKeyword(normalizedText: string, keyword: string): boolean {
  const kw = normalizeForMatch(keyword);
  if (!kw) return false;
  let re = regexCache.get(kw);
  if (!re) {
    re = new RegExp(`(?<![\\p{L}\\p{N}])${escapeRegex(kw).replace(/ /g, "\\s+")}(?![\\p{L}\\p{N}])`, "u");
    if (regexCache.size > 2000) regexCache.clear();
    regexCache.set(kw, re);
  }
  return re.test(normalizedText);
}

const toItem = (e: Matchable): LoreItem => ({ title: e.title, content: e.content, spoiler: e.spoiler });

/**
 * Pick lore for a reply. Pure: no DB, so it's easy to test and to reuse for the
 * admin "test a message" box. `addByMeaning` then fills the slots left over.
 */
export function matchLore(
  entries: Matchable[],
  input: { message: string; history?: string[] },
  limits: { maxEntries?: number; maxChars?: number } = {},
): LoreContext {
  const maxEntries = limits.maxEntries ?? LORE_LIMITS.maxEntries;
  const maxChars = limits.maxChars ?? LORE_LIMITS.maxChars;
  const message = normalizeForMatch(input.message);
  const history = normalizeForMatch((input.history ?? []).slice(-LORE_LIMITS.historyTurns).join(" \n "));

  const enabled = entries.filter((e) => e.enabled);
  const core = enabled.filter((e) => e.alwaysOn).map(toItem);

  const scored = enabled
    .filter((e) => !e.alwaysOn)
    .map((e) => {
      let score = 0;
      for (const kw of e.keywords) {
        if (hasKeyword(message, kw)) score += MESSAGE_WEIGHT;
        else if (history && hasKeyword(history, kw)) score += HISTORY_WEIGHT;
      }
      return { e, score };
    })
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score || b.e.priority - a.e.priority || a.e.title.localeCompare(b.e.title));

  const matched: LoreItem[] = [];
  let used = 0;
  for (const { e } of scored) {
    if (matched.length >= maxEntries) break;
    if (used + e.content.length > maxChars) continue; // try a shorter one
    matched.push({ ...toItem(e), via: "keyword" });
    used += e.content.length;
  }
  return { core, matched };
}

/** The text to search with, or null when a search can't help (too short, or keywords already filled every slot). */
export function searchText(message: string, matched: LoreItem[]): string | null {
  if (matched.length >= LORE_LIMITS.maxEntries) return null;
  const text = message
    .replace(/<a?:\w+:\d+>|<[@#][!&]?\d+>|https?:\/\/\S+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, LORE_SEARCH.maxChars);
  return text.length >= LORE_SEARCH.minChars ? text : null;
}

/** Add the nearest entries after the keyword matches. Spoilers never come in this way: she needs a clear ask. */
export function addByMeaning(lore: LoreContext, hits: (LoreItem & { score: number })[]): LoreContext {
  const matched = [...lore.matched];
  let used = matched.reduce((n, m) => n + m.content.length, 0);
  let added = 0;
  for (const { score, ...item } of [...hits].sort((a, b) => b.score - a.score)) {
    if (added >= LORE_SEARCH.maxEntries || matched.length >= LORE_LIMITS.maxEntries) break;
    if (score < LORE_SEARCH.minScore || item.spoiler || matched.some((m) => m.title === item.title)) continue;
    if (used + item.content.length > LORE_LIMITS.maxChars) continue;
    matched.push({ ...item, via: "meaning" });
    used += item.content.length;
    added++;
  }
  return { core: lore.core, matched };
}

// ── Validation (shared by the admin form and its server actions) ─────────────

export interface LoreInput {
  title: string;
  kind: LoreKind;
  keywords: string[];
  content: string;
  spoiler: boolean;
  alwaysOn: boolean;
  enabled: boolean;
  priority: number;
}

export type LoreValidation = { ok: true; value: LoreInput } | { ok: false; error: string };

export function normalizeKeywords(keywords: unknown): string[] {
  if (!Array.isArray(keywords)) return [];
  const out: string[] = [];
  for (const k of keywords) {
    if (typeof k !== "string") continue;
    const n = normalizeForMatch(k).slice(0, LORE_LIMITS.keyword);
    if (n && !out.includes(n)) out.push(n);
  }
  return out;
}

export function validateLoreInput(raw: unknown): LoreValidation {
  const r = (raw ?? {}) as Record<string, unknown>;
  const title = typeof r.title === "string" ? r.title.replace(/\s+/g, " ").trim() : "";
  const content = typeof r.content === "string" ? r.content.trim() : "";
  const keywords = normalizeKeywords(r.keywords);
  const kind = LORE_KINDS.includes(r.kind as LoreKind) ? (r.kind as LoreKind) : null;
  const alwaysOn = r.alwaysOn === true;
  const priority = Number.isInteger(r.priority) ? (r.priority as number) : 0;

  if (!title) return { ok: false, error: "Title is required." };
  if (title.length > LORE_LIMITS.title) return { ok: false, error: `Title is at most ${LORE_LIMITS.title} characters.` };
  if (!kind) return { ok: false, error: "Pick a kind." };
  if (!content) return { ok: false, error: "Content is required." };
  if (content.length > LORE_LIMITS.content) return { ok: false, error: `Content is at most ${LORE_LIMITS.content} characters.` };
  if (keywords.length > LORE_LIMITS.keywords) return { ok: false, error: `At most ${LORE_LIMITS.keywords} trigger words.` };
  if (!alwaysOn && keywords.length === 0) return { ok: false, error: "Add at least one trigger word, or make it always on." };
  if (priority < -100 || priority > 100) return { ok: false, error: "Priority must be between -100 and 100." };

  return {
    ok: true,
    value: { title, kind, keywords, content, spoiler: r.spoiler === true, alwaysOn, enabled: r.enabled !== false, priority },
  };
}
