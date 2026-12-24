import type { Metadata } from "next";
import { listLore, type LoreRow } from "@zt/core";
import { getDb } from "@zt/db";
import { requireRole } from "@/server/guard";
import { LoreView } from "./LoreView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Lore" };

export default async function LorePage() {
  await requireRole("owner"); // outside the try below, so the redirect isn't swallowed
  let rows: LoreRow[] = [];
  let error: string | null = null;
  try {
    rows = await listLore(getDb());
  } catch (err) {
    console.error("[admin] listLore", err);
    error = "Could not load lore. Run pnpm db:migrate (migration 0004), then pnpm lore:seed.";
  }
  return <LoreView rows={rows} error={error} />;
}
