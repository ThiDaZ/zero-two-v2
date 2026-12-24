import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { getGuildDetail, getGuildName, getServerLimitDetails, type ServerLimitDetails } from "@zt/core";
import { getDb } from "@zt/db";
import { hasRole, requireRole } from "@/server/guard";
import { BOT_PERMISSION_LABELS, inviteUrl, readClientId } from "@/server/invite";
import { ServerDetailView } from "./ServerDetailView";

export const dynamic = "force-dynamic";

const ID = /^\d{5,25}$/;

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  // Server names only for signed-in admins (tab titles are visible on the login redirect).
  if (!ID.test(id) || !(await hasRole("owner"))) return { title: "Server" };
  return { title: (await getGuildName(getDb(), id).catch(() => null)) ?? "Server" };
}

export default async function ServerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("owner");
  const { id } = await params;
  if (!ID.test(id)) notFound();
  const detail = await getGuildDetail(getDb(), id);
  if (!detail) notFound();
  const clientId = readClientId();
  // Only needed to add her back to a server she was removed from (preselects this server).
  const rejoinUrl = detail.guild.leftAt && clientId ? inviteUrl(clientId, detail.guild.id) : null;
  // Live numbers for the Limits card; a failure here shouldn't hide the page.
  let limits: ServerLimitDetails | null = null;
  try {
    limits = await getServerLimitDetails(getDb(), id, detail.guild);
  } catch (err) {
    console.error("[admin] server limits", err);
  }
  return <ServerDetailView detail={detail} limits={limits} rejoin={{ url: rejoinUrl, permissions: BOT_PERMISSION_LABELS }} />;
}
