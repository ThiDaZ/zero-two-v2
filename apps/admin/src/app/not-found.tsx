import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/components/Page";

export const metadata: Metadata = { title: "Not found" };

export default function NotFound() {
  return (
    <PageHeader
      title="Not found"
      description={
        <>
          Hmm? There&apos;s nothing here, Darling. <Link href="/users">Back to members</Link>
        </>
      }
    />
  );
}
