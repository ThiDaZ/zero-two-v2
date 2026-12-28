import { listEnv, optionalEnv, requireEnv } from "@zt/config";
import { stageFor, type AwayNews, type ChatContext, type LoreContext, type LoreEmbedder, type PeopleContext, type PersonaContent } from "@zt/core";
import { buildPrompt, safetyFor, type Touches } from "./prompt";
import { parseModelOutput, type ParsedReply } from "./parse";
import { createLoreEmbedder } from "./providers/embedder";
import { createGeminiProvider } from "./providers/gemini";
import type { GenerateOptions, ImageInput, OnAiCall, TextProvider } from "./providers/types";

export { buildPrompt, safetyFor, type Touches } from "./prompt";
export { detectSafetyFlags, type SafetyFlags } from "./safety";
export { parseModelOutput, DISCORD_REPLY_MAX, type ParsedReply } from "./parse";
export { BUILT_IN_PERSONA, CHARACTER_NAME, SAFETY_EXAMPLES } from "./persona/zero-two";
export { ZERO_TWO_LORE, type LoreSeed } from "./lore/zero-two";
export type { AiCallRecord, GenerateOptions, ImageInput, OnAiCall, TextProvider } from "./providers/types";
export { NoAllowedModelError } from "./providers/types";
export { createGeminiProvider, defaultSupportsImages } from "./providers/gemini";
export { createLoreEmbedder, EMBEDDING_MODEL } from "./providers/embedder";

/** Free-tier models that were up when Gemma was overloaded (checked Dec 2026). */
const DEFAULT_FALLBACKS = ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite", "gemma-4-31b-it"];

/** Provider from env. Today only Gemini; add `AI_PROVIDER=ollama|hf` branches later. */
export function createProviderFromEnv(opts: { onCall?: OnAiCall } = {}): TextProvider {
  return createGeminiProvider({
    onCall: opts.onCall,
    apiKey: requireEnv("GEMINI_API_KEY"),
    model: optionalEnv("AI_MODEL", "gemma-4-26b-a4b-it"),
    // Comma-separated, tried in order. Set AI_FALLBACK_MODEL=none to disable.
    fallbackModels: listEnv("AI_FALLBACK_MODEL").length
      ? listEnv("AI_FALLBACK_MODEL").filter((m) => m.toLowerCase() !== "none")
      : DEFAULT_FALLBACKS,
    timeoutMs: Number(optionalEnv("AI_TIMEOUT_MS", "20000")) || 20_000,
  });
}

/** Null without an API key (e.g. an admin host that doesn't have one): lore then uses keywords only. */
export function createLoreEmbedderFromEnv(): LoreEmbedder | null {
  const key = optionalEnv("GEMINI_API_KEY");
  return key ? createLoreEmbedder({ apiKey: key }) : null;
}

export interface GenerateReplyInput {
  provider: TextProvider;
  context: ChatContext;
  speakerName: string;
  message: string;
  /** Other members of this server mentioned in the message. */
  others?: PeopleContext;
  /** Who asked about the speaker while they were away. */
  awayNews?: AwayNews;
  /** Whether the message came from a server (false = DM). */
  inServer: boolean;
  /** Lorebook entries for this message. */
  lore?: LoreContext;
  /** Passed to the provider: call tagging and model restrictions (budget). */
  generate?: GenerateOptions;
  /** Images attached to the message (already size/type checked). */
  images?: ImageInput[];
  /** Image attachments that couldn't be opened (too big, unsupported, download failed). */
  skippedImages?: number;
  /** Little life touches for this reply. Left out when someone is in distress. */
  touches?: Touches;
  /** The persona published in the admin. Omit for the built-in one. */
  persona?: PersonaContent;
}

export async function generateReply(input: GenerateReplyInput): Promise<ParsedReply> {
  const { user, facts, impressions, history } = input.context;
  const safety = safetyFor({ message: input.message, facts, history, knownMinor: !!user.minorAt });
  // No image-capable model allowed (e.g. config): she answers the text and says she can't see it.
  const images = input.images ?? [];
  const visible = images.length > 0 && (input.provider.canSeeImages?.(input.generate) ?? false);
  const touches = safety.selfHarm ? undefined : input.touches;
  const prompt = buildPrompt({
    safety,
    touches,
    persona: input.persona,
    speakerName: input.speakerName,
    stage: stageFor(user.affection, safety.minor),
    score: user.affection,
    facts,
    impressions,
    history,
    metBefore: history.length === 0 && user.messageCount > 0,
    message: input.message,
    others: input.others,
    awayNews: input.awayNews,
    inServer: input.inServer,
    lore: input.lore,
    images: images.length || input.skippedImages ? { count: images.length, visible, skipped: input.skippedImages } : undefined,
  });
  const raw = await input.provider.generate(prompt, { ...input.generate, images: visible ? images : undefined });
  const parsed = parseModelOutput(raw);
  if (!touches?.canReact) parsed.react = null;
  // Someone in distress is never punished (or rewarded for leverage) by the score.
  return safety.selfHarm ? { ...parsed, delta: 0 } : parsed;
}
