"use server";

import { revalidatePath } from "next/cache";
import { setDmsEnabled, updateGuildSettings } from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_EXPIRED, hasRole } from "./guard";
import { wakeBot } from "./wakeBot";

export type GuildActionResult = { ok: true } | { ok: false; error: string };

const SNOWFLAKE = /^\d{5,25}$/;

/** Validated again here (and against the server's synced channels), whatever the form did. */
export async function saveGuildSettingsAction(guildId: string, raw: unknown): Promise<GuildActionResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  if (typeof guildId !== "string" || !SNOWFLAKE.test(guildId)) return { ok: false, error: "Invalid server id" };
  const res = await updateGuildSettings(getDb(), guildId, raw);
  if (res.ok) {
    wakeBot();
    revalidatePath("/servers");
    revalidatePath(`/servers/${guildId}`);
  }
  return res;
}

export async function setDmsEnabledAction(enabled: boolean): Promise<GuildActionResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  if (typeof enabled !== "boolean") return { ok: false, error: "Invalid value" };
  await setDmsEnabled(getDb(), enabled);
  revalidatePath("/servers");
  return { ok: true };
}
