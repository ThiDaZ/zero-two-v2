import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// One .env for the whole monorepo (Next only reads apps/admin/.env by default).
const rootEnv = new URL("../../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@zt/ai", "@zt/core", "@zt/db", "@zt/config"],
  serverExternalPackages: ["postgres"],
  poweredByHeader: false,
  // The Content-Security-Policy changes per request, so it's set in src/proxy.ts.
  headers: async () => [
    {
      source: "/:path*",
      headers: [
        { key: "X-Content-Type-Options", value: "nosniff" },
        { key: "X-Frame-Options", value: "DENY" },
        { key: "Referrer-Policy", value: "same-origin" }, // page addresses contain member ids
        { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
        { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=()" },
      ],
    },
  ],
};

export default nextConfig;
