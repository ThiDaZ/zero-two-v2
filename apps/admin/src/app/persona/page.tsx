import { BUILT_IN_PERSONA, buildPrompt, CHARACTER_NAME, SAFETY_EXAMPLES } from "@zt/ai";
import { getPersonaOverview } from "@zt/core";
import { STAGES } from "@zt/core/relationship";
import { getDb } from "@zt/db";
import type { Metadata } from "next";
import { requireRole } from "@/server/guard";
import { PersonaView } from "./PersonaView";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { title: "Persona" };

export default async function PersonaPage() {
  await requireRole("owner");
  const overview = await getPersonaOverview(getDb());
  const preview = buildPrompt({
    speakerName: "ExampleUser",
    stage: STAGES[2]!,
    score: 25,
    facts: ["Has a cat named Mochi"],
    history: [],
    message: "hey zero two, what are you doing?",
    persona: overview.live?.content,
  });

  return <PersonaView name={CHARACTER_NAME} preview={preview} overview={overview} builtIn={BUILT_IN_PERSONA} safetyExamples={SAFETY_EXAMPLES} />;
}
