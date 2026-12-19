import type { Metadata } from "next";
import { announcementReach, listAnnouncements, type AnnouncementListRow } from "@zt/core";
import { getDb } from "@zt/db";
import { requireAdmin } from "@/server/guard";
import { AnnouncementsView } from "./AnnouncementsView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  await requireAdmin(); // outside the try below, so the redirect isn't swallowed
  let rows: AnnouncementListRow[] = [];
  let reach = { withChannel: 0, withoutChannel: 0 };
  let error: string | null = null;
  try {
    [rows, reach] = await Promise.all([listAnnouncements(getDb()), announcementReach(getDb())]);
  } catch (err) {
    console.error("[admin] announcements", err);
    error = "Could not load announcements. Run pnpm db:migrate (migration 0010).";
  }
  return <AnnouncementsView rows={rows} reach={reach} error={error} />;
}
