import { createHash, randomBytes } from "node:crypto";
import { safeEqual, safeNextPath, type DiscordConfig } from "./session";

/**
 * "Log in with Discord": OAuth 2 authorization code flow with PKCE. Only asks who you
 * are ("identify"). The access token is used once and never stored.
 */
const AUTHORIZE_URL = "https://discord.com/oauth2/authorize";
const TOKEN_URL = "https://discord.com/api/v10/oauth2/token";
const ME_URL = "https://discord.com/api/v10/users/@me";
const TIMEOUT_MS = 10_000;

export const CALLBACK_PATH = "/api/auth/discord/callback";
/** How long you can take on Discord's page. */
export const OAUTH_MAX_AGE_S = 10 * 60;

/** Kept in a cookie while you're on Discord's page, so only the browser that started can finish. */
export interface OAuthAttempt {
  state: string;
  verifier: string;
  next: string;
}

const random = () => randomBytes(32).toString("base64url");

export function newOAuthAttempt(next: unknown): OAuthAttempt {
  return { state: random(), verifier: random(), next: safeNextPath(next) };
}

export function readOAuthAttempt(cookie: string | undefined): OAuthAttempt | null {
  try {
    const a = JSON.parse(cookie ?? "") as Partial<OAuthAttempt> | null;
    if (!a || typeof a.state !== "string" || typeof a.verifier !== "string" || !a.state || !a.verifier) return null;
    return { state: a.state, verifier: a.verifier, next: safeNextPath(a.next) };
  } catch {
    return null;
  }
}

/** Did Discord send back the state this browser started with? */
export function isSameAttempt(attempt: OAuthAttempt | null, state: string | null): attempt is OAuthAttempt {
  return !!attempt && !!state && safeEqual(state, attempt.state);
}

/** Must match a redirect registered in the Discord Developer Portal; Discord refuses any other host. */
export function redirectUri(h: Pick<Headers, "get">): string {
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "";
  const local = /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host);
  return `${local ? "http" : "https"}://${host}${CALLBACK_PATH}`;
}

export function authorizeUrl(cfg: DiscordConfig, attempt: OAuthAttempt, redirect: string): string {
  return `${AUTHORIZE_URL}?${new URLSearchParams({
    response_type: "code",
    client_id: cfg.clientId,
    scope: "identify",
    redirect_uri: redirect,
    state: attempt.state,
    code_challenge: createHash("sha256").update(attempt.verifier).digest("base64url"),
    code_challenge_method: "S256",
    prompt: "none", // skip the "Authorize" screen after the first time
  })}`;
}

/** Trades the one-time code for the Discord account behind it. Throws when anything is off. */
export async function fetchDiscordUser(
  cfg: DiscordConfig,
  input: { code: string; verifier: string; redirect: string },
  fetcher: typeof fetch = fetch,
): Promise<{ id: string; name: string }> {
  const token = await json(
    await fetcher(TOKEN_URL, {
      method: "POST",
      headers: { authorization: `Basic ${Buffer.from(`${cfg.clientId}:${cfg.clientSecret}`).toString("base64")}` },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: input.code,
        redirect_uri: input.redirect,
        code_verifier: input.verifier,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
    "token",
  );
  if (typeof token.access_token !== "string") throw new Error("Discord token: no access token");

  const me = await json(
    await fetcher(ME_URL, {
      headers: { authorization: `Bearer ${token.access_token}` },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    }),
    "user",
  );
  if (typeof me.id !== "string" || !/^\d{17,20}$/.test(me.id)) throw new Error("Discord user: no ID");
  const name = [me.global_name, me.username].find((n): n is string => typeof n === "string" && !!n.trim());
  return { id: me.id, name: (name ?? "Discord user").slice(0, 100) };
}

/** Errors name the step and status only: the body could contain the code or token. */
async function json(res: Response, step: string): Promise<Record<string, unknown>> {
  if (!res.ok) throw new Error(`Discord ${step}: HTTP ${res.status}`);
  return (await res.json()) as Record<string, unknown>;
}
