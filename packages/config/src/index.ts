import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

/** Walk up from `start` until a directory containing pnpm-workspace.yaml is found. */
function findRepoRoot(start: string): string | undefined {
  let dir = resolve(start);
  while (true) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return undefined;
    dir = parent;
  }
}

let loaded = false;

/** Load the single root .env once (Node's built-in loader; existing vars win). */
export function loadEnv(): void {
  if (loaded) return;
  loaded = true;
  const root = findRepoRoot(process.cwd());
  const file = root ? join(root, ".env") : undefined;
  if (file && existsSync(file)) process.loadEnvFile(file);
}

/** Read a required env var or throw a clear error. */
export function requireEnv(name: string): string {
  loadEnv();
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Missing env var ${name}. Copy .env.example to .env and fill it in.`);
  return value;
}

export function optionalEnv(name: string, fallback = ""): string {
  loadEnv();
  return process.env[name]?.trim() || fallback;
}

/** Comma-separated list → trimmed, non-empty values. */
export function listEnv(name: string): string[] {
  return optionalEnv(name)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
