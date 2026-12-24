import { STAGES, clampScore } from "./relationship";

/** Little life touches: reactions, welcome-backs and birthdays. Pure rules, no DB. */

/** The only emoji she can react with. No hearts: members can be any age. */
export const REACTIONS = ["🍯", "😂", "👀", "🙄", "😤", "🥺", "🎉", "🔥", "😮", "👍"] as const;
export type Reaction = (typeof REACTIONS)[number];

/** At most one reaction per channel in this time, so they stay special. */
export const REACTION_COOLDOWN_MS = 10 * 60 * 1000;

/** The model's pick, if it's one of ours. Anything else is dropped. */
export function parseReaction(value: unknown): Reaction | null {
  if (typeof value !== "string") return null;
  const emoji = value.trim().replace(/\uFE0F/g, "");
  return REACTIONS.find((r) => r === emoji) ?? null;
}

const DAY_MS = 86_400_000;
export const WELCOME_BACK_DAYS = 14;

/** Whole days since someone close to her last talked to her, or null when it's no special return. */
export function welcomeBackDays(user: { affection: number; lastInteractionAt: Date | null }, now = new Date()): number | null {
  const close = STAGES.find((s) => s.id === "close")!;
  if (!user.lastInteractionAt || clampScore(user.affection) < close.min) return null;
  const days = Math.floor((now.getTime() - user.lastInteractionAt.getTime()) / DAY_MS);
  return days >= WELCOME_BACK_DAYS ? days : null;
}

export const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"] as const;
const MONTH_DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

export function isValidBirthday(month: number, day: number): boolean {
  return Number.isInteger(month) && Number.isInteger(day) && day >= 1 && day <= (MONTH_DAYS[month - 1] ?? 0);
}

export const formatBirthday = (b: { month: number; day: number }) => `${b.day} ${MONTHS[b.month - 1]}`;

export interface LocalDay {
  year: number;
  month: number;
  day: number;
  hour: number;
}

/** The calendar day and hour in a time zone, e.g. "Asia/Colombo". */
export function localDay(now: Date, timeZone: string): LocalDay {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "numeric", day: "numeric", hour: "numeric", hourCycle: "h23" }).formatToParts(now);
  const get = (type: string) => Number(parts.find((p) => p.type === type)!.value);
  return { year: get("year"), month: get("month"), day: get("day"), hour: get("hour") };
}

const isLeapYear = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Birthdays celebrated on this day. 29 February moves to the 28th in other years. */
export function birthdaysOn(d: Pick<LocalDay, "year" | "month" | "day">): { month: number; day: number }[] {
  const today = { month: d.month, day: d.day };
  return d.month === 2 && d.day === 28 && !isLeapYear(d.year) ? [today, { month: 2, day: 29 }] : [today];
}

/** Birthday wishes are posted from this hour, not at midnight. */
export const BIRTHDAY_POST_HOUR = 9;

// Friendly for everyone: it's a public post, so it never hints at how she feels about someone.
const WISHES = [
  "Happy birthday, {who}! 🍯 I'd share my honey with you today. A little. Don't get used to it~",
  "Hey, {who}! It's your birthday, so no boring stuff today. That's an order! 🎉",
  "{who}, happy birthday! Eat something ridiculously sweet for me, okay? 🎂",
  "Someone was born today, and I approve. Happy birthday, {who}! 🎉",
  "Happy birthday, {who}! Do something fun today, and tell me about it after. 🍯",
];

/** Names are Discord mentions, sent without pinging anyone. `pick` is 0..1. */
export function birthdayWish(userIds: string[], pick = Math.random()): string {
  const names = userIds.map((id) => `<@${id}>`);
  const who = names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names.at(-1)}` : (names[0] ?? "");
  return WISHES[Math.min(WISHES.length - 1, Math.floor(pick * WISHES.length))]!.replace("{who}", who);
}
