"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { loginThrottle } from "./rateLimit";
import {
  SESSION_COOKIE,
  SESSION_MAX_AGE_S,
  checkCredentials,
  createSessionToken,
  readAdminConfig,
  safeNextPath,
} from "./session";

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
  const cfg = readAdminConfig();
  if (!cfg) return { error: "The admin is locked. Set ADMIN_PASSWORD and ADMIN_SESSION_SECRET in the root .env." };

  const username = String(form.get("username") ?? "").trim().slice(0, MAX_FIELD);
  const password = String(form.get("password") ?? "").slice(0, MAX_FIELD);
  if (!username || !password) return { error: "Enter your username and password." };

  const key = await clientKey();
  const waitMs = loginThrottle.retryAfterMs(key);
  if (waitMs > 0) {
    const minutes = Math.ceil(waitMs / 60_000);
    return { error: `Too many wrong tries. Wait ${minutes} minute${minutes === 1 ? "" : "s"} and try again.` };
  }

  if (!checkCredentials(cfg, username, password)) {
    loginThrottle.recordFailure(key);
    await sleep(400 + Math.floor(Math.random() * 300)); // slow down guessing
    return { error: "Wrong username or password." };
  }

  loginThrottle.reset(key);
  (await cookies()).set(SESSION_COOKIE, createSessionToken(cfg), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: SESSION_MAX_AGE_S,
  });
  redirect(safeNextPath(form.get("next")));
}

export async function logoutAction(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}
