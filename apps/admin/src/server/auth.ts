"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { clearLoginAttempts, endAdminSession, takeLoginAttempt } from "@zt/core";
import { getDb } from "@zt/db";
import { OAUTH_MAX_AGE_S, authorizeUrl, newOAuthAttempt, redirectUri } from "./discordOAuth";
import { currentAdmin } from "./guard";
import { COOKIE_OPTIONS, OAUTH_COOKIE, SESSION_COOKIE, checkCredentials, credentialVersion, readAuthConfig, safeNextPath } from "./session";
import { startSession } from "./startSession";

export interface LoginState {
  error?: string;
}

const MAX_FIELD = 256;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function clientKey(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "local";
}

export async function loginAction(_prev: LoginState, form: FormData): Promise<LoginState> {
  const cfg = readAuthConfig().password;
  if (!cfg) return { error: "Password login is off." };

  const username = String(form.get("username") ?? "").trim().slice(0, MAX_FIELD);
  const password = String(form.get("password") ?? "").slice(0, MAX_FIELD);
  if (!username || !password) return { error: "Enter your username and password." };

  const key = await clientKey();
  let waitMs: number;
  try {
    waitMs = await takeLoginAttempt(getDb(), key);
  } catch (err) {
    // Fail closed: without the counter, guessing would be unlimited (and the admin is no use without the database).
    console.error("[login] couldn't count the attempt:", err instanceof Error ? err.message : err);
    return { error: "Can't sign you in right now. Try again in a minute." };
  }
  if (waitMs > 0) {
    const minutes = Math.ceil(waitMs / 60_000);
    return { error: `Too many wrong tries. Wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again.` };
  }

  if (!checkCredentials(cfg, username, password)) {
    await sleep(400 + Math.floor(Math.random() * 300)); // slow down guessing
    return { error: "Wrong username or password." };
  }

  await clearLoginAttempts(getDb(), key).catch((err) => console.warn("[login] attempts not cleared:", err instanceof Error ? err.message : err));
  try {
    await startSession({ method: "password", credentialVersion: credentialVersion(cfg) });
  } catch (err) {
    console.error("[login] couldn't save the session:", err instanceof Error ? err.message : err);
    return { error: "Can't sign you in right now. Try again in a minute." };
  }
  redirect(safeNextPath(form.get("next")));
}

/** "Log in with Discord": remembers this attempt in a cookie and goes to Discord. It comes back to /api/auth/discord/callback. */
export async function discordLoginAction(form: FormData): Promise<void> {
  const cfg = readAuthConfig().discord;
  if (!cfg) redirect("/login");
  const attempt = newOAuthAttempt(form.get("next"));
  (await cookies()).set(OAUTH_COOKIE, JSON.stringify(attempt), { ...COOKIE_OPTIONS, maxAge: OAUTH_MAX_AGE_S });
  redirect(authorizeUrl(cfg, attempt, redirectUri(await headers())));
}

export async function logoutAction(): Promise<void> {
  try {
    const session = await currentAdmin();
    if (session) await endAdminSession(getDb(), session.id);
  } catch (err) {
    // Still sign this browser out; the session itself ends when it expires.
    console.error("[logout] couldn't end the session:", err instanceof Error ? err.message : err);
  }
  (await cookies()).set(SESSION_COOKIE, "", { ...COOKIE_OPTIONS, maxAge: 0 });
  redirect("/login");
}
