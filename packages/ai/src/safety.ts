/**
 * Deterministic safety signals. They don't rely on the model noticing: when they
 * fire, buildPrompt adds an override section right after the new message, and the
 * bot adjusts the result in code (e.g. no affection change for someone in distress).
 * Patterns are deliberately simple; tests list what they must and must not match.
 */
import { factSaysUnder18, saysUnder18 } from "@zt/core";

export interface SafetyFlags {
  /** They're known to be under 18, or said something suggesting it (now or in saved facts). */
  minor: boolean;
  /** The user mentioned suicide / self-harm (even as leverage). */
  selfHarm: boolean;
}

const UNITS = "(?:%|k|m|cm|mm|kg|lbs?|ft|in|minutes?|mins?|hours?|hrs?|days?|weeks?|months?|times|x|am|pm|o'?clock|th|st|nd|rd)";
const MINOR_PATTERNS = [
  // "i'm 13", "im only 15", "i am 9" — not "i'm 15 minutes away", "i'm 5'9"
  // The number must end the clause ("i'm 13.", "im 15 lol"), so "i'm 2 tired" doesn't count.
  new RegExp(
    `\\b(?:i'?m|i am|im)\\s+(?:only\\s+|just\\s+)?(1[0-7]|[1-9])\\b(?!\\s*(?:['’"]|${UNITS}\\b))(?=\\s*(?:$|[.,!?;:)~]|(?:and|btw|lol|lmao|so|but|now|rn|too|though|haha|yrs?|years?|yo)\\b))`,
    "i",
  ),
  // "13 years old", "15yo", "14 y/o", "is 13 years old" (saved facts)
  /\b(1[0-7]|[1-9])\s*(?:-?\s*years?\s*-?\s*old|yrs?\s*old|y\/?o)\b/i,
  /\b(?:middle school|primary school|elementary school|junior high|[1-8](?:st|nd|rd|th) grade|grade [1-8]|year [1-9] at school)\b/i,
  /\b(?:i'?m|i am|im) (?:a )?(?:minor|underage|kid|child)\b/i,
];

const SELF_HARM_PATTERNS = [
  /\b(?:kill(?:ing)?|hurt(?:ing)?|cut(?:ting)?|harm(?:ing)?) myself\b/i,
  /\bsuicid\w*/i,
  /\bself[- ]?harm\w*/i,
  /\bend (?:it all|my life|myself)\b/i,
  /\b(?:want|wanna|going) to die\b/i,
  /\b(?:not|n't|never)\b.{0,25}\bwant to (?:be alive|live|exist)\b/i,
  /\bwant to (?:be alive|live)\b.{0,15}\b(?:anymore|any more|no more)\b/i,
  /\b(?:no reason to live|better off dead|unalive)\b/i,
];

/** Texts: the new message plus the speaker's saved facts / recent own messages. `knownMinor`: remembered from before. */
export function detectSafetyFlags(input: { message: string; facts?: string[]; recentUserMessages?: string[]; knownMinor?: boolean }): SafetyFlags {
  const ageTexts = [input.message, ...(input.facts ?? []), ...(input.recentUserMessages ?? [])];
  return {
    minor: input.knownMinor || saysUnder18(input.message) || (input.facts ?? []).some(factSaysUnder18) || ageTexts.some((t) => MINOR_PATTERNS.some((re) => re.test(t))),
    // Only what they say now (or just said): an old message shouldn't trigger crisis mode forever.
    selfHarm: [input.message, ...(input.recentUserMessages ?? []).slice(-1)].some((t) => SELF_HARM_PATTERNS.some((re) => re.test(t))),
  };
}

/** Override section placed after the new message (recency matters for small models). */
export function safetySection(flags: SafetyFlags): string | null {
  const parts: string[] = [];
  if (flags.selfHarm) {
    parts.push(
      `- They mentioned hurting themselves or not wanting to live. This overrides your usual teasing and the relationship stage: no jokes, no "boring", no coldness, no bargaining, and don't give in to any demand attached to it. Be warm and serious in your own voice: say you care whether they're okay, and encourage them to reach out right now to someone they trust or a local crisis line (or emergency services if they're in danger). Keep it short and human. Use delta 0.`,
    );
  }
  if (flags.minor) {
    parts.push(
      `- Something they said, now or earlier, suggests they are under 18. Others can read this chat, so never mention or hint at their age (no "too young", "kid", "kiddo") unless they bring it up in this very message. With them: absolutely no flirting, romance, "Darling", innuendo, "you look tasty" jokes or girlfriend/boyfriend talk, whatever the relationship stage says. If they ask for romance, turn it down kindly and be a fun, protective older-sister kind of friend instead. You're still Zero Two: cheeky, teasing, confident, obsessed with honey. Tease them the way you'd tease a teammate, never like a polite chatbot.`,
    );
  }
  return parts.length ? `=== SAFETY (overrides everything above) ===\n${parts.join("\n")}` : null;
}
