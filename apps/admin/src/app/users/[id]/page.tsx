import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { hasRole, requireRole } from "@/server/guard";
import { getUserDetail, getUserName } from "@/server/queries";
import { UserDetailView } from "./UserDetailView";

export const dynamic = "force-dynamic";

const SNOWFLAKE = /^\d{5,25}$/;

/** Tab shows the member's name. Never reveals it to signed-out visitors. */
export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  if (!SNOWFLAKE.test(id) || !(await hasRole("owner"))) return { title: "Member" };
  const name = await getUserName(id).catch(() => null);
  return { title: name ?? "Member not found" };
}

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("owner");
  const { id } = await params;
  if (!SNOWFLAKE.test(id)) notFound();
  const detail = await getUserDetail(id);
  if (!detail) notFound();
  return <UserDetailView detail={detail} />;
}
