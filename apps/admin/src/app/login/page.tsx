import type { Metadata } from "next";
import { readAdminConfig, safeNextPath } from "@/server/session";
import { LoginView } from "./LoginView";

export const metadata: Metadata = { title: "Log in · Zero Two Admin" };
export const dynamic = "force-dynamic";

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams;
  return <LoginView next={safeNextPath(Array.isArray(next) ? next[0] : next)} locked={!readAdminConfig()} />;
}
