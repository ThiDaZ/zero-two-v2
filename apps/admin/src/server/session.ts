import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/**
 * Stateless admin session: `<payload>.<hmac>` in an httpOnly cookie.
 * Pure functions (no Next imports) so both proxy.ts and server actions can use them.
 */
export const SESSION_COOKIE = "zt_admin_session";
export const SESSION_MAX_AGE_S = 7 * 24 * 60 * 60; // 7 days
export const MIN_SECRET_LENGTH = 32;

export interface AdminConfig {
  user: string;
  password: string;
  secret: string;
}

interface Payload {
  u: string;
  /** Expiry, unix seconds. */
  exp: number;
  /** Fingerprint of the current credentials: changing the password logs everyone out. */
  v: string;
}

/** Reads admin settings from env; null when the admin must stay locked. */
export function readAdminConfig(env: Record<string, string | undefined> = process.env): AdminConfig | null {
  const password = env.ADMIN_PASSWORD ?? "";
  const secret = env.ADMIN_SESSION_SECRET ?? "";
  if (!password || secret.length < MIN_SECRET_LENGTH) return null;
  return { user: env.ADMIN_USER || "admin", password, secret };
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

function sign(data: string, secret: string): string {
  return createHmac("sha256", secret).update(data).digest("base64url");
}

function credentialVersion(cfg: AdminConfig): string {
  return createHash("sha256").update(`${cfg.user}\0${cfg.password}`).digest("base64url").slice(0, 16);
}

export function checkCredentials(cfg: AdminConfig, user: string, password: string): boolean {
  // Evaluate both so timing doesn't reveal which one was wrong.
  const okUser = safeEqual(user, cfg.user);
  const okPassword = safeEqual(password, cfg.password);
  return okUser && okPassword;
}

export function createSessionToken(cfg: AdminConfig, nowMs = Date.now()): string {
  const payload: Payload = { u: cfg.user, exp: Math.floor(nowMs / 1000) + SESSION_MAX_AGE_S, v: credentialVersion(cfg) };
  const data = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${data}.${sign(data, cfg.secret)}`;
}

/** True only for an untampered, unexpired token minted with the current credentials. */
export function verifySessionToken(cfg: AdminConfig, token: string | undefined, nowMs = Date.now()): boolean {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0 || dot !== token.lastIndexOf(".")) return false;
  const data = token.slice(0, dot);
  if (!safeEqual(token.slice(dot + 1), sign(data, cfg.secret))) return false;
  try {
    const p = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as Partial<Payload>;
    return (
      p.u === cfg.user &&
      p.v === credentialVersion(cfg) &&
      typeof p.exp === "number" &&
      p.exp > Math.floor(nowMs / 1000)
    );
  } catch {
    return false;
  }
}

/** Only same-site relative paths; anything else (or /login itself) goes to "/". */
export function safeNextPath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (next === "/login" || next.startsWith("/login?") || next.startsWith("/login/")) return "/";
  return next.slice(0, 512);
}
