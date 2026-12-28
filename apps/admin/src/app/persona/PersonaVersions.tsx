"use client";

import { App, Button, Popconfirm } from "antd";
import { useTransition } from "react";
import type { PersonaOverview } from "@zt/core";
import type { PersonaContent } from "@zt/core/persona";
import { HelpTip } from "@/components/HelpTip";
import { Section } from "@/components/Page";
import { Time } from "@/components/Time";
import { restorePersonaAction } from "@/server/personaActions";
import styles from "./PersonaVersions.module.css";

/** Everything that was live before, newest first, ending with the persona in the code. */
export function PersonaVersions({
  overview,
  builtIn,
  onEdit,
  onRestored,
}: {
  overview: PersonaOverview;
  builtIn: PersonaContent;
  onEdit: (content: PersonaContent, name: string) => void;
  onRestored: (content: PersonaContent) => void;
}) {
  const { message } = App.useApp();
  const [pending, startTransition] = useTransition();
  const liveId = overview.live?.versionId ?? null;
  const rows = [
    ...overview.versions.map((v) => ({ id: v.id as number | null, name: `Version ${v.id}`, note: v.note, at: v.createdAt as Date | null, content: v.content })),
    { id: null, name: "Built-in", note: "The original persona from the code.", at: null, content: builtIn },
  ];

  const restore = (r: (typeof rows)[number]) =>
    startTransition(async () => {
      const res = await restorePersonaAction(r.id);
      if (!res.ok) return void message.error(res.error);
      message.success(`${r.name} is live again. The bot picks it up within 30 seconds.`);
      onRestored(r.content);
    });

  return (
    <Section
      title={
        <>
          Versions
          <HelpTip
            label="Versions"
            title="Every persona you published. Restore makes one live right away, without a new check, because it passed when it was published. Copy to editor only loads the text so you can change it."
          />
        </>
      }
    >
      <ul className={styles.list}>
        {rows.map((r) => (
          <li key={r.id ?? "built-in"}>
            <div className={styles.info}>
              <span className={styles.name}>
                {r.name}
                {r.id === liveId && <span className={styles.live}>Live</span>}
                {r.at && (
                  <span className={styles.at}>
                    <Time value={r.at} />
                  </span>
                )}
              </span>
              {r.note && <span className={styles.note}>{r.note}</span>}
            </div>
            <div className={styles.actions}>
              <Button size="small" onClick={() => onEdit(r.content, r.name)}>
                Copy to editor
              </Button>
              {r.id !== liveId && (
                <Popconfirm title={`Make ${r.name} live?`} description="Everyone who talks to her gets it, in every server and in DMs." okText="Restore" onConfirm={() => restore(r)}>
                  <Button size="small" loading={pending}>
                    Restore
                  </Button>
                </Popconfirm>
              )}
            </div>
          </li>
        ))}
      </ul>
    </Section>
  );
}
