import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { eq, loreEntries, type Db } from "@zt/db";
import { addByMeaning, hasKeyword, matchLore, normalizeForMatch, searchText, validateLoreInput, LORE_LIMITS, LORE_SEARCH, type Matchable } from "./lore";
import { clearLoreCache, createLore, deleteLore, getLoreForPrompt, indexLore, listLore, seedLore, setLoreEnabled, updateLore, type LoreEmbedder } from "./lore-db";
import { createTestDb } from "./test-db";

const entry = (over: Partial<Matchable> & { title: string }): Matchable => ({
  content: `${over.title} content`,
  keywords: [],
  spoiler: false,
  alwaysOn: false,
  enabled: true,
  priority: 0,
  ...over,
});

describe("hasKeyword", () => {
  const t = (s: string) => normalizeForMatch(s);
  it("matches whole words and phrases, case-insensitive", () => {
    expect(hasKeyword(t("Do you love HIRO?"), "hiro")).toBe(true);
    expect(hasKeyword(t("hiro's book"), "hiro")).toBe(true);
    expect(hasKeyword(t("tell me about squad   13"), "squad 13")).toBe(true);
    expect(hasKeyword(t("who is 016"), "016")).toBe(true);
  });
  it("doesn't match inside other words or numbers", () => {
    expect(hasKeyword(t("hirohito"), "hiro")).toBe(false);
    expect(hasKeyword(t("code 0160"), "016")).toBe(false);
    expect(hasKeyword(t("squad 130"), "squad 13")).toBe(false);
  });
  it("ignores Discord mention ids", () => {
    expect(hasKeyword(t("hey <@016>"), "016")).toBe(false);
  });
  it("treats regex characters literally", () => {
    expect(hasKeyword(t("what is 9'α"), "9'α")).toBe(true);
    expect(hasKeyword(t("a.b"), "a+b")).toBe(false);
  });
});

describe("matchLore", () => {
  const lore = [
    entry({ title: "World", alwaysOn: true, keywords: [] }),
    entry({ title: "Hiro", keywords: ["hiro", "016"] }),
    entry({ title: "Ichigo", keywords: ["ichigo", "015"] }),
    entry({ title: "Strelizia", keywords: ["strelizia"], priority: 5 }),
    entry({ title: "Ending", keywords: ["ending", "hiro"], spoiler: true }),
    entry({ title: "Off", keywords: ["hiro"], enabled: false }),
  ];

  it("always includes core entries, and only enabled matches", () => {
    const r = matchLore(lore, { message: "hello" });
    expect(r.core.map((c) => c.title)).toEqual(["World"]);
    expect(r.matched).toEqual([]);
    expect(matchLore(lore, { message: "hiro" }).matched.map((m) => m.title)).not.toContain("Off");
  });

  it("ranks message hits above history hits, then by priority", () => {
    const r = matchLore(lore, { message: "is ichigo mad?", history: ["we talked about strelizia"] });
    expect(r.matched.map((m) => m.title)).toEqual(["Ichigo", "Strelizia"]);
  });

  it("more keyword hits rank higher, and spoiler flags are kept", () => {
    const r = matchLore(lore, { message: "how does hiro's story ending go?" });
    expect(r.matched[0]).toMatchObject({ title: "Ending", spoiler: true });
    expect(r.matched.map((m) => m.title)).toContain("Hiro");
  });

  it("only scans the last few history turns", () => {
    const old = ["strelizia", ...Array(LORE_LIMITS.historyTurns).fill("hi")];
    expect(matchLore(lore, { message: "ok", history: old }).matched).toEqual([]);
  });

  it("respects the entry and character budgets", () => {
    const many = Array.from({ length: 10 }, (_, i) => entry({ title: `E${i}`, keywords: ["x"], content: "y".repeat(500) }));
    expect(matchLore(many, { message: "x" }).matched).toHaveLength(LORE_LIMITS.maxEntries);
    expect(matchLore(many, { message: "x" }, { maxChars: 1200 }).matched).toHaveLength(2);
  });
});

describe("validateLoreInput", () => {
  const ok = { title: " Hiro ", kind: "character", keywords: [" Hiro ", "hiro", "016"], content: "x", spoiler: false };
  it("trims, lowercases and de-dupes keywords", () => {
    const v = validateLoreInput(ok);
    expect(v).toMatchObject({ ok: true, value: { title: "Hiro", keywords: ["hiro", "016"], enabled: true, alwaysOn: false } });
  });
  it("rejects bad input with a clear message", () => {
    expect(validateLoreInput({ ...ok, title: "" })).toEqual({ ok: false, error: "Title is required." });
    expect(validateLoreInput({ ...ok, kind: "planet" })).toEqual({ ok: false, error: "Pick a kind." });
    expect(validateLoreInput({ ...ok, keywords: [] })).toMatchObject({ ok: false });
    expect(validateLoreInput({ ...ok, keywords: [], alwaysOn: true })).toMatchObject({ ok: true });
    expect(validateLoreInput({ ...ok, content: "y".repeat(LORE_LIMITS.content + 1) })).toMatchObject({ ok: false });
    expect(validateLoreInput({ ...ok, priority: 500 })).toMatchObject({ ok: false });
  });
});

describe("lore DB", () => {
  let db: Db;
  beforeAll(async () => {
    db = await createTestDb();
  });

  it("seeds once and never overwrites admin edits", async () => {
    const seed = [
      { title: "Hiro", kind: "character" as const, keywords: ["hiro"], content: "Your Darling." },
      { title: "World", kind: "term" as const, keywords: [], content: "Plantations.", alwaysOn: true },
    ];
    expect(await seedLore(db, seed)).toEqual({ inserted: 2, skipped: 0 });
    const [hiro] = await db.select().from(loreEntries).where(eq(loreEntries.title, "Hiro"));
    await updateLore(db, hiro!.id, { ...validateOk({ ...seed[0], content: "Edited in admin." }) });
    expect(await seedLore(db, seed)).toEqual({ inserted: 0, skipped: 2 });
    expect((await listLore(db)).find((e) => e.title === "Hiro")?.content).toBe("Edited in admin.");
  });

  it("rejects duplicate titles case-insensitively", async () => {
    const r = await createLore(db, validateOk({ title: "HIRO", kind: "character", keywords: ["h"], content: "dup" }));
    expect(r).toEqual({ ok: false, error: "An entry with that title already exists." });
  });

  it("serves the bot from a cache that admin writes invalidate", async () => {
    clearLoreCache();
    const t0 = 1_000_000;
    expect((await getLoreForPrompt(db, { message: "hiro?" }, { now: t0 })).matched.map((m) => m.title)).toEqual(["Hiro"]);
    const [hiro] = await db.select().from(loreEntries).where(eq(loreEntries.title, "Hiro"));
    await setLoreEnabled(db, hiro!.id, false); // clears the cache
    expect((await getLoreForPrompt(db, { message: "hiro?" }, { now: t0 + 1 })).matched).toEqual([]);
    expect((await getLoreForPrompt(db, { message: "hi" }, { now: t0 + 1 })).core.map((c) => c.title)).toEqual(["World"]);
  });

  it("clears a stale embedding when content is edited, and deletes", async () => {
    const created = await createLore(db, validateOk({ title: "Klaxosaurs", kind: "term", keywords: ["klaxosaur"], content: "Giant." }));
    if (!created.ok) throw new Error(created.error);
    await db.update(loreEntries).set({ embedding: Array(768).fill(0.1) }).where(eq(loreEntries.id, created.id));
    await updateLore(db, created.id, validateOk({ title: "Klaxosaurs", kind: "term", keywords: ["klaxosaur"], content: "Giant, blue blood." }));
    const [row] = await db.select().from(loreEntries).where(eq(loreEntries.id, created.id));
    expect(row?.embedding).toBeNull();
    await deleteLore(db, created.id);
    expect((await listLore(db)).some((e) => e.title === "Klaxosaurs")).toBe(false);
  });
});

describe("addByMeaning", () => {
  const hit = (title: string, score: number, over = {}) => ({ title, content: title, spoiler: false, score, ...over });
  const kw = (title: string, content = title) => ({ title, content, spoiler: false, via: "keyword" as const });
  const titles = (matched: ReturnType<typeof kw>[], hits: ReturnType<typeof hit>[]) => addByMeaning({ core: [], matched }, hits).matched.map((m) => m.title);

  it("adds the best hits after keyword matches, without repeats, up to its own limit", () => {
    expect(titles([kw("Hiro")], [hit("C", 0.7), hit("Hiro", 0.9), hit("B", 0.8), hit("D", 0.69)])).toEqual(["Hiro", "B", "C"]);
  });
  it("drops weak hits and never brings in a spoiler", () => {
    expect(titles([], [hit("Weak", LORE_SEARCH.minScore - 0.001), hit("Ending", 0.99, { spoiler: true })])).toEqual([]);
  });
  it("stays inside the per-reply limits", () => {
    expect(titles(["a", "b", "c"].map((t) => kw(t)), [hit("d", 0.9), hit("e", 0.8)])).toEqual(["a", "b", "c", "d"]);
    expect(titles([kw("a", "y".repeat(LORE_LIMITS.maxChars - 3))], [hit("too long", 0.9), hit("ok", 0.8)])).toEqual(["a", "ok"]);
  });
});

describe("searchText", () => {
  it("skips messages that can't use a search", () => {
    expect(searchText("lol", [])).toBeNull();
    expect(searchText("<@123456789> <:happy:123456789> hi https://example.com/some/page", [])).toBeNull();
    expect(searchText("what do you like to eat?", Array(LORE_LIMITS.maxEntries).fill({ title: "x", content: "x", spoiler: false }))).toBeNull();
  });
  it("strips Discord syntax and caps the length", () => {
    expect(searchText("<@123456789> who runs  your world?", [])).toBe("who runs your world?");
    expect(searchText("a".repeat(2000), [])).toHaveLength(LORE_SEARCH.maxChars);
  });
});

describe("lore meaning search (fixed vectors)", () => {
  let db: Db;
  /** Unit vector with weight on a few axes. */
  const vec = (...w: number[]) => {
    const n = Math.hypot(...w);
    return Array.from({ length: 768 }, (_, i) => (w[i] ?? 0) / n);
  };
  const DOCS: Record<string, number[]> = { Honey: vec(1), Klaxosaurs: vec(0, 1), Ending: vec(0, 0, 1), World: vec(0, 0, 0, 1), Off: vec(1) };
  const embedder = { query: vi.fn(), document: vi.fn(async (e: { title: string }) => DOCS[e.title]!) } satisfies LoreEmbedder;
  const ask = async (message: string, v: number[] | null) => {
    embedder.query.mockResolvedValueOnce(v);
    return (await getLoreForPrompt(db, { message }, { embedder })).matched.map((m) => `${m.title}:${m.via}`);
  };
  const id = async (title: string) => (await listLore(db)).find((e) => e.title === title)!.id;

  beforeAll(async () => {
    db = await createTestDb();
    clearLoreCache();
    const e = (title: string, over = {}) => ({ title, kind: "term" as const, keywords: [title.toLowerCase()], content: `${title} text`, ...over });
    await seedLore(db, [e("Honey"), e("Klaxosaurs"), e("Ending", { spoiler: true }), e("World", { alwaysOn: true }), e("Off", { enabled: false })]);
  });
  beforeEach(() => {
    embedder.query.mockReset();
    embedder.document.mockClear();
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  it("indexes only what can be searched, once, without touching the edit date", async () => {
    const before = await listLore(db);
    expect(await indexLore(db, embedder)).toEqual({ indexed: 2, left: 0 });
    expect(await indexLore(db, embedder)).toEqual({ indexed: 0, left: 0 });
    const after = await listLore(db);
    expect(after.filter((e) => e.embedded).map((e) => e.title)).toEqual(["Honey", "Klaxosaurs"]);
    expect(after.map((e) => e.updatedAt)).toEqual(before.map((e) => e.updatedAt));
    expect(await indexLore(db, embedder, { all: true })).toEqual({ indexed: 2, left: 0 });
  });

  it("finds a paraphrase, after any keyword match", async () => {
    expect(await ask("what do you like to eat?", vec(1, 0.1))).toEqual(["Honey:meaning"]);
    expect(await ask("do klaxosaurs eat?", vec(1, 0.1))).toEqual(["Klaxosaurs:keyword", "Honey:meaning"]);
  });

  it("finds nothing for unrelated chat, spoilers or always-on entries", async () => {
    expect(await ask("i'm so tired today", vec(1, 1, 1, 1))).toEqual([]);
    expect(await ask("does it all work out?", vec(0, 0, 1))).toEqual([]);
    expect(await ask("what is it like there?", vec(0, 0, 0, 1))).toEqual([]);
  });

  it("falls back to keywords when the search has no answer or breaks", async () => {
    expect(await ask("is honey good?", null)).toEqual(["Honey:keyword"]);
    embedder.query.mockRejectedValueOnce(new Error("boom"));
    expect((await getLoreForPrompt(db, { message: "klaxosaurs?" }, { embedder })).matched).toHaveLength(1);
    expect((await getLoreForPrompt(db, { message: "what do you like to eat?" })).matched).toEqual([]);
  });

  it("an entry switched off is gone at once; an edited one waits to be indexed again", async () => {
    await setLoreEnabled(db, await id("Honey"), false);
    expect(await ask("what do you like to eat?", vec(1))).toEqual([]);
    await setLoreEnabled(db, await id("Honey"), true);
    await updateLore(db, await id("Honey"), validateOk({ title: "Honey", kind: "term", keywords: ["honey"], content: "New text" }));
    expect(await ask("what do you like to eat?", vec(1))).toEqual([]);
    expect(await indexLore(db, embedder)).toEqual({ indexed: 1, left: 0 });
    expect(await ask("what do you like to eat?", vec(1))).toEqual(["Honey:meaning"]);
  });

  it("an edit made while indexing isn't given the old text's vector, and a failure stops the run", async () => {
    const honey = await id("Honey");
    const edit = (content: string) => updateLore(db, honey, validateOk({ title: "Honey", kind: "term", keywords: ["honey"], content }));
    await edit("Second text");
    embedder.document.mockImplementationOnce(async () => (await edit("Third text"), vec(1)));
    await indexLore(db, embedder);
    expect((await listLore(db)).find((e) => e.id === honey)?.embedded).toBe(false);
    embedder.document.mockRejectedValueOnce(new Error("429"));
    expect(await indexLore(db, embedder)).toEqual({ indexed: 0, left: 1 });
  });
});

function validateOk(raw: unknown) {
  const v = validateLoreInput(raw);
  if (!v.ok) throw new Error(v.error);
  return v.value;
}
