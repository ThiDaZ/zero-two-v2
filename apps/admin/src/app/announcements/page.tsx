import type { Metadata } from "next";
import { announcementReach, getReleaseNotesMode, listAnnouncements, type AnnouncementListRow, type ReleaseNotesMode } from "@zt/core";
import { getDb } from "@zt/db";
import { requireRole } from "@/server/guard";
import { AnnouncementsView } from "./AnnouncementsView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Announcements" };

export default async function AnnouncementsPage() {
  await requireRole("owner"); // outside the try below, so the redirect isn't swallowed
  let rows: AnnouncementListRow[] = [];
  let reach = { withChannel: 0, withoutChannel: 0 };
  let releaseMode: ReleaseNotesMode = "draft";
  let error: string | null = null;
  try {
    [rows, reach, releaseMode] = await Promise.all([listAnnouncements(getDb()), announcementReach(getDb()), getReleaseNotesMode(getDb())]);
  } catch (err) {
    console.error("[admin] announcements", err);
    error = "Could not load announcements. Run pnpm db:migrate (migrations 0010 and 0011).";
  }
  return <AnnouncementsView rows={rows} reach={reach} releaseMode={releaseMode} error={error} />;
}
