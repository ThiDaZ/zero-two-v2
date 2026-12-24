import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cache } from "react";
import { getAdminSession, type AdminAccess, type AdminSession } from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_COOKIE, credentialVersion, readAuthConfig } from "./session";

/**
 * Real auth check, close to the data. proxy.ts only does the fast "optimistic"
 * redirect; every page, query and server action checks the session and role here.
 */
export function adminAccess(): AdminAccess {
  const { discord, password } = readAuthConfig();
  return { ownerDiscordId: discord?.ownerId ?? null, credentialVersion: password && credentialVersion(password) };
}

/** Who's signed in, or null. One database lookup per request. Throws when the database is down. */
export const currentAdmin = cache(async (): Promise<AdminSession | null> => {
  // Read cookies first, always: it marks the route dynamic, so a page can never be
  // prerendered at build time as a permanent redirect.
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  return token ? getAdminSession(getDb(), token, adminAccess()) : null;
});

type Role = AdminSession["role"];

/** For server actions and APIs. False when the database is down: no session, no access. */
export async function hasRole(role: Role): Promise<boolean> {
  try {
    return (await currentAdmin())?.role === role;
  } catch (err) {
    console.error("[auth] couldn't check the session:", err instanceof Error ? err.message : err);
    return false;
  }
}

/** For pages: bounce to the login page when not signed in with this role. */
export async function requireRole(role: Role): Promise<AdminSession> {
  let session: AdminSession | null;
  try {
    session = await currentAdmin();
  } catch (err) {
    console.error("[auth] couldn't check the session:", err instanceof Error ? err.message : err);
    redirect("/login?error=unavailable");
  }
  if (session?.role !== role) redirect("/login");
  return session;
}

export const SESSION_EXPIRED = "Your session expired. Log in again.";
