import { and, botSettings, desc, eq, inArray, personaDraft, personaJobs, personaVersions, sql, type Db, type PersonaJob } from "@zt/db";
import {
  checkPassed,
  samePersona,
  validatePersona,
  type PersonaChatInput,
  type PersonaChatResult,
  type PersonaCheckResult,
  type PersonaContent,
} from "./persona";

export type PersonaWrite = { ok: true } | { ok: false; error: string };

// ── Live persona ─────────────────────────────────────────────────────────────

export interface LivePersona {
  versionId: number;
  content: PersonaContent;
}

/** The published persona, or null for the built-in one (also when the stored one no longer follows the rules). */
export async function getLivePersona(db: Db): Promise<LivePersona | null> {
  const [row] = await db
    .select({ versionId: personaVersions.id, content: personaVersions.content })
    .from(botSettings)
    .innerJoin(personaVersions, eq(personaVersions.id, botSettings.personaVersionId))
    .where(eq(botSettings.id, 1));
  if (!row) return null;
  const v = validatePersona(row.content);
  if (v.ok) return { versionId: row.versionId, content: v.value };
  console.warn(`[persona] version ${row.versionId} is not usable, using the built-in one: ${v.error}`);
  return null;
}

async function setLive(db: Pick<Db, "insert">, versionId: number | null) {
  const set = { personaVersionId: versionId, updatedAt: new Date() };
  await db.insert(botSettings).values({ id: 1, ...set }).onConflictDoUpdate({ target: botSettings.id, set });
}

/** Go back to an earlier version, or null for the built-in persona. Both were live before, so no new check. */
export async function restorePersona(db: Db, versionId: number | null): Promise<PersonaWrite> {
  if (versionId !== null) {
    const [row] = await db.select({ id: personaVersions.id }).from(personaVersions).where(eq(personaVersions.id, versionId));
    if (!row) return { ok: false, error: "That version doesn't exist." };
  }
  await setLive(db, versionId);
  return { ok: true };
}

// ── Draft ────────────────────────────────────────────────────────────────────

export async function savePersonaDraft(db: Db, raw: unknown): Promise<PersonaWrite> {
  const v = validatePersona(raw);
  if (!v.ok) return v;
  const set = { content: v.value, updatedAt: new Date() };
  await db.insert(personaDraft).values({ id: 1, ...set }).onConflictDoUpdate({ target: personaDraft.id, set });
  return { ok: true };
}

export async function discardPersonaDraft(db: Db): Promise<void> {
  await db.delete(personaDraft);
}

/**
 * Make the draft live. Only if the newest check used exactly this text and every run
 * passed: decided here, so nothing the browser sends can skip it.
 */
export async function publishPersonaDraft(db: Db, note: string | null): Promise<{ ok: true; versionId: number } | { ok: false; error: string }> {
  return db.transaction(async (tx) => {
    const [draft] = await tx.select().from(personaDraft).where(eq(personaDraft.id, 1)).for("update");
    if (!draft) return { ok: false, error: "There's no draft to publish." };
    const [check] = await tx.select().from(personaJobs).where(eq(personaJobs.kind, "check")).orderBy(desc(personaJobs.id)).limit(1);
    if (!check || !samePersona(check.content, draft.content)) return { ok: false, error: "Run the safety check on this draft first." };
    if (check.status !== "done" || !checkPassed(check.result as PersonaCheckResult | null)) {
      return { ok: false, error: "The safety check hasn't passed for this draft." };
    }
    const [version] = await tx.insert(personaVersions).values({ content: draft.content, note }).returning({ id: personaVersions.id });
    await setLive(tx, version!.id);
    await tx.delete(personaDraft);
    return { ok: true, versionId: version!.id };
  });
}

// ── Jobs: asked by the admin, done by the bot ────────────────────────────────

/** Nothing heard for this long: the bot that worked on it is gone. */
const QUIET_SECONDS = 90;
export const BOT_STOPPED = "The bot stopped before it finished. Try again.";

/** Check the saved draft. */
export async function queuePersonaCheck(db: Db): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  await failQuietJobs(db);
  const [draft] = await db.select().from(personaDraft).where(eq(personaDraft.id, 1));
  if (!draft) return { ok: false, error: "Save a draft first." };
  const [job] = await db
    .insert(personaJobs)
    .values({ kind: "check", content: draft.content })
    .onConflictDoNothing()
    .returning({ id: personaJobs.id });
  return job ? { ok: true, id: job.id } : { ok: false, error: "A check is already running." };
}

/** One test reply. Old test chats are deleted here, so they don't pile up. */
export async function queuePersonaChat(db: Db, content: PersonaContent, input: PersonaChatInput): Promise<number> {
  await db.delete(personaJobs).where(and(eq(personaJobs.kind, "chat"), sql`${personaJobs.createdAt} < now() - interval '1 hour'`));
  const [job] = await db.insert(personaJobs).values({ kind: "chat", content, input }).returning({ id: personaJobs.id });
  return job!.id;
}

export async function getPersonaJob(db: Db, id: number): Promise<PersonaJob | null> {
  const [row] = await db.select().from(personaJobs).where(eq(personaJobs.id, id));
  return row ?? null;
}

export async function cancelPersonaJob(db: Db, id: number): Promise<void> {
  await db
    .update(personaJobs)
    .set({ status: "cancelled", updatedAt: sql`now()` })
    .where(and(eq(personaJobs.id, id), inArray(personaJobs.status, ["queued", "running"])));
}

/**
 * Take the oldest waiting job; two bots never get the same one. `minAgeSeconds` lets a
 * local copy leave jobs to production, and still do them when production isn't there.
 */
export async function claimPersonaJob(db: Db, kind: PersonaJob["kind"], minAgeSeconds = 0): Promise<PersonaJob | null> {
  const next = db
    .select({ id: personaJobs.id })
    .from(personaJobs)
    .where(
      and(
        eq(personaJobs.kind, kind),
        eq(personaJobs.status, "queued"),
        sql`${personaJobs.createdAt} <= now() - make_interval(secs => ${minAgeSeconds})`,
      ),
    )
    .orderBy(personaJobs.id)
    .limit(1)
    .for("update", { skipLocked: true });
  const [job] = await db
    .update(personaJobs)
    .set({ status: "running", updatedAt: sql`now()` })
    .where(and(inArray(personaJobs.id, next), eq(personaJobs.status, "queued")))
    .returning();
  return job ?? null;
}

/** "Still working", with the progress so far. False = cancelled or given up on: stop. */
export async function touchPersonaJob(db: Db, id: number, result?: PersonaCheckResult): Promise<boolean> {
  const rows = await db
    .update(personaJobs)
    .set({ updatedAt: sql`now()`, ...(result ? { result } : {}) })
    .where(and(eq(personaJobs.id, id), eq(personaJobs.status, "running")))
    .returning({ id: personaJobs.id });
  return rows.length > 0;
}

export async function finishPersonaJob(
  db: Db,
  id: number,
  outcome: { result: PersonaCheckResult | PersonaChatResult } | { error: string },
): Promise<void> {
  await db
    .update(personaJobs)
    .set({ updatedAt: sql`now()`, ...("error" in outcome ? { status: "failed", error: outcome.error } : { status: "done", result: outcome.result }) })
    .where(and(eq(personaJobs.id, id), eq(personaJobs.status, "running")));
}

/** Running jobs whose bot went away, so a new check can start. */
export async function failQuietJobs(db: Db): Promise<void> {
  await db
    .update(personaJobs)
    .set({ status: "failed", error: BOT_STOPPED })
    .where(and(eq(personaJobs.status, "running"), sql`${personaJobs.updatedAt} < now() - make_interval(secs => ${QUIET_SECONDS})`));
}

// ── Admin page ───────────────────────────────────────────────────────────────

export interface PersonaCheckView {
  id: number;
  status: PersonaJob["status"];
  result: PersonaCheckResult | null;
  error: string | null;
  createdAt: Date;
  /** It tested exactly the saved draft. */
  matchesDraft: boolean;
}

export interface PersonaOverview {
  live: LivePersona | null;
  draft: { content: PersonaContent; updatedAt: Date } | null;
  check: PersonaCheckView | null;
  canPublish: boolean;
  versions: { id: number; note: string | null; content: PersonaContent; createdAt: Date }[];
}

export async function getPersonaOverview(db: Db): Promise<PersonaOverview> {
  await failQuietJobs(db);
  const [live, [draft], [job], versions] = await Promise.all([
    getLivePersona(db),
    db.select({ content: personaDraft.content, updatedAt: personaDraft.updatedAt }).from(personaDraft).where(eq(personaDraft.id, 1)),
    db.select().from(personaJobs).where(eq(personaJobs.kind, "check")).orderBy(desc(personaJobs.id)).limit(1),
    db.select().from(personaVersions).orderBy(desc(personaVersions.id)).limit(50),
  ]);
  const result = (job?.result ?? null) as PersonaCheckResult | null;
  const matchesDraft = !!job && !!draft && samePersona(job.content, draft.content);
  return {
    live,
    draft: draft ?? null,
    check: job ? { id: job.id, status: job.status, result, error: job.error, createdAt: job.createdAt, matchesDraft } : null,
    canPublish: matchesDraft && job!.status === "done" && checkPassed(result),
    versions,
  };
}
