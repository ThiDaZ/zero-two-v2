import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentAdmin } from "@/server/guard";
import { readAuthConfig, safeNextPath } from "@/server/session";
import { LoginView } from "./LoginView";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const params = await searchParams;
  const next = safeNextPath(Array.isArray(params.next) ? params.next[0] : params.next);
  // Database down: show the form, which says so when you try.
  if (await currentAdmin().catch(() => null)) redirect(next);
  return <LoginView next={next} locked={!readAuthConfig().password} />;
}
