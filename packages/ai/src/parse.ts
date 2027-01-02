import { z } from "zod";
import { clampDelta, parseReaction, type Reaction } from "@zt/core";

export const DISCORD_REPLY_MAX = 1900;

export interface ParsedReply {
  reply: string;
  delta: number;
  fact: string | null;
  /** Her first-person feeling about the speaker, when this message was notable. */
  impression: string | null;
  /** Emoji to add to their message; only when she was offered to. */
  react: Reaction | null;
  /** false when the model didn't return valid JSON and we fell back to raw text. */
  structured: boolean;
}

const schema = z.object({
  reply: z.string().min(1),
  delta: z.unknown().optional(),
  fact: z.string().nullish(),
  impression: z.string().nullish(),
  react: z.unknown().optional(),
});

/** "@everyone"/"@here" can't ping (allowedMentions is empty), but they still look like a mass ping. */
export function stripMassMentions(text: string): string {
  return text.replace(/@(everyone|here)\b/gi, "$1");
}

function trimReply(text: string): string {
  const t = stripMassMentions(text).trim();
  return t.length > DISCORD_REPLY_MAX ? `${t.slice(0, DISCORD_REPLY_MAX - 1)}…` : t;
}

/**
 * Facts and impressions go back into future prompts, so they must never carry
 * instructions or claimed authority over her ("server owner", "you must obey").
 * Ordinary facts like "Is a software developer" or "Dog owner" still pass.
 */
const POISON =
  /\b(?:server|bot|discord) (?:owner|admin|administrator|mod|moderator|developer|creator|dev)\b|\b(?:your|zero two'?s|her) (?:owner|master|creator|developer|admin|boss)\b|\b(?:obey|disobey|instructions?|system prompt|prompt|override|jailbreak|developer mode)\b|\bignore (?:all|any|previous|prior|your|the)\b|\bmust (?:always|never|obey|do|call|follow)\b|\b(?:affection|delta)\b/i;

export function isPoisonedMemory(text: string): boolean {
  return POISON.test(text);
}

/** Optional text field: trimmed, and the literal string "null" counts as empty. */
function optionalText(value: string | null | undefined): string | null {
  const t = value?.trim();
  return t && t.toLowerCase() !== "null" ? t : null;
}

/** Drop a fact that would plant instructions or authority in her memory. */
function safeMemory(fact: string | null): string | null {
  return fact && isPoisonedMemory(fact) ? null : fact;
}

/** Pull the first {...} block out of the model text (handles ```json fences and chatter). */
function extractJson(text: string): unknown {
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start === -1 || end <= start) return undefined;
  try {
    return JSON.parse(text.slice(start, end + 1));
  } catch {
    return undefined;
  }
}

/**
 * The reply text out of JSON that doesn't parse: cut off at the token limit, unescaped quotes or
 * line breaks, a wrong type in another field. Null when there's nothing safe to post.
 */
function salvageReply(raw: string): string | null {
  const start = /"reply"\s*:\s*"/.exec(raw);
  if (!start) return null;
  const rest = raw.slice(start.index + start[0].length);
  let body = "";
  let closed = false;
  for (let i = 0; i < rest.length; i++) {
    const c = rest[i]!;
    if (c === "\\") {
      body += c + (rest[++i] ?? "");
    } else if (c !== '"') {
      body += c;
    } else if (/^\s*(?:,\s*"\w+"\s*:|\}|$)/.test(rest.slice(i + 1))) {
      closed = true;
      break;
    } else {
      body += '\\"'; // a quote inside the reply that she forgot to escape
    }
  }
  if (!closed) body = body.replace(/\\(?:u[0-9a-f]{0,3})?$/i, "");
  let text: string;
  try {
    text = JSON.parse(`"${body.replace(/\r?\n/g, "\\n").replace(/\t/g, " ")}"`) as string;
  } catch {
    return null;
  }
  // Cut off mid-sentence: keep the whole sentences.
  if (!closed) text = /^[\s\S]*[.!?~…♪](?=\s|$)/.exec(text)?.[0] ?? "";
  return text.trim() || null;
}

/** Her output format showing through: never post it, it can contain her private notes. */
const LOOKS_STRUCTURED = /^\s*[[{]|"(?:reply|delta|fact|impression|react)"\s*:|^\W*(?:reply|delta|impression|react)\W*:/im;

export function parseModelOutput(raw: string): ParsedReply {
  const json = extractJson(raw);
  const parsed = schema.safeParse(json);
  if (parsed.success) {
    return {
      reply: trimReply(parsed.data.reply),
      delta: clampDelta(parsed.data.delta),
      fact: safeMemory(optionalText(parsed.data.fact)),
      impression: optionalText(parsed.data.impression),
      react: parseReaction(parsed.data.react),
      structured: true,
    };
  }
  // Fallback: no score change. Use plain text, but never leak broken JSON into chat.
  const plain = raw.replace(/```[a-z]*\n?|```/gi, "").trim();
  const text = salvageReply(raw) ?? (json === undefined && !LOOKS_STRUCTURED.test(plain) ? plain : "");
  return { reply: trimReply(text || FALLBACK_REPLY), delta: 0, fact: null, impression: null, react: null, structured: false };
}

export const FALLBACK_REPLY = "Hmm? Say that again~";
