import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";
import { authorizeUrl, fetchDiscordUser, isSameAttempt, newOAuthAttempt, readOAuthAttempt, redirectUri } from "./discordOAuth";

const cfg = { clientId: "000000000000000001", clientSecret: "shh", ownerId: "000000000000000042" };
const redirect = "https://admin.test/api/auth/discord/callback";

describe("login attempt", () => {
  it("survives the cookie round trip and only matches its own state", () => {
    const a = newOAuthAttempt("/usage");
    const b = newOAuthAttempt("/usage");
    expect(readOAuthAttempt(JSON.stringify(a))).toEqual(a);
    expect(isSameAttempt(a, a.state)).toBe(true);
    for (const state of [b.state, "", null, a.state.slice(1)]) expect(isSameAttempt(a, state)).toBe(false);
    expect(isSameAttempt(null, a.state)).toBe(false);
  });
  it("rejects missing or broken cookies and unsafe destinations", () => {
    for (const bad of [undefined, "", "x", "null", "{}", '{"state":"a"}', '{"state":"","verifier":""}', '{"state":1,"verifier":2}']) {
      expect(readOAuthAttempt(bad)).toBeNull();
    }
    expect(newOAuthAttempt("https://evil.test").next).toBe("/");
    expect(readOAuthAttempt('{"state":"a","verifier":"b","next":"//evil.test"}')?.next).toBe("/");
  });
});

describe("authorize URL", () => {
  it("asks only for identify and sends the hashed verifier, never the verifier or secret", () => {
    const a = newOAuthAttempt("/");
    const url = new URL(authorizeUrl(cfg, a, redirect));
    expect(url.origin).toBe("https://discord.com");
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      response_type: "code",
      scope: "identify",
      redirect_uri: redirect,
      state: a.state,
      code_challenge: createHash("sha256").update(a.verifier).digest("base64url"),
      code_challenge_method: "S256",
    });
    expect(url.href).not.toContain(a.verifier);
    expect(url.href).not.toContain(cfg.clientSecret);
  });
  it("builds the redirect from the public host: https, except on localhost", () => {
    expect(redirectUri(new Headers({ "x-forwarded-host": "admin.test", host: "internal" }))).toBe(redirect);
    expect(redirectUri(new Headers({ host: "localhost:3100" }))).toBe("http://localhost:3100/api/auth/discord/callback");
    expect(redirectUri(new Headers({ host: "localhost.evil.test" }))).toBe("https://localhost.evil.test/api/auth/discord/callback");
  });
});

describe("fetchDiscordUser", () => {
  const input = { code: "the-code", verifier: "the-verifier", redirect };
  const discord = (token: Response, me?: Response) => vi.fn<typeof fetch>().mockResolvedValueOnce(token).mockResolvedValueOnce(me!);
  const token = () => Response.json({ access_token: "the-token" });

  it("sends the code with the verifier and returns the account", async () => {
    const fetcher = discord(token(), Response.json({ id: "000000000000000042", username: "daniel", global_name: "Daniel" }));
    expect(await fetchDiscordUser(cfg, input, fetcher)).toEqual({ id: "000000000000000042", name: "Daniel" });
    const body = fetcher.mock.calls[0]![1]!.body as URLSearchParams;
    expect(Object.fromEntries(body)).toEqual({ grant_type: "authorization_code", code: "the-code", redirect_uri: redirect, code_verifier: "the-verifier" });
    expect(new Headers(fetcher.mock.calls[1]![1]!.headers).get("authorization")).toBe("Bearer the-token");
  });
  it("throws without leaking the response when Discord refuses or answers nonsense", async () => {
    await expect(fetchDiscordUser(cfg, input, discord(new Response("the-code is bad", { status: 400 })))).rejects.toThrow(/^Discord token: HTTP 400$/);
    await expect(fetchDiscordUser(cfg, input, discord(Response.json({})))).rejects.toThrow("no access token");
    await expect(fetchDiscordUser(cfg, input, discord(token(), Response.json({ id: 42 })))).rejects.toThrow("no ID");
  });
});
