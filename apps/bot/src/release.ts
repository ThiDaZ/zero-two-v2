import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createReleaseAnnouncement, getReleaseNotesMode, releaseAnnouncement } from "@zt/core";
import { getDb } from "@zt/db";

/** The monorepo root (where pnpm-workspace.yaml lives), from this file upwards. */
export function findRepoRoot(from = dirname(fileURLToPath(import.meta.url))): string | null {
  for (let dir = from; ; dir = dirname(dir)) {
    if (existsSync(join(dir, "pnpm-workspace.yaml"))) return dir;
    if (dirname(dir) === dir) return null;
  }
}

export type ReleaseInfo = { ok: true; version: string; changelog: string } | { ok: false; error: string };

/** The running version (root package.json) and CHANGELOG.md next to it. */
export function readRelease(root = findRepoRoot()): ReleaseInfo {
  if (!root) return { ok: false, error: "repo root not found" };
  let version: unknown;
  try {
    version = (JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as { version?: unknown }).version;
  } catch (err) {
    return { ok: false, error: `package.json: ${err instanceof Error ? err.message : String(err)}` };
  }
  if (typeof version !== "string" || !version) return { ok: false, error: 'no "version" in the root package.json' };
  const file = join(root, "CHANGELOG.md");
  if (!existsSync(file)) return { ok: false, error: "no CHANGELOG.md" };
  return { ok: true, version, changelog: readFileSync(file, "utf8") };
}

/**
 * On startup: if this version has a CHANGELOG entry and was never announced, save it
 * as a draft (or schedule it, in "post" mode). Restarts of the same version do nothing.
 * Never throws: release notes must not keep her from starting.
 */
export async function announceRelease(): Promise<void> {
  try {
    const info = readRelease();
    if (!info.ok) return void console.warn(`[release] skipped: ${info.error}`);
    const db = getDb();
    const mode = await getReleaseNotesMode(db);
    if (mode === "off") return;
    const ann = releaseAnnouncement(info.changelog, info.version);
    if (!ann.ok) return void console.warn(`[release] v${info.version}: ${ann.error}`);
    const res = await createReleaseAnnouncement(db, ann.value, mode);
    if (res.created) {
      console.log(
        res.status === "draft"
          ? `[release] v${ann.value.version}: draft saved. Send it from the admin's Announcements page.`
          : `[release] v${ann.value.version}: posting release notes`,
      );
    }
  } catch (err) {
    console.error("[release] failed:", err instanceof Error ? err.message : err);
  }
}
