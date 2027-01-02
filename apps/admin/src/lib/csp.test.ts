import { describe, expect, it } from "vitest";
import { contentSecurityPolicy } from "./csp";

describe("contentSecurityPolicy", () => {
  const scripts = (csp: string) => csp.split("; ").find((d) => d.startsWith("script-src"))!;

  it("runs only scripts with this request's nonce", () => {
    expect(scripts(contentSecurityPolicy("abc"))).toBe("script-src 'self' 'nonce-abc' 'strict-dynamic'");
  });
  it("allows eval in development only", () => {
    expect(scripts(contentSecurityPolicy("abc", true))).toContain("'unsafe-eval'");
  });
  it("can't be framed", () => expect(contentSecurityPolicy("abc")).toContain("frame-ancestors 'none'"));
});
