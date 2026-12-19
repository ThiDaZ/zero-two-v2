/**
 * Release notes from CHANGELOG.md. Pure: the bot reads the file, this turns the
 * entry for the running version into an "update" announcement.
 *
 * Format (one section per version, newest first):
 *
 *   ## 2.4.0 - She can see images
 *   - Send her a picture and she'll react to it.
 *   <!-- notes for developers here are not posted -->
 */
import { validateAnnouncement, type AnnouncementInput } from "./announcements";

export interface ReleaseEntry {
  version: string;
  title: string | null;
  body: string;
}

const HEADING = /^##\s+\[?v?(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?)\]?\s*(?:[-–—:]\s*(.*))?$/;

export const DEFAULT_RELEASE_TITLE = "What's new";

/** Strip a leading "v" so "v2.4.0" and "2.4.0" are the same version. */
export const normalizeVersion = (v: string) => v.trim().replace(/^v/i, "");

export function parseChangelog(md: string): ReleaseEntry[] {
  const entries: ReleaseEntry[] = [];
  let cur: { version: string; title: string | null; lines: string[] } | null = null;
  const close = () => {
    if (!cur) return;
    const body = cur.lines
      .join("\n")
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim();
    entries.push({ version: cur.version, title: cur.title, body });
  };
  for (const line of md.replace(/\r\n/g, "\n").split("\n")) {
    if (line.startsWith("## ")) {
      close();
      const m = HEADING.exec(line.trim());
      cur = m ? { version: m[1]!, title: m[2]?.trim() || null, lines: [] } : null;
      continue;
    }
    if (line.startsWith("# ")) {
      close();
      cur = null;
      continue;
    }
    cur?.lines.push(line);
  }
  close();
  return entries;
}

export type ReleaseResult = { ok: true; value: AnnouncementInput } | { ok: false; error: string };

/** The announcement for `version`, or why there isn't one. */
export function releaseAnnouncement(md: string, version: string): ReleaseResult {
  const v = normalizeVersion(version);
  const entry = parseChangelog(md).find((e) => e.version === v);
  if (!entry) return { ok: false, error: `CHANGELOG.md has no "## ${v}" section.` };
  if (!entry.body) return { ok: false, error: `The ${v} section in CHANGELOG.md is empty.` };
  const res = validateAnnouncement({
    kind: "update",
    title: entry.title ?? DEFAULT_RELEASE_TITLE,
    body: entry.body,
    version: v,
    sendAt: null,
    backOnline: false,
  });
  return res.ok ? res : { ok: false, error: `CHANGELOG.md ${v}: ${res.error}` };
}
