"use client";

import { CopyOutlined } from "@ant-design/icons";
import { App, Button } from "antd";
import { useState } from "react";
import { AFFECTION_MAX, AFFECTION_MIN, STAGES } from "@zt/core/relationship";
import { STAGE_COLORS, signed } from "@/components/Affection";
import { PageHeader, Section } from "@/components/Page";
import styles from "./PersonaView.module.css";

const SPAN = AFFECTION_MAX - AFFECTION_MIN + 1;
const ranges = STAGES.map((s, i) => {
  const max = i + 1 < STAGES.length ? STAGES[i + 1]!.min - 1 : AFFECTION_MAX;
  return { ...s, max, width: ((max - s.min + 1) / SPAN) * 100 };
});

export function PersonaView({ name, preview }: { name: string; preview: string }) {
  const { message } = App.useApp();
  const [open, setOpen] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(preview);
    message.success("Prompt copied");
  };

  return (
    <>
      <PageHeader
        title="Persona"
        description={`How ${name} treats people at each stage of the relationship.`}
        meta={
          <>
            <span>
              Persona: <code className={styles.path}>packages/ai/src/persona/zero-two.ts</code>
            </span>
            <span>
              Stages: <code className={styles.path}>packages/core/src/relationship.ts</code>
            </span>
          </>
        }
      />

      <Section title="Relationship stages" extra={`Score ${AFFECTION_MIN} to +${AFFECTION_MAX}`}>
        <div className={styles.scale} role="img" aria-label="Stage ranges on the affection scale">
          {ranges.map((s) => (
            <span key={s.id} className={styles.segment} style={{ width: `${s.width}%`, background: STAGE_COLORS[s.id] }} />
          ))}
        </div>
        <div className={styles.ticks} aria-hidden="true">
          {[-100, -50, 0, 50, 100].map((t) => (
            <span key={t} style={{ left: `${((t - AFFECTION_MIN) / (SPAN - 1)) * 100}%` }}>
              {signed(t)}
            </span>
          ))}
        </div>

        <ol className={styles.stages}>
          {[...ranges].reverse().map((s) => (
            <li key={s.id}>
              <span className={styles.stageName}>
                <span className={styles.dot} style={{ background: STAGE_COLORS[s.id] }} />
                {s.label}
              </span>
              <span className={styles.range}>
                {signed(s.min)} to {signed(s.max)}
              </span>
              <span className={styles.tone}>{s.tone}</span>
            </li>
          ))}
        </ol>
      </Section>

      <div className={styles.gap} />

      <Section
        title="Prompt preview"
        extra={
          <span className={styles.previewActions}>
            <span>Example user at Friendly</span>
            <Button size="small" icon={<CopyOutlined />} onClick={copy}>
              Copy
            </Button>
          </span>
        }
        flush
      >
        <div className={`${styles.prompt} ${open ? styles.open : ""}`}>
          <pre>{preview}</pre>
          {!open && <div className={styles.fade} />}
        </div>
        <div className={styles.toggle}>
          <Button type="link" onClick={() => setOpen((v) => !v)}>
            {open ? "Collapse" : `Show full prompt (${preview.split("\n").length} lines)`}
          </Button>
        </div>
      </Section>
    </>
  );
}
