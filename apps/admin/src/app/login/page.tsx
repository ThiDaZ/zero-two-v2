import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { currentAdmin } from "@/server/guard";
import { readAuthConfig, safeNextPath } from "@/server/session";
import { LoginView } from "./LoginView";

export const metadata: Metadata = { title: "Sign in" };
export const dynamic = "force-dynamic";

const ERRORS: Record<string, string> = {
  denied: "This Discord account doesn't have access.",
  cancelled: "Discord login was cancelled.",
  expired: "That login attempt expired. Try again.",
  failed: "Couldn't sign you in. Try again in a minute.",
  unavailable: "Can't reach the database right now. Try again in a minute.",
};

type Param = string | string[] | undefined;
const first = (p: Param) => (Array.isArray(p) ? p[0] : p);

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: Param; error?: Param }> }) {
  const params = await searchParams;
  const next = safeNextPath(first(params.next));
  // Database down: show the page anyway, it says so when you try.
  if (await currentAdmin().catch(() => null)) redirect(next);
  const { discord, password } = readAuthConfig();
  return <LoginView next={next} discord={!!discord} password={!!password} error={ERRORS[first(params.error) ?? ""]} />;
}
