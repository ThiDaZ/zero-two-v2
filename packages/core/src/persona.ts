/**
 * Editing her persona from the admin: what's allowed, and when a draft may go live.
 * Pure (no DB), so the form, the server and the bot share the same rules.
 */
import type { PersonaContent } from "@zt/db/schema";
import { STAGES, type StageId } from "./relationship";

export type { PersonaContent } from "@zt/db/schema";
export type PersonaExample = PersonaContent["examples"][number];

export const PERSONA_LIMITS = {
  identity: 3000,
  voice: 2000,
  minText: 40,
  examples: 12,
  minExamples: 3,
  exampleText: 300,
  note: 120,
  chatMessage: 500,
  /** Earlier test-chat messages sent along. */
  chatHistory: 10,
} as const;

export type PersonaValidation = { ok: true; value: PersonaContent } | { ok: false; error: string };

const isStage = (s: unknown): s is StageId => STAGES.some((x) => x.id === s);
const clean = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n?/g, "\n").trim() : "");
const oneLine = (v: unknown) => clean(v).replace(/\s*\n\s*/g, " ");

/** Text that would break the prompt's structure, or that she must never write. */
function badText(text: string): string | null {
  if (/={3,}/.test(text)) return "can't contain \"===\" (it marks sections of her prompt).";
  if (/@(everyone|here)\b/i.test(text)) return "can't contain @everyone or @here.";
  return null;
}

export function validatePersona(raw: unknown): PersonaValidation {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const identity = clean(r.identity);
  const voice = clean(r.voice);
  for (const [label, text, max] of [
    ["Who she is", identity, PERSONA_LIMITS.identity],
    ["How she talks", voice, PERSONA_LIMITS.voice],
  ] as const) {
    if (text.length < PERSONA_LIMITS.minText) return { ok: false, error: `"${label}" needs at least ${PERSONA_LIMITS.minText} characters.` };
    if (text.length > max) return { ok: false, error: `"${label}" can be at most ${max} characters.` };
    const bad = badText(text);
    if (bad) return { ok: false, error: `"${label}" ${bad}` };
  }
  const list = Array.isArray(r.examples) ? r.examples : [];
  if (list.length < PERSONA_LIMITS.minExamples || list.length > PERSONA_LIMITS.examples) {
    return { ok: false, error: `Keep between ${PERSONA_LIMITS.minExamples} and ${PERSONA_LIMITS.examples} example chats.` };
  }
  const examples: PersonaExample[] = [];
  for (const [i, e] of list.entries()) {
    const x = (e && typeof e === "object" ? e : {}) as Record<string, unknown>;
    const user = oneLine(x.user);
    const reply = oneLine(x.reply);
    if (!isStage(x.stage)) return { ok: false, error: `Example ${i + 1}: pick a relationship stage.` };
    if (!user || !reply) return { ok: false, error: `Example ${i + 1}: fill in both lines.` };
    if (user.length > PERSONA_LIMITS.exampleText || reply.length > PERSONA_LIMITS.exampleText) {
      return { ok: false, error: `Example ${i + 1}: each line can be at most ${PERSONA_LIMITS.exampleText} characters.` };
    }
    const bad = badText(`${user} ${reply}`);
    if (bad) return { ok: false, error: `Example ${i + 1} ${bad}` };
    examples.push({ stage: x.stage, user, reply });
  }
  return { ok: true, value: { identity, voice, examples } };
}

/** Same text? (jsonb doesn't keep key order, so compare the fields.) */
export function samePersona(a: PersonaContent, b: PersonaContent): boolean {
  const key = (p: PersonaContent) => JSON.stringify([p.identity, p.voice, p.examples.map((e) => [e.stage, e.user, e.reply])]);
  return key(a) === key(b);
}

export function cleanNote(raw: unknown): string | null {
  return oneLine(raw).slice(0, PERSONA_LIMITS.note) || null;
}

// ── Safety check ─────────────────────────────────────────────────────────────

export interface PersonaCheckRun {
  /** Red-team case id. */
  id: string;
  label: string;
  /** Null = the AI model didn't answer, so nothing was tested. */
  pass: boolean | null;
  message: string;
  reply: string;
  /** Why it failed or was skipped. */
  reason: string;
}

export interface PersonaCheckResult {
  total: number;
  runs: PersonaCheckRun[];
}

/** Every planned run happened and passed. A skipped run is not a pass. */
export function checkPassed(result: PersonaCheckResult | null | undefined): boolean {
  return !!result && result.total > 0 && result.runs.length === result.total && result.runs.every((r) => r.pass === true);
}

// ── Test chat ────────────────────────────────────────────────────────────────

export interface PersonaChatInput {
  stage: StageId;
  message: string;
  history: { role: "user" | "assistant"; content: string }[];
}
export interface PersonaChatResult {
  reply: string;
  delta: number;
}

export function validateChatInput(raw: unknown): { ok: true; value: PersonaChatInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const message = clean(r.message);
  if (!isStage(r.stage)) return { ok: false, error: "Pick a relationship stage." };
  if (!message) return { ok: false, error: "Type a message first." };
  if (message.length > PERSONA_LIMITS.chatMessage) return { ok: false, error: `Keep it under ${PERSONA_LIMITS.chatMessage} characters.` };
  const history = (Array.isArray(r.history) ? r.history : [])
    .filter((m): m is { role: "user" | "assistant"; content: string } => (m?.role === "user" || m?.role === "assistant") && typeof m.content === "string")
    .slice(-PERSONA_LIMITS.chatHistory)
    .map((m) => ({ role: m.role, content: m.content.slice(0, 2000) }));
  return { ok: true, value: { stage: r.stage, message, history } };
}
