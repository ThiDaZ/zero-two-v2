"use server";

import { revalidatePath } from "next/cache";
import { cancelAnnouncement, createAnnouncement, getDeliveries, setAnnounceChannel, validateAnnouncement, type DeliveryRow } from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_EXPIRED, isAdmin } from "./guard";

export type AnnounceResult = { ok: true; id?: number } | { ok: false; error: string };

const SNOWFLAKE = /^\d{5,25}$/;

/** Validated again here, whatever the form did. The bot picks it up within ~15s of its send time. */
export async function createAnnouncementAction(raw: unknown): Promise<AnnounceResult> {
  if (!(await isAdmin())) return { ok: false, error: SESSION_EXPIRED };
  const v = validateAnnouncement(raw);
  if (!v.ok) return v;
  const id = await createAnnouncement(getDb(), v.value);
  revalidatePath("/announcements");
  return { ok: true, id };
}

export async function cancelAnnouncementAction(id: number): Promise<AnnounceResult> {
  if (!(await isAdmin())) return { ok: false, error: SESSION_EXPIRED };
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Invalid announcement" };
  const ok = await cancelAnnouncement(getDb(), id);
  revalidatePath("/announcements");
  return ok ? { ok: true } : { ok: false, error: "It has already started sending." };
}

export async function getDeliveriesAction(id: number): Promise<{ ok: true; rows: DeliveryRow[] } | { ok: false; error: string }> {
  if (!(await isAdmin())) return { ok: false, error: SESSION_EXPIRED };
  if (!Number.isInteger(id) || id <= 0) return { ok: false, error: "Invalid announcement" };
  return { ok: true, rows: await getDeliveries(getDb(), id) };
}

export async function setAnnounceChannelAction(guildId: string, channelId: string | null): Promise<AnnounceResult> {
  if (!(await isAdmin())) return { ok: false, error: SESSION_EXPIRED };
  if (typeof guildId !== "string" || !SNOWFLAKE.test(guildId)) return { ok: false, error: "Invalid server id" };
  if (channelId !== null && (typeof channelId !== "string" || !SNOWFLAKE.test(channelId))) return { ok: false, error: "Invalid channel" };
  const res = await setAnnounceChannel(getDb(), guildId, channelId);
  if (res.ok) {
    revalidatePath(`/servers/${guildId}`);
    revalidatePath("/announcements");
  }
  return res;
}
