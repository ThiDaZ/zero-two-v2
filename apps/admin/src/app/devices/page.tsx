import type { Metadata } from "next";
import { listAdminSessions, type AdminSession } from "@zt/core";
import { getDb } from "@zt/db";
import { adminAccess, requireRole } from "@/server/guard";
import { DevicesView } from "./DevicesView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Devices" };

export default async function DevicesPage() {
  const me = await requireRole("owner"); // outside the try below, so the redirect isn't swallowed
  let sessions: AdminSession[] = [];
  let error: string | null = null;
  try {
    sessions = await listAdminSessions(getDb(), adminAccess());
  } catch (err) {
    console.error("[admin] listAdminSessions", err);
    error = "Could not load your devices. Try again in a minute.";
  }
  return <DevicesView sessions={sessions} currentId={me.id} error={error} />;
}
