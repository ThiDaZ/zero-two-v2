import type { Metadata } from "next";
import { requireRole } from "@/server/guard";
import { listUsers, type UserRow } from "@/server/queries";
import { UsersTable } from "./UsersTable";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Members" };

export default async function UsersPage() {
  await requireRole("owner"); // outside the try below, so the redirect isn't swallowed
  let rows: UserRow[] = [];
  let error: string | null = null;
  try {
    rows = await listUsers();
  } catch (err) {
    console.error("[admin] listUsers", err);
    error = "Could not load members. Check DATABASE_URL and that migrations have run (pnpm db:migrate).";
  }
  return <UsersTable rows={rows} error={error} />;
}
