import { NextResponse, type NextRequest } from "next/server";
import { looksLikeSessionToken } from "@zt/core/admin-session";
import { contentSecurityPolicy } from "@/lib/csp";
import { SESSION_COOKIE } from "@/server/session";

/** Next reads the nonce from the request's policy; the layout reads x-nonce for its own script. */
function pass(request: NextRequest, nonce: string, csp: string): NextResponse {
  const headers = new Headers(request.headers);
  headers.set("x-nonce", nonce);
  headers.set("Content-Security-Policy", csp);
  return NextResponse.next({ request: { headers } });
}

export function proxy(request: NextRequest): NextResponse {
  const nonce = crypto.randomUUID();
  const csp = contentSecurityPolicy(nonce, process.env.NODE_ENV === "development");
  const response = route(request, () => pass(request, nonce, csp));
  response.headers.set("Content-Security-Policy", csp);
  return response;
}

/**
 * Optimistic check on every request: no session cookie, off to /login. It doesn't look
 * the session up; pages and server actions do (server/guard.ts), so a made-up cookie
 * only gets as far as their redirect.
 */
function route(request: NextRequest, next: () => NextResponse): NextResponse {
  const { pathname, search } = request.nextUrl;
  // Signing in happens without a session: the page, and Discord sending you back.
  if (pathname === "/login" || pathname === "/api/auth/discord/callback") return next();
  if (looksLikeSessionToken(request.cookies.get(SESSION_COOKIE)?.value)) return next();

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
