import { NextResponse, type NextRequest } from "next/server";
import { SESSION_COOKIE, readAdminConfig, verifySessionToken } from "@/server/session";

/**
 * Optimistic auth check on every request (cookie only, no DB): signed-out
 * visitors go to /login. Pages and server actions check again (server/guard.ts).
 * With ADMIN_PASSWORD / ADMIN_SESSION_SECRET unset, only the login page (showing
 * a "locked" notice) is reachable.
 */
export function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const cfg = readAdminConfig();
  const signedIn = !!cfg && verifySessionToken(cfg, request.cookies.get(SESSION_COOKIE)?.value);

  if (pathname === "/login") {
    return signedIn ? NextResponse.redirect(new URL("/", request.url)) : NextResponse.next();
  }
  if (signedIn) return NextResponse.next();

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
