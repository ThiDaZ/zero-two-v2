import { beforeAll, describe, expect, it } from "vitest";
import { eq, loreEntries, type Db } from "@zt/db";
import { hasKeyword, matchLore, normalizeForMatch, validateLoreInput, LORE_LIMITS, type Matchable } from "./lore";
import { clearLoreCache, createLore, deleteLore, getLoreForPrompt, listLore, seedLore, setLoreEnabled, updateLore } from "./lore-db";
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

function validateOk(raw: unknown) {
  const v = validateLoreInput(raw);
  if (!v.ok) throw new Error(v.error);
  return v.value;
}
