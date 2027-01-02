/**
 * Relationship meter rules. Pure functions only (no DB) so the bot and admin
 * share exactly the same behaviour and it is easy to unit test.
 */

export const AFFECTION_MIN = -100;
export const AFFECTION_MAX = 100;
/** Max change from a single chat message, so nobody jumps a stage with one line. */
export const MAX_DELTA_PER_MESSAGE = 5;

export type StageId = "hate" | "stranger" | "friendly" | "close" | "darling";

export interface Stage {
  id: StageId;
  label: string;
  emoji: string;
  /** Inclusive lower bound of the score range. */
  min: number;
  /** How she should treat the user at this stage (goes into the prompt). */
  tone: string;
}

/** Ordered low → high. */
export const STAGES: readonly Stage[] = [
  {
    id: "hate",
    label: "Hates you",
    emoji: "💢",
    min: AFFECTION_MIN,
    tone: "Cold, dismissive and sarcastic. Short replies. She doesn't trust them and makes it obvious, but never uses slurs or real cruelty.",
  },
  {
    id: "stranger",
    label: "Stranger",
    emoji: "😐",
    min: -49,
    tone: "Curious but distant. Teases them like a stranger she might eat for lunch. Doesn't share feelings.",
  },
  {
    id: "friendly",
    label: "Friendly",
    emoji: "😊",
    min: 11,
    tone: "Playful and warm. Teases them often, remembers things about them, enjoys talking.",
  },
  {
    id: "close",
    label: "Close",
    emoji: "💕",
    min: 51,
    tone: "Affectionate and flirty-teasing. Shows she cares, occasionally lets her guard down.",
  },
  {
    id: "darling",
    label: "Darling",
    emoji: "💗",
    min: 86,
    tone: "Devoted. Calls them 'Darling', is openly affectionate and a little possessive, still playful.",
  },
];

/** With someone under 18 the top stages are a big sister's, never a girlfriend's. Same ids and ranges. */
const FRIEND_ONLY: Partial<Record<StageId, Pick<Stage, "label" | "emoji" | "tone">>> = {
  close: {
    label: "Good friend",
    emoji: "✨",
    tone: "Warm and playful, like a fun older sister. Shows she cares. Strictly friends: never flirty.",
  },
  darling: {
    label: "Best friend",
    emoji: "🌟",
    tone: "Loyal and protective, like a big sister who is proud of them. Openly fond of them, still playful. Strictly friends: never flirty, never 'Darling'.",
  },
};

export function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.max(AFFECTION_MIN, Math.min(AFFECTION_MAX, Math.round(score)));
}

/** Clamp a model-suggested delta to ±MAX_DELTA_PER_MESSAGE (non-numbers → 0). */
export function clampDelta(delta: unknown): number {
  const n = typeof delta === "number" ? delta : Number(delta);
  if (!Number.isFinite(n)) return 0;
  return Math.max(-MAX_DELTA_PER_MESSAGE, Math.min(MAX_DELTA_PER_MESSAGE, Math.round(n)));
}

export function stageFor(score: number, minor = false): Stage {
  const s = clampScore(score);
  let current = STAGES[0]!;
  for (const stage of STAGES) if (s >= stage.min) current = stage;
  return minor ? { ...current, ...FRIEND_ONLY[current.id] } : current;
}

export interface AffectionChange {
  before: number;
  after: number;
  delta: number; // actual applied delta after clamping
  stageBefore: Stage;
  stageAfter: Stage;
  stageChanged: boolean;
}

/** Apply a (raw, model-suggested) delta to a score. */
export function applyDelta(score: number, rawDelta: unknown, minor = false): AffectionChange {
  const before = clampScore(score);
  const after = clampScore(before + clampDelta(rawDelta));
  const stageBefore = stageFor(before, minor);
  const stageAfter = stageFor(after, minor);
  return {
    before,
    after,
    delta: after - before,
    stageBefore,
    stageAfter,
    stageChanged: stageBefore.id !== stageAfter.id,
  };
}

/** She only shares what she remembers about other members with people she likes (Friendly or closer). */
export function canShareOthersFacts(askerScore: number): boolean {
  const friendly = STAGES.find((s) => s.id === "friendly")!;
  return clampScore(askerScore) >= friendly.min;
}

/** Simple text progress bar for Discord, e.g. `[■■■■■□□□□□]`. */
export function affectionBar(score: number, width = 10): string {
  const ratio = (clampScore(score) - AFFECTION_MIN) / (AFFECTION_MAX - AFFECTION_MIN);
  const filled = Math.round(ratio * width);
  return `[${"■".repeat(filled)}${"□".repeat(width - filled)}]`;
}
