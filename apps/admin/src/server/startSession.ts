import "server-only";
import { cookies, headers } from "next/headers";
import { SESSION_MAX_MS, createAdminSession, deviceLabel, type AdminLogin } from "@zt/core";
import { getDb } from "@zt/db";
import { COOKIE_OPTIONS, SESSION_COOKIE } from "./session";

/** After a successful login: saves the session and sets its cookie. */
export async function startSession(login: AdminLogin): Promise<void> {
  const device = deviceLabel((await headers()).get("user-agent"));
  const token = await createAdminSession(getDb(), { ...login, device });
  (await cookies()).set(SESSION_COOKIE, token, { ...COOKIE_OPTIONS, maxAge: SESSION_MAX_MS / 1000 });
}
