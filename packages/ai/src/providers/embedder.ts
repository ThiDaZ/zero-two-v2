import { GoogleGenAI } from "@google/genai";
import { LORE_EMBEDDING_DIMENSIONS, type LoreEmbedder } from "@zt/core";
import { errorMessage, retryAfterMs } from "./gemini";

/**
 * Vectors from different models can't be compared. After changing this (or the text format
 * below), run `pnpm lore:eval`, update LORE_SEARCH.minScore, then `pnpm lore:index --all`.
 */
export const EMBEDDING_MODEL = "gemini-embedding-2";

export interface LoreEmbedderOptions {
  apiKey: string;
  /** She's about to reply, so a slow search is dropped (ms). */
  queryTimeoutMs?: number;
  /** After a failed search, use keywords only for this long (ms), unless the API names a time. */
  cooldownMs?: number;
}

export function createLoreEmbedder(opts: LoreEmbedderOptions): LoreEmbedder {
  const client = new GoogleGenAI({ apiKey: opts.apiKey });
  let pausedUntil = 0;

  async function embed(text: string, timeoutMs: number): Promise<number[]> {
    const res = await client.models.embedContent({
      model: EMBEDDING_MODEL,
      contents: text,
      // abortSignal, not httpOptions.timeout: that one is also sent as a server deadline.
      config: { outputDimensionality: LORE_EMBEDDING_DIMENSIONS, abortSignal: AbortSignal.timeout(timeoutMs) },
    });
    const values = res.embeddings?.[0]?.values;
    if (values?.length !== LORE_EMBEDDING_DIMENSIONS) throw new Error(`Unexpected embedding size: ${values?.length ?? 0}`);
    return values;
  }

  return {
    async query(text) {
      if (Date.now() < pausedUntil) return null;
      try {
        return await embed(`task: question answering | query: ${text}`, opts.queryTimeoutMs ?? 1500);
      } catch (err) {
        pausedUntil = Date.now() + (retryAfterMs(err) ?? opts.cooldownMs ?? 60_000);
        console.warn("[lore] meaning search paused, using keywords:", errorMessage(err));
        return null;
      }
    },
    document: ({ title, content }) => embed(`title: ${title} | text: ${content}`, 15_000),
  };
}
