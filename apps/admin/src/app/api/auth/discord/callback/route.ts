import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";
import { signInDiscordAdmin } from "@zt/core";
import { getDb } from "@zt/db";
import { fetchDiscordUser, isSameAttempt, readOAuthAttempt, redirectUri } from "@/server/discordOAuth";
import { COOKIE_OPTIONS, OAUTH_COOKIE, readAuthConfig } from "@/server/session";
import { startSession } from "@/server/startSession";

export const dynamic = "force-dynamic";

/** Discord sends you back here after "Log in with Discord". Ends in the admin, or on /login with a reason. */
export async function GET(request: NextRequest) {
  const jar = await cookies();
  const attempt = readOAuthAttempt(jar.get(OAUTH_COOKIE)?.value);
  jar.set(OAUTH_COOKIE, "", { ...COOKIE_OPTIONS, maxAge: 0 }); // one try per attempt

  const cfg = readAuthConfig().discord;
  const params = request.nextUrl.searchParams;
  if (!cfg || !isSameAttempt(attempt, params.get("state"))) redirect("/login?error=expired");
  const code = params.get("code");
  if (!code) redirect(params.get("error") === "access_denied" ? "/login?error=cancelled" : "/login?error=failed");

  let allowed = false;
  try {
    const account = await fetchDiscordUser(cfg, { code, verifier: attempt.verifier, redirect: redirectUri(request.headers) });
    const user = await signInDiscordAdmin(getDb(), { discordId: account.id, name: account.name, ownerDiscordId: cfg.ownerId });
    if (user) {
      await startSession({ method: "discord", adminUserId: user.id });
      allowed = true;
    }
  } catch (err) {
    console.error("[login] Discord login failed:", err instanceof Error ? err.message : err);
    redirect("/login?error=failed");
  }
  redirect(allowed ? attempt.next : "/login?error=denied");
}
