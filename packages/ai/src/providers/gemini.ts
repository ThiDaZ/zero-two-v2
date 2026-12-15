import { GoogleGenAI } from "@google/genai";
import type { TextProvider } from "./types";

const RETRYABLE = /\b(429|500|503)\b|RESOURCE_EXHAUSTED|UNAVAILABLE/i;

export function createGeminiProvider(opts: { apiKey: string; model: string }): TextProvider {
  const client = new GoogleGenAI({ apiKey: opts.apiKey });

  async function once(prompt: string): Promise<string> {
    const res = await client.models.generateContent({
      model: opts.model,
      contents: prompt,
      config: { temperature: 0.9, topP: 0.95, maxOutputTokens: 512 },
    });
    return res.text ?? "";
  }

  return {
    name: `gemini:${opts.model}`,
    async generate(prompt) {
      try {
        return await once(prompt);
      } catch (err) {
        // One retry for rate limits / temporary outages on the free tier.
        if (!RETRYABLE.test(String(err))) throw err;
        await new Promise((r) => setTimeout(r, 2000));
        return once(prompt);
      }
    },
  };
}
