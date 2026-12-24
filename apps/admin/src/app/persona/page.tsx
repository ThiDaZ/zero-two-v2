import { buildPrompt, CHARACTER_NAME } from "@zt/ai";
import { STAGES } from "@zt/core/relationship";
import type { Metadata } from "next";
import { requireRole } from "@/server/guard";
import { PersonaView } from "./PersonaView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Persona" };

/** Read-only view of the persona and stage rules. Editing comes later. */
export default async function PersonaPage() {
  await requireRole("owner");
  const preview = buildPrompt({
    speakerName: "ExampleUser",
    stage: STAGES[2]!,
    score: 25,
    facts: ["Has a cat named Mochi"],
    history: [],
    message: "hey zero two, what are you doing?",
  });

  return <PersonaView name={CHARACTER_NAME} preview={preview} />;
}
