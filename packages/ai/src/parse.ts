import { z } from "zod";
import { clampDelta } from "@zt/core";

export const DISCORD_REPLY_MAX = 1900;

export interface ParsedReply {
  reply: string;
  delta: number;
  fact: string | null;
  /** Her first-person feeling about the speaker, when this message was notable. */
  impression: string | null;
  /** false when the model didn't return valid JSON and we fell back to raw text. */
  structured: boolean;
}

const schema = z.object({
  reply: z.string().min(1),
  delta: z.unknown().optional(),
  fact: z.string().nullish(),
  impression: z.string().nullish(),
});

/** "@everyone"/"@here" can't ping (allowedMentions is empty), but they still look like a mass ping. */
export function stripMassMentions(text: string): string {
  return text.replace(/@(everyone|here)\b/gi, "$1");
}

function trimReply(text: string): string {
  const t = stripMassMentions(text).trim();
  return t.length > DISCORD_REPLY_MAX ? `${t.slice(0, DISCORD_REPLY_MAX - 1)}…` : t;
}

/** Optional text field: trimmed, and the literal string "null" counts as empty. */
function optionalText(value: string | null | undefined): string | null {
  const t = value?.trim();
  return t && t.toLowerCase() !== "null" ? t : null;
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

export function parseModelOutput(raw: string): ParsedReply {
  const json = extractJson(raw);
  const parsed = schema.safeParse(json);
  if (parsed.success) {
    return {
      reply: trimReply(parsed.data.reply),
      delta: clampDelta(parsed.data.delta),
      fact: optionalText(parsed.data.fact),
      impression: optionalText(parsed.data.impression),
      structured: true,
    };
  }
  // Fallback: no score change. Use plain text, but never leak broken JSON into chat.
  const text = json === undefined ? raw.replace(/```[a-z]*\n?|```/gi, "").trim() : "";
  return { reply: trimReply(text || FALLBACK_REPLY), delta: 0, fact: null, impression: null, structured: false };
}

export const FALLBACK_REPLY = "Hmm? Say that again~";
