/**
 * Announcements: maintenance notices, version updates, general notices.
 * Pure (no DB): shared by the admin form (validation + preview) and the bot (formatting).
 */

export const ANNOUNCEMENT_KINDS = ["maintenance", "update", "notice"] as const;
export type AnnouncementKind = (typeof ANNOUNCEMENT_KINDS)[number];

export const ANNOUNCEMENT_KIND_INFO: Record<AnnouncementKind, { label: string; emoji: string; description: string }> = {
  maintenance: { label: "Maintenance", emoji: "🛠️", description: "Downtime for an update. Can post “back online” once the new version is running." },
  update: { label: "Update", emoji: "✨", description: "A new version and what's new in it." },
  notice: { label: "Notice", emoji: "📢", description: "Anything else worth telling every server." },
};

export const ANNOUNCEMENT_LIMITS = { title: 100, body: 1600, backMessage: 400, version: 32, maxScheduleDays: 30 } as const;

export const DEFAULT_BACK_MESSAGE = "I'm back, Darling. Did you miss me? The update is done; everything's working again.";

/** Discord's hard limit for one message. */
export const DISCORD_MESSAGE_MAX = 2000;

export interface AnnouncementInput {
  kind: AnnouncementKind;
  title: string;
  body: string;
  version: string | null;
  /** null = send now. */
  sendAt: Date | null;
  backOnline: boolean;
  backMessage: string | null;
}

export type AnnouncementValidation = { ok: true; value: AnnouncementInput } | { ok: false; error: string };

const VERSION = /^v?\d+(?:\.\d+){0,3}(?:[-+][0-9A-Za-z.-]+)?$/;

const text = (v: unknown) => (typeof v === "string" ? v.replace(/\r\n/g, "\n").trim() : "");

export function validateAnnouncement(raw: unknown, now = new Date()): AnnouncementValidation {
  const r = (raw ?? {}) as Record<string, unknown>;
  const kind = ANNOUNCEMENT_KINDS.includes(r.kind as AnnouncementKind) ? (r.kind as AnnouncementKind) : null;
  if (!kind) return { ok: false, error: "Pick a type." };

  const title = text(r.title);
  if (!title) return { ok: false, error: "Add a title." };
  if (title.length > ANNOUNCEMENT_LIMITS.title) return { ok: false, error: `Title: at most ${ANNOUNCEMENT_LIMITS.title} characters.` };
  if (title.includes("\n")) return { ok: false, error: "Title must be one line." };

  const body = text(r.body);
  if (!body) return { ok: false, error: "Write the message." };
  if (body.length > ANNOUNCEMENT_LIMITS.body) return { ok: false, error: `Message: at most ${ANNOUNCEMENT_LIMITS.body} characters.` };

  let version: string | null = null;
  if (kind === "update") {
    version = text(r.version) || null;
    if (!version) return { ok: false, error: "Add the version, e.g. 2.3.0." };
    if (version.length > ANNOUNCEMENT_LIMITS.version || !VERSION.test(version)) return { ok: false, error: "Version looks like 2.3.0 (or v2.3.0)." };
  }

  const backOnline = kind === "maintenance" && r.backOnline === true;
  let backMessage: string | null = null;
  if (backOnline) {
    backMessage = text(r.backMessage) || DEFAULT_BACK_MESSAGE;
    if (backMessage.length > ANNOUNCEMENT_LIMITS.backMessage) {
      return { ok: false, error: `“Back online” message: at most ${ANNOUNCEMENT_LIMITS.backMessage} characters.` };
    }
  }

  let sendAt: Date | null = null;
  if (r.sendAt !== null && r.sendAt !== undefined && r.sendAt !== "") {
    const d = new Date(r.sendAt as string);
    if (Number.isNaN(d.getTime())) return { ok: false, error: "Pick a valid time." };
    if (d.getTime() < now.getTime() - 60_000) return { ok: false, error: "That time is in the past. Pick a later one, or send now." };
    if (d.getTime() > now.getTime() + ANNOUNCEMENT_LIMITS.maxScheduleDays * 86_400_000) {
      return { ok: false, error: `Schedule at most ${ANNOUNCEMENT_LIMITS.maxScheduleDays} days ahead.` };
    }
    sendAt = d;
  }

  return { ok: true, value: { kind, title, body, version, sendAt, backOnline, backMessage } };
}

/** The Discord message for an announcement (Discord markdown; `-#` is small grey text). */
export function formatAnnouncement(a: Pick<AnnouncementInput, "kind" | "title" | "body" | "version" | "backOnline">): string {
  const { emoji } = ANNOUNCEMENT_KIND_INFO[a.kind];
  const head =
    a.kind === "update" && a.version
      ? `${emoji} **Update v${a.version.replace(/^v/, "")}: ${a.title}**`
      : a.kind === "maintenance"
        ? `${emoji} **Maintenance: ${a.title}**`
        : `${emoji} **${a.title}**`;
  const foot = a.kind === "maintenance" ? (a.backOnline ? "\n\n-# I'll post here when I'm back." : "\n\n-# I'll be back soon.") : "";
  return `${head}\n${a.body}${foot}`.slice(0, DISCORD_MESSAGE_MAX);
}

export function formatBackOnline(backMessage: string | null): string {
  return `✅ **Back online**\n${backMessage || DEFAULT_BACK_MESSAGE}`.slice(0, DISCORD_MESSAGE_MAX);
}
