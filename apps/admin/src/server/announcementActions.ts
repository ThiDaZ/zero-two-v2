"use server";

import { revalidatePath } from "next/cache";
import {
  RELEASE_NOTES_MODES,
  cancelAnnouncement,
  createAnnouncement,
  getDeliveries,
  sendDraft,
  setAnnounceChannel,
  setReleaseNotesMode,
  validateAnnouncement,
  type DeliveryRow,
  type ReleaseNotesMode,
} from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_EXPIRED, hasRole } from "./guard";
import { wakeBot } from "./wakeBot";

export type AnnounceResult = { ok: true; id?: number } | { ok: false; error: string };

const SNOWFLAKE = /^\d{5,25}$/;

const validId = (id: unknown): id is number => Number.isInteger(id) && (id as number) > 0;

/**
 * Validated again here, whatever the form did. The bot picks it up within ~15s of its send time.
 * `replacesDraftId`: the form was editing a release-notes draft; that draft is discarded.
 */
export async function createAnnouncementAction(raw: unknown, replacesDraftId?: number | null): Promise<AnnounceResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  const v = validateAnnouncement(raw);
  if (!v.ok) return v;
  const db = getDb();
  if (replacesDraftId != null) {
    if (!validId(replacesDraftId)) return { ok: false, error: "Invalid draft" };
    // Discard first: if it was sent meanwhile, don't post a second copy.
    if (!(await cancelAnnouncement(db, replacesDraftId))) return { ok: false, error: "That draft was already sent or discarded. Refresh the page." };
  }
  const id = await createAnnouncement(db, v.value);
  wakeBot();
  revalidatePath("/announcements");
  return { ok: true, id };
}

export async function cancelAnnouncementAction(id: number): Promise<AnnounceResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Invalid announcement" };
  const ok = await cancelAnnouncement(getDb(), id);
  revalidatePath("/announcements");
  return ok ? { ok: true } : { ok: false, error: "It has already started sending." };
}

export async function sendDraftAction(id: number): Promise<AnnounceResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  if (!validId(id)) return { ok: false, error: "Invalid announcement" };
  const ok = await sendDraft(getDb(), id);
  if (ok) wakeBot();
  revalidatePath("/announcements");
  return ok ? { ok: true } : { ok: false, error: "That draft was already sent or discarded." };
}

export async function setReleaseNotesModeAction(mode: ReleaseNotesMode): Promise<AnnounceResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  if (!RELEASE_NOTES_MODES.includes(mode)) return { ok: false, error: "Invalid option" };
  await setReleaseNotesMode(getDb(), mode);
  revalidatePath("/announcements");
  return { ok: true };
}

export async function getDeliveriesAction(id: number): Promise<{ ok: true; rows: DeliveryRow[] } | { ok: false; error: string }> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Invalid announcement" };
  return { ok: true, rows: await getDeliveries(getDb(), id) };
}

export async function setAnnounceChannelAction(guildId: string, channelId: string | null): Promise<AnnounceResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  if (typeof guildId !== "string" || !SNOWFLAKE.test(guildId)) return { ok: false, error: "Invalid server id" };
  if (channelId !== null && (typeof channelId !== "string" || !SNOWFLAKE.test(channelId))) return { ok: false, error: "Invalid channel" };
  const res = await setAnnounceChannel(getDb(), guildId, channelId);
  if (res.ok) {
    revalidatePath(`/servers/${guildId}`);
    revalidatePath("/announcements");
  }
  return res;
}
