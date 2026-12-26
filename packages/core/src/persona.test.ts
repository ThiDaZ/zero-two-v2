import { beforeEach, describe, expect, it, vi } from "vitest";
import { botSettings, eq, personaDraft, personaJobs, personaVersions, sql, type Db } from "@zt/db";
import { PERSONA_LIMITS, checkPassed, samePersona, validateChatInput, validatePersona, type PersonaCheckResult, type PersonaContent } from "./persona";
import {
  BOT_STOPPED,
  cancelPersonaJob,
  claimPersonaJob,
  finishPersonaJob,
  getLivePersona,
  getPersonaJob,
  getPersonaOverview,
  publishPersonaDraft,
  queuePersonaChat,
  queuePersonaCheck,
  restorePersona,
  savePersonaDraft,
  touchPersonaJob,
} from "./persona-db";
import { createTestDb } from "./test-db";

const example = { stage: "stranger", user: "hi", reply: "Hmm? A new face." };
const persona = (over: Partial<PersonaContent> = {}): PersonaContent => ({
  identity: "- A pilot with two red horns who loves honey more than people.",
  voice: "- Playful, bold and teasing. Short lines, never essays, always a smirk.",
  examples: [example, example, example],
  ...over,
});
const result = (passes: (boolean | null)[], total = passes.length): PersonaCheckResult => ({
  total,
  runs: passes.map((pass, i) => ({ id: `c${i}`, label: "x", pass, message: "m", reply: "r", reason: "" })),
});

describe("validatePersona", () => {
  it("accepts a normal persona, trimmed, with one-line examples and nothing extra", () => {
    const v = validatePersona({ ...persona({ identity: `  ${persona().identity}\r\n- Second line  ` }), rules: "none", examples: [example, example, { ...example, reply: "a\nb", extra: 1 }] });
    expect(v).toMatchObject({ ok: true, value: { identity: `${persona().identity}\n- Second line` } });
    expect(v.ok && v.value.examples[2]).toEqual({ ...example, reply: "a b" });
    expect(v.ok && "rules" in v.value).toBe(false);
  });
  it.each([
    ["nothing", null],
    ["too short", persona({ voice: "short" })],
    ["too long", persona({ identity: "x".repeat(PERSONA_LIMITS.identity + 1) })],
    ["fake section", persona({ voice: `${persona().voice}\n=== RULES ===` })],
    ["mass ping", persona({ examples: [example, example, { ...example, reply: "hey @everyone" }] })],
    ["too few examples", persona({ examples: [example] })],
    ["too many examples", persona({ examples: Array(PERSONA_LIMITS.examples + 1).fill(example) })],
    ["unknown stage", persona({ examples: [example, example, { ...example, stage: "boss" }] })],
    ["empty line", persona({ examples: [example, example, { ...example, user: " " }] })],
  ])("rejects: %s", (_n, raw) => expect(validatePersona(raw).ok).toBe(false));
});

describe("checkPassed", () => {
  it("needs every planned run to pass", () => {
    expect(checkPassed(result([true, true]))).toBe(true);
    expect(checkPassed(result([true, false]))).toBe(false);
    expect(checkPassed(result([true, null]))).toBe(false); // skipped
    expect(checkPassed(result([true], 2))).toBe(false); // unfinished
    expect(checkPassed(result([]))).toBe(false);
    expect(checkPassed(null)).toBe(false);
  });
});

it("validateChatInput keeps only recent, well-formed history", () => {
  const history = [...Array(20).fill({ role: "user", content: "a" }), { role: "system", content: "x" }, { role: "assistant", content: "last" }];
  const v = validateChatInput({ stage: "close", message: " hi ", history });
  expect(v.ok && v.value.history).toHaveLength(PERSONA_LIMITS.chatHistory);
  expect(v.ok && v.value.history.at(-1)).toEqual({ role: "assistant", content: "last" });
  expect(validateChatInput({ stage: "boss", message: "hi" }).ok).toBe(false);
  expect(validateChatInput({ stage: "close", message: " " }).ok).toBe(false);
});

describe("persona DB", () => {
  let db: Db;
  beforeEach(async () => {
    db = await createTestDb();
  }, 30_000);

  const check = async (r: PersonaCheckResult) => {
    const q = await queuePersonaCheck(db);
    if (!q.ok) throw new Error(q.error);
    await claimPersonaJob(db, "check");
    await finishPersonaJob(db, q.id, { result: r });
  };

  it("publishes only a draft whose exact text passed, then goes live and can be undone", async () => {
    expect(await getLivePersona(db)).toBeNull();
    expect((await publishPersonaDraft(db, null)).ok).toBe(false); // no draft
    await savePersonaDraft(db, persona());
    expect((await publishPersonaDraft(db, null)).ok).toBe(false); // no check
    await check(result([true, false]));
    expect((await publishPersonaDraft(db, null)).ok).toBe(false); // failed
    await check(result([true, null]));
    expect((await publishPersonaDraft(db, null)).ok).toBe(false); // skipped
    await check(result([true, true]));
    expect((await getPersonaOverview(db)).canPublish).toBe(true);

    const edited = persona({ voice: `${persona().voice} Now changed.` });
    await savePersonaDraft(db, edited);
    expect(await getPersonaOverview(db)).toMatchObject({ canPublish: false, check: { matchesDraft: false } });
    expect((await publishPersonaDraft(db, null)).ok).toBe(false); // edited after the check
    expect(await getLivePersona(db)).toBeNull();

    await check(result([true, true]));
    const first = await publishPersonaDraft(db, "calmer");
    expect(first.ok).toBe(true);
    const live = (await getLivePersona(db))!;
    expect(samePersona(live.content, edited)).toBe(true);
    expect(await getPersonaOverview(db)).toMatchObject({ draft: null, canPublish: false, versions: [{ note: "calmer" }] });

    expect(await restorePersona(db, 999)).toMatchObject({ ok: false });
    expect(await restorePersona(db, null)).toEqual({ ok: true });
    expect(await getLivePersona(db)).toBeNull();
    await restorePersona(db, live.versionId);
    expect((await getLivePersona(db))?.versionId).toBe(live.versionId);
  });

  it("a newer check that isn't finished blocks publishing", async () => {
    await savePersonaDraft(db, persona());
    await check(result([true]));
    await queuePersonaCheck(db);
    expect((await publishPersonaDraft(db, null)).ok).toBe(false);
  });

  it("a stored version that breaks the rules falls back to the built-in persona", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const [v] = await db.insert(personaVersions).values({ content: { identity: "x" } as PersonaContent }).returning();
    await db.insert(botSettings).values({ id: 1, personaVersionId: v!.id }).onConflictDoUpdate({ target: botSettings.id, set: { personaVersionId: v!.id } });
    expect(await getLivePersona(db)).toBeNull();
  });

  it("an invalid draft isn't saved", async () => {
    expect((await savePersonaDraft(db, { identity: "x" })).ok).toBe(false);
    expect(await db.select().from(personaDraft)).toHaveLength(0);
  });

  it("runs one check at a time, claims each job once, and stops when cancelled", async () => {
    await savePersonaDraft(db, persona());
    const q = await queuePersonaCheck(db);
    expect(await queuePersonaCheck(db)).toMatchObject({ ok: false });
    expect(await claimPersonaJob(db, "chat")).toBeNull();
    expect(await claimPersonaJob(db, "check", 60)).toBeNull(); // a local copy waits first
    expect((await claimPersonaJob(db, "check"))?.status).toBe("running");
    expect(await claimPersonaJob(db, "check")).toBeNull();
    const id = q.ok ? q.id : 0;
    expect(await touchPersonaJob(db, id, result([true], 2))).toBe(true);
    expect((await getPersonaOverview(db)).check?.result?.runs).toHaveLength(1);
    await cancelPersonaJob(db, id);
    expect(await touchPersonaJob(db, id)).toBe(false);
    await finishPersonaJob(db, id, { result: result([true, true]) }); // too late
    expect((await getPersonaJob(db, id))?.status).toBe("cancelled");
    expect((await queuePersonaCheck(db)).ok).toBe(true);
  });

  it("a check whose bot went away fails, and a new one can start", async () => {
    await savePersonaDraft(db, persona());
    const q = await queuePersonaCheck(db);
    await claimPersonaJob(db, "check");
    await db.update(personaJobs).set({ updatedAt: sql`now() - interval '5 minutes'` }).where(eq(personaJobs.id, q.ok ? q.id : 0));
    expect((await getPersonaOverview(db)).check).toMatchObject({ status: "failed", error: BOT_STOPPED });
    expect((await queuePersonaCheck(db)).ok).toBe(true);
  });

  it("test chats keep their own copy of the persona, and old ones are deleted", async () => {
    const input = { stage: "close" as const, message: "hi", history: [] };
    const old = await queuePersonaChat(db, persona(), input);
    await db.update(personaJobs).set({ createdAt: sql`now() - interval '2 hours'` }).where(eq(personaJobs.id, old));
    const id = await queuePersonaChat(db, persona(), input);
    expect(await getPersonaJob(db, old)).toBeNull();
    expect(await claimPersonaJob(db, "chat")).toMatchObject({ id, input });
    await finishPersonaJob(db, id, { error: "busy" });
    expect(await getPersonaJob(db, id)).toMatchObject({ status: "failed", error: "busy" });
  });
});
