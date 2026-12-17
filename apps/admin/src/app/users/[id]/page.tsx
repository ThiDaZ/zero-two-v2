import { notFound } from "next/navigation";
import { requireAdmin } from "@/server/guard";
import { getUserDetail } from "@/server/queries";
import { UserDetailView } from "./UserDetailView";

export const dynamic = "force-dynamic";

export default async function UserPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  if (!/^\d{5,25}$/.test(id)) notFound();
  const detail = await getUserDetail(id);
  if (!detail) notFound();
  return <UserDetailView detail={detail} />;
}
