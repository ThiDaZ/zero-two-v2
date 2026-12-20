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
  /** Who the reply was for (null in DMs / unknown). */
  guildId: string | null;
  userId: string | null;
  /** Images sent with this call (0 = text only). */
  images: number;
}

export type OnAiCall = (call: AiCallRecord) => void;

/** An image sent with the prompt. Kept in memory for one request only, never stored. */
export interface ImageInput {
  mimeType: "image/png" | "image/jpeg" | "image/webp";
  /** Base64-encoded bytes. */
  data: string;
}

export interface GenerateOptions {
  /** Attached to every logged call of this request (cost per server / member). */
  meta?: { guildId: string | null; userId: string | null };
  /** Only models this returns true for are tried (e.g. free models when a budget is reached). */
  allowModel?: (model: string) => boolean;
  /** Images sent with the prompt; only image-capable models are tried. */
  images?: ImageInput[];
}

/** No model in the chain is allowed for this request (e.g. budget reached and no free model configured). */
export class NoAllowedModelError extends Error {
  constructor() {
    super("No allowed model for this request");
    this.name = "NoAllowedModelError";
  }
}

/** A model backend. Swap Gemini for Ollama / an HF Endpoint by adding another implementation. */
export interface TextProvider {
  readonly name: string;
  generate(prompt: string, opts?: GenerateOptions): Promise<string>;
  /** Can any model allowed for this request see images? Missing = text only. */
  canSeeImages?(opts?: GenerateOptions): boolean;
}
