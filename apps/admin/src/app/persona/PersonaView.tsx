"use client";

import { CopyOutlined } from "@ant-design/icons";
import { App, Button, Popconfirm } from "antd";
import { useEffect, useState, useTransition } from "react";
import type { PersonaOverview } from "@zt/core";
import { samePersona, validatePersona, type PersonaContent, type PersonaExample } from "@zt/core/persona";
import { AFFECTION_MAX, AFFECTION_MIN, STAGES } from "@zt/core/relationship";
import { STAGE_COLORS, signed } from "@/components/Affection";
import { HelpTip } from "@/components/HelpTip";
import { PageHeader, Section } from "@/components/Page";
import { Time } from "@/components/Time";
import { discardPersonaDraftAction, savePersonaDraftAction } from "@/server/personaActions";
import { PersonaChat } from "./PersonaChat";
import { PersonaEditor } from "./PersonaEditor";
import { PersonaPublish } from "./PersonaPublish";
import { PersonaVersions } from "./PersonaVersions";
import styles from "./PersonaView.module.css";

const SPAN = AFFECTION_MAX - AFFECTION_MIN + 1;
const ranges = STAGES.map((s, i) => {
  const max = i + 1 < STAGES.length ? STAGES[i + 1]!.min - 1 : AFFECTION_MAX;
  return { ...s, max, width: ((max - s.min + 1) / SPAN) * 100 };
});

export function PersonaView({
  name,
  preview,
  overview,
  builtIn,
  safetyExamples,
}: {
  name: string;
  preview: string;
  overview: PersonaOverview;
  builtIn: PersonaContent;
  safetyExamples: PersonaExample[];
}) {
  const { message } = App.useApp();
  const { draft, live } = overview;
  const liveContent = live?.content ?? builtIn;
  const saved = draft?.content ?? liveContent;
  const [content, setContent] = useState(saved);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = !samePersona(content, saved);
  const valid = validatePersona(content); // the server checks again

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const save = () =>
    startTransition(async () => {
      if (!valid.ok) return;
      const r = await savePersonaDraftAction(valid.value);
      setSaveError(r.ok ? null : r.error);
      if (!r.ok) return;
      setContent(valid.value);
      message.success("Draft saved. Members still get the current persona.");
    });
  const discard = () =>
    startTransition(async () => {
      const r = draft ? await discardPersonaDraftAction() : ({ ok: true } as const);
      setSaveError(r.ok ? null : r.error);
      if (r.ok) setContent(liveContent);
    });
  const [open, setOpen] = useState(false);

  const copy = async () => {
    await navigator.clipboard.writeText(preview);
    message.success("Prompt copied");
  };

  return (
    <>
      <PageHeader
        title="Persona"
        description={`Who ${name} is and how she talks. Edit a draft, try it, check it, then publish.`}
        meta={
          <>
            <span>Live: {live ? `Version ${live.versionId}` : "Built-in"}</span>
            {draft && (
              <span>
                Draft saved <Time value={draft.updatedAt} />
              </span>
            )}
          </>
        }
      />

      <div className={styles.columns}>
        <Section
          title={
            <>
              Persona
              <HelpTip
                label="Persona"
                title="Her personality, for every server. Her safety rules, memory and relationship meter aren't part of it and can't be changed here."
              />
            </>
          }
          extra={dirty ? "Unsaved changes" : draft ? "Draft" : "Same as live"}
        >
          <PersonaEditor value={content} onChange={setContent} safetyExamples={safetyExamples} />
          <div className={styles.saveBar}>
            {(saveError || (dirty && !valid.ok)) && <p className={styles.saveError}>{valid.ok ? saveError : valid.error}</p>}
            <div className={styles.saveButtons}>
              {(draft || dirty) && (
                <Popconfirm title="Discard your changes?" description="The editor goes back to the live persona." okText="Discard" onConfirm={discard}>
                  <Button disabled={pending}>Discard</Button>
                </Popconfirm>
              )}
              <Button type="primary" onClick={save} loading={pending} disabled={!dirty || !valid.ok}>
                Save draft
              </Button>
            </div>
          </div>
        </Section>

        <div className={styles.side}>
          <PersonaChat persona={content} />
          <PersonaPublish overview={overview} dirty={dirty} onPublished={() => setSaveError(null)} />
          <PersonaVersions
            overview={overview}
            builtIn={builtIn}
            onEdit={(c, from) => {
              setContent(c);
              message.info(`${from} is in the editor. Save it as a draft to keep it.`);
            }}
            onRestored={(c) => {
              if (!draft && !dirty) setContent(c);
            }}
          />
        </div>
      </div>

      <div className={styles.gap} />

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
            <span>The live persona, with an example user at Friendly</span>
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
