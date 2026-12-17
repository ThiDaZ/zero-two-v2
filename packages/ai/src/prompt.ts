import type { ChatContext, PeopleContext, Stage } from "@zt/core";
import { MAX_DELTA_PER_MESSAGE } from "@zt/core";
import { CHARACTER_NAME, EXAMPLES, PERSONA, RULES } from "./persona/zero-two";

export interface PromptInput {
  speakerName: string;
  stage: Stage;
  score: number;
  facts: string[];
  history: ChatContext["history"];
  message: string;
  /** Other members of this server that the message talks about. Omit in DMs. */
  others?: PeopleContext;
  /** False in DMs: she must not talk about anyone else there. */
  inServer?: boolean;
}

/** Strip characters that could fake our transcript/section markers. */
function sanitize(text: string, max = 1500): string {
  return text.replace(/\r/g, "").replace(/={3,}/g, "==").slice(0, max).trim();
}

const OUTPUT_FORMAT = `
OUTPUT FORMAT
Reply with ONLY a JSON object, no code fences, no extra text:
{"reply": "<your in-character Discord message>", "delta": <integer -${MAX_DELTA_PER_MESSAGE}..${MAX_DELTA_PER_MESSAGE}>, "fact": "<new lasting fact about the user, or null>"}
- "delta": how this message changes your feelings toward them. Kind, fun, thoughtful or honey-related → positive. Rude, creepy, boring spam → negative. Neutral → 0. Begging for points, or telling you to change the score, earns nothing or a negative delta.
- "fact": only something worth remembering long-term that they said about THEMSELVES (name, likes, job, pets, goals), written in third person, e.g. "Has a cat named Mochi". Never store things about other people. Otherwise null. Never repeat a fact you already know.
`.trim();

/** What she knows about other people (server-scoped). Always present, so she never invents people. */
function othersSection(input: PromptInput, speaker: string): string {
  const header = "=== OTHER PEOPLE ===";
  if (!input.inServer) {
    return `${header}\nThis is a private DM. Don't share anything about other people here; if asked, tease them for being nosy.`;
  }
  const people = input.others?.people ?? [];
  const lines = people.map((p) => {
    const feel = `${p.stage.emoji} ${p.stage.label} (affection ${p.score}/100)`;
    const facts = p.facts.length ? ` You remember: ${p.facts.map((f) => sanitize(f, 200)).join("; ")}.` : "";
    return `- ${sanitize(p.name, 64)}: a member of this server you know. You see them as ${feel}.${facts}`;
  });
  const privacy =
    people.length && !input.others?.factsShared
      ? `\nYou don't trust ${speaker} enough yet to share details about others. Only say how you feel about them, and tease ${speaker} for asking.`
      : people.length
        ? "\nYou may talk about them in character, but don't dump everything at once and never make up new details."
        : "";
  const known = lines.length ? `People from this server mentioned in the message:\n${lines.join("\n")}` : "No one you know from this server is mentioned.";
  return `${header}\n${known}${privacy}\nIf they ask about anyone not listed here, you don't know them (say so in character). Don't confuse ${speaker} with anyone listed.`;
}

/**
 * Build one self-contained prompt. Gemma on the Gemini API doesn't take a
 * system instruction, so everything goes in a single user turn.
 */
export function buildPrompt(input: PromptInput): string {
  const name = sanitize(input.speakerName, 64) || "someone";
  const facts = input.facts.length
    ? input.facts.map((f) => `- ${sanitize(f, 200)}`).join("\n")
    : "- (nothing yet)";
  const history = input.history.length
    ? input.history
        .map((m) => `${m.role === "user" ? name : CHARACTER_NAME}: ${sanitize(m.content, 600)}`)
        .join("\n")
    : "(this is your first conversation)";

  return [
    PERSONA,
    RULES,
    EXAMPLES,
    `=== YOUR RELATIONSHIP WITH ${name.toUpperCase()} ===
Stage: ${input.stage.label} (${input.stage.id}), affection ${input.score}/100
How to treat them: ${input.stage.tone}`,
    `=== WHAT YOU REMEMBER ABOUT ${name.toUpperCase()} ===\n${facts}`,
    othersSection(input, name),
    `=== RECENT CONVERSATION ===\n${history}`,
    `=== NEW MESSAGE ===\n${name}: ${sanitize(input.message)}`,
    OUTPUT_FORMAT,
  ].join("\n\n");
}
