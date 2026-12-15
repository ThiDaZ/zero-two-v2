import { optionalEnv, requireEnv } from "@zt/config";
import { stageFor, type ChatContext } from "@zt/core";
import { buildPrompt } from "./prompt";
import { parseModelOutput, type ParsedReply } from "./parse";
import { createGeminiProvider } from "./providers/gemini";
import type { TextProvider } from "./providers/types";

export { buildPrompt } from "./prompt";
export { parseModelOutput, DISCORD_REPLY_MAX, type ParsedReply } from "./parse";
export { CHARACTER_NAME } from "./persona/zero-two";
export type { TextProvider } from "./providers/types";

/** Provider from env. Today only Gemini; add `AI_PROVIDER=ollama|hf` branches later. */
export function createProviderFromEnv(): TextProvider {
  return createGeminiProvider({
    apiKey: requireEnv("GEMINI_API_KEY"),
    model: optionalEnv("AI_MODEL", "gemma-3-27b-it"),
  });
}

export interface GenerateReplyInput {
  provider: TextProvider;
  context: ChatContext;
  speakerName: string;
  message: string;
}

export async function generateReply(input: GenerateReplyInput): Promise<ParsedReply> {
  const { user, facts, history } = input.context;
  const prompt = buildPrompt({
    speakerName: input.speakerName,
    stage: stageFor(user.affection),
    score: user.affection,
    facts,
    history,
    message: input.message,
  });
  const raw = await input.provider.generate(prompt);
  return parseModelOutput(raw);
}
