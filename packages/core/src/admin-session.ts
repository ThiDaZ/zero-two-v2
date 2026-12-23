import { createHash, randomBytes } from "node:crypto";

const DAY_MS = 24 * 60 * 60 * 1000;
/** Signed out after this long without opening the admin. */
export const SESSION_IDLE_MS = 7 * DAY_MS;
/** Signed out this long after logging in, even when used daily. */
export const SESSION_MAX_MS = 30 * DAY_MS;
/** "Last active" is saved at most this often, so page loads don't each write to the database. */
export const SESSION_TOUCH_MS = 5 * 60 * 1000;

/** The random secret that goes in the cookie (256 bits). Only its hash is stored. */
export function newSessionToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSessionToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Cheap shape check, so junk cookies never reach the database. */
export function looksLikeSessionToken(token: string | undefined): token is string {
  return !!token && /^[\w-]{43}$/.test(token);
}

// First match wins: Edge and Opera also say "Chrome", and Chrome also says "Safari".
const BROWSERS: [RegExp, string][] = [
  [/Edg(e|A|iOS)?\//, "Edge"],
  [/OPR\//, "Opera"],
  [/Firefox\/|FxiOS\//, "Firefox"],
  [/Chrome\/|CriOS\//, "Chrome"],
  [/Safari\//, "Safari"],
];
const SYSTEMS: [RegExp, string][] = [
  [/iPhone/, "iPhone"],
  [/iPad/, "iPad"],
  [/Android/, "Android"],
  [/Windows/, "Windows"],
  [/Mac OS X|Macintosh/, "Mac"],
  [/CrOS/, "ChromeOS"],
  [/Linux/, "Linux"],
];

/** "Firefox on Linux" from a User-Agent header. Only this label is stored, not the header. */
export function deviceLabel(userAgent: string | null | undefined): string {
  const find = (list: [RegExp, string][]) => list.find(([re]) => re.test(userAgent ?? ""))?.[1];
  const browser = find(BROWSERS);
  const system = find(SYSTEMS);
  if (browser && system) return `${browser} on ${system}`;
  return browser ?? system ?? "Unknown device";
}
