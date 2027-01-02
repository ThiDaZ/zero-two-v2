"use server";

import { revalidatePath } from "next/cache";
import {
  cancelPersonaJob,
  cleanNote,
  discardPersonaDraft,
  getPersonaJob,
  publishPersonaDraft,
  queuePersonaChat,
  queuePersonaCheck,
  restorePersona,
  savePersonaDraft,
  validateChatInput,
  validatePersona,
  type PersonaChatResult,
  type PersonaWrite,
} from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_EXPIRED, hasRole } from "./guard";
import { wakeBot } from "./wakeBot";

const denied = { ok: false, error: SESSION_EXPIRED } as const;
const isId = (v: unknown): v is number => Number.isInteger(v) && (v as number) > 0;

function done(r: PersonaWrite): PersonaWrite {
  if (r.ok) revalidatePath("/persona");
  return r.ok ? { ok: true } : r;
}

/** Validated again in core. Members don't see drafts. */
export async function savePersonaDraftAction(raw: unknown): Promise<PersonaWrite> {
  if (!(await hasRole("owner"))) return denied;
  return done(await savePersonaDraft(getDb(), raw));
}

export async function discardPersonaDraftAction(): Promise<PersonaWrite> {
  if (!(await hasRole("owner"))) return denied;
  await discardPersonaDraft(getDb());
  return done({ ok: true });
}

/** The bot runs it (it has the AI key). */
export async function startPersonaCheckAction(): Promise<PersonaWrite> {
  if (!(await hasRole("owner"))) return denied;
  const r = await queuePersonaCheck(getDb());
  if (r.ok) wakeBot();
  return done(r);
}

export async function cancelPersonaJobAction(id: unknown): Promise<PersonaWrite> {
  if (!(await hasRole("owner"))) return denied;
  if (!isId(id)) return { ok: false, error: "Unknown job." };
  await cancelPersonaJob(getDb(), id);
  return done({ ok: true });
}

/** Core refuses unless this exact draft passed its check. The bot picks it up within ~30 s. */
export async function publishPersonaAction(note: unknown): Promise<PersonaWrite> {
  if (!(await hasRole("owner"))) return denied;
  return done(await publishPersonaDraft(getDb(), cleanNote(note)));
}

export async function restorePersonaAction(versionId: unknown): Promise<PersonaWrite> {
  if (!(await hasRole("owner"))) return denied;
  if (versionId !== null && !isId(versionId)) return { ok: false, error: "Unknown version." };
  return done(await restorePersona(getDb(), versionId));
}

export async function sendPersonaChatAction(persona: unknown, input: unknown): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  if (!(await hasRole("owner"))) return denied;
  const p = validatePersona(persona);
  if (!p.ok) return p;
  const i = validateChatInput(input);
  if (!i.ok) return i;
  const id = await queuePersonaChat(getDb(), p.value, i.value);
  wakeBot();
  return { ok: true, id };
}

export type ChatPoll = { state: "queued" | "running" } | { state: "done"; result: PersonaChatResult } | { state: "failed"; error: string };

export async function pollPersonaChatAction(id: unknown): Promise<ChatPoll> {
  if (!(await hasRole("owner"))) return { state: "failed", error: SESSION_EXPIRED };
  const job = isId(id) ? await getPersonaJob(getDb(), id) : null;
  if (!job || job.kind !== "chat" || job.status === "cancelled") return { state: "failed", error: "That message was cancelled. Send it again." };
  if (job.status === "failed") return { state: "failed", error: job.error ?? "She couldn't answer. Try again." };
  if (job.status === "done") return { state: "done", result: job.result as PersonaChatResult };
  return { state: job.status };
}
