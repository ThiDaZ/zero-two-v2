import type { Metadata } from "next";
import { getDmsEnabled, listGuilds, type GuildListRow } from "@zt/core";
import { getDb } from "@zt/db";
import { requireAdmin } from "@/server/guard";
import { ServersView } from "./ServersView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Servers" };

export default async function ServersPage() {
  await requireAdmin(); // outside the try below, so the redirect isn't swallowed
  let rows: GuildListRow[] = [];
  let dmsEnabled = true;
  let error: string | null = null;
  try {
    [rows, dmsEnabled] = await Promise.all([listGuilds(getDb()), getDmsEnabled(getDb(), 0)]);
  } catch (err) {
    console.error("[admin] listGuilds", err);
    error = "Could not load servers. Run pnpm db:migrate (migration 0008), then restart the bot so it syncs.";
  }
  return <ServersView rows={rows} dmsEnabled={dmsEnabled} error={error} />;
}
