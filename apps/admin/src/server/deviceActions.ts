"use server";

import { revalidatePath } from "next/cache";
import { endAdminSession, endOtherAdminSessions } from "@zt/core";
import { getDb } from "@zt/db";
import { SESSION_EXPIRED, currentAdmin, hasRole } from "./guard";

export type DeviceResult = { ok: true } | { ok: false; error: string };

export async function endDeviceAction(id: unknown): Promise<DeviceResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  if (typeof id !== "number" || !Number.isInteger(id) || id <= 0 || id > 2_147_483_647) return { ok: false, error: "Unknown device." };
  return end(() => endAdminSession(getDb(), id));
}

export async function endOtherDevicesAction(): Promise<DeviceResult> {
  if (!(await hasRole("owner"))) return { ok: false, error: SESSION_EXPIRED };
  return end(async () => {
    const me = await currentAdmin();
    if (me) await endOtherAdminSessions(getDb(), me.id);
  });
}

async function end(run: () => Promise<void>): Promise<DeviceResult> {
  try {
    await run();
  } catch (err) {
    console.error("[admin] couldn't end a session:", err instanceof Error ? err.message : err);
    return { ok: false, error: "Couldn't log out that device. Try again." };
  }
  revalidatePath("/devices");
  return { ok: true };
}
