import { existsSync } from "node:fs";
import type { NextConfig } from "next";

// One .env for the whole monorepo (Next only reads apps/admin/.env by default).
const rootEnv = new URL("../../.env", import.meta.url);
if (existsSync(rootEnv)) process.loadEnvFile(rootEnv);

const nextConfig: NextConfig = {
  // Workspace packages ship TypeScript source.
  transpilePackages: ["@zt/ai", "@zt/core", "@zt/db", "@zt/config"],
  serverExternalPackages: ["postgres"],
};

export default nextConfig;
