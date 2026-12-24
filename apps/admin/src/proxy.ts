import { NextResponse, type NextRequest } from "next/server";
import { looksLikeSessionToken } from "@zt/core/admin-session";
import { SESSION_COOKIE } from "@/server/session";

/**
 * Optimistic check on every request: no session cookie, off to /login. It doesn't look
 * the session up; pages and server actions do (server/guard.ts), so a made-up cookie
 * only gets as far as their redirect.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  // Signing in happens without a session: the page, and Discord sending you back.
  if (pathname === "/login" || pathname === "/api/auth/discord/callback") return NextResponse.next();
  if (looksLikeSessionToken(request.cookies.get(SESSION_COOKIE)?.value)) return NextResponse.next();

  // APIs (e.g. the usage SSE stream) get a plain 401: a redirect to the HTML login
  // page would just look like a broken stream to EventSource/fetch.
  if (pathname.startsWith("/api/")) return new NextResponse("Authentication required", { status: 401 });

  if (request.method === "GET" || request.method === "HEAD") {
    const login = new URL("/login", request.url);
    if (pathname !== "/") login.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(login);
  }
  return new NextResponse("Authentication required", { status: 401 });
}

export const config = {
  // Skip Next internals and public images/icons (the login page needs them before sign-in).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|webp|svg|ico)$).*)"],
};
