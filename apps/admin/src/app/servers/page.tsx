import type { Metadata } from "next";
import { getDmsEnabled, listGuilds, type GuildListRow } from "@zt/core";
import { getDb } from "@zt/db";
import { requireRole } from "@/server/guard";
import { BOT_PERMISSION_LABELS, inviteUrl, readClientId } from "@/server/invite";
import { ServersView } from "./ServersView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Servers" };

export default async function ServersPage() {
  await requireRole("owner"); // outside the try below, so the redirect isn't swallowed
  let rows: GuildListRow[] = [];
  let dmsEnabled = true;
  let error: string | null = null;
  try {
    [rows, dmsEnabled] = await Promise.all([listGuilds(getDb()), getDmsEnabled(getDb(), 0)]);
  } catch (err) {
    console.error("[admin] listGuilds", err);
    error = "Could not load servers. Run pnpm db:migrate (migration 0008), then restart the bot so it syncs.";
  }
  const clientId = readClientId();
  return (
    <ServersView
      rows={rows}
      dmsEnabled={dmsEnabled}
      error={error}
      invite={{ url: clientId ? inviteUrl(clientId) : null, permissions: BOT_PERMISSION_LABELS }}
    />
  );
}
