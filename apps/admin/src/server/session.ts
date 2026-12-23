import { createHmac, timingSafeEqual } from "node:crypto";

/** Admin login settings and helpers. Pure functions (no Next imports), so proxy.ts can use them too. */

const SECURE = process.env.NODE_ENV === "production";
// "__Host-" makes the browser refuse the cookie unless it's Secure, host-only and for "/".
// Dev runs on plain http, where that can't work.
const hostCookie = (name: string) => (SECURE ? `__Host-${name}` : name);
export const SESSION_COOKIE = hostCookie("zt_session");
/** Holds the state and PKCE verifier while you're on Discord's page. */
export const OAUTH_COOKIE = hostCookie("zt_oauth");
export const COOKIE_OPTIONS = { httpOnly: true, secure: SECURE, sameSite: "lax", path: "/" } as const;

export const MIN_SECRET_LENGTH = 32;

export interface PasswordConfig {
  user: string;
  password: string;
  secret: string;
}

export interface DiscordConfig {
  clientId: string;
  clientSecret: string;
  ownerId: string;
}

export interface AuthConfig {
  /** Null until the client ID, client secret and owner ID are all set. */
  discord: DiscordConfig | null;
  /** Null when password login is off or not set up. */
  password: PasswordConfig | null;
}

type Env = Record<string, string | undefined>;
const SNOWFLAKE = /^\d{17,20}$/;

/**
 * Password login is the emergency fallback: on with ADMIN_PASSWORD_LOGIN=on, and also
 * while Discord login isn't set up, so nobody gets locked out of a fresh install.
 */
export function readAuthConfig(env: Env = process.env): AuthConfig {
  const clientId = env.DISCORD_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.DISCORD_CLIENT_SECRET?.trim() ?? "";
  const ownerId = env.ADMIN_OWNER_DISCORD_ID?.trim() ?? "";
  const discord =
    SNOWFLAKE.test(clientId) && clientSecret && SNOWFLAKE.test(ownerId) ? { clientId, clientSecret, ownerId } : null;

  const password = env.ADMIN_PASSWORD ?? "";
  const secret = env.ADMIN_SESSION_SECRET ?? "";
  const allowed = !discord || env.ADMIN_PASSWORD_LOGIN?.trim().toLowerCase() === "on";
  return {
    discord,
    password: allowed && password && secret.length >= MIN_SECRET_LENGTH ? { user: env.ADMIN_USER || "admin", password, secret } : null,
  };
}

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Fingerprint of the password login, saved with its sessions: changing the username,
 * password or secret ends them. Keyed, so the database alone can't be used to guess the password.
 */
export function credentialVersion(cfg: PasswordConfig): string {
  return createHmac("sha256", cfg.secret).update(`${cfg.user}\0${cfg.password}`).digest("base64url");
}

export function checkCredentials(cfg: PasswordConfig, user: string, password: string): boolean {
  // Evaluate both so timing doesn't reveal which one was wrong.
  const okUser = safeEqual(user, cfg.user);
  const okPassword = safeEqual(password, cfg.password);
  return okUser && okPassword;
}

/** Only same-site relative paths; anything else (or /login itself) goes to "/". */
export function safeNextPath(next: unknown): string {
  if (typeof next !== "string" || !next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return "/";
  if (next === "/login" || next.startsWith("/login?") || next.startsWith("/login/")) return "/";
  return next.slice(0, 512);
}
