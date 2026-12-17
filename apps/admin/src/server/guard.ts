import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, readAdminConfig, verifySessionToken } from "./session";

/**
 * Real auth check, close to the data. proxy.ts only does the fast "optimistic"
 * redirect; every query and server action checks again here.
 */
export async function isAdmin(): Promise<boolean> {
  // Read cookies first, always: it marks the route dynamic, so a page can never be
  // prerendered at build time as a permanent redirect.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  const cfg = readAdminConfig();
  return !!cfg && verifySessionToken(cfg, token);
}

/** For server components / queries: bounce to the login page when not signed in. */
export async function requireAdmin(): Promise<void> {
  if (!(await isAdmin())) redirect("/login");
}

export const SESSION_EXPIRED = "Your session expired. Log in again.";
