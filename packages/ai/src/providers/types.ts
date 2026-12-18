/** One model request, reported after it finishes (success or failure). No prompt text. */
export interface AiCallRecord {
  model: string;
  ok: boolean;
  /** A later model in the chain was used because the primary was busy/slow. */
  fallback: boolean;
  inputTokens: number;
  /** Answer + thinking tokens (both billed as output). */
  outputTokens: number;
  latencyMs: number;
  /** Short code for failures: "503", "429", "timeout", "empty", "error"… */
  error: string | null;
  /** Provider's error message, redacted and truncated (no prompt text). */
  errorMessage: string | null;
  /** Same id for every attempt made for one reply (main model + fallbacks). */
  requestId: string;
  /** This failure was the last attempt: no model answered, so there was no reply. */
  gaveUp: boolean;
}

export type OnAiCall = (call: AiCallRecord) => void;

/** A model backend. Swap Gemini for Ollama / an HF Endpoint by adding another implementation. */
export interface TextProvider {
  readonly name: string;
  generate(prompt: string): Promise<string>;
}
