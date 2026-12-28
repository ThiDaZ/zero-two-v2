"use client";

import { DeleteOutlined, PlusOutlined } from "@ant-design/icons";
import { Button, Input, Select } from "antd";
import { PERSONA_LIMITS, type PersonaContent, type PersonaExample } from "@zt/core/persona";
import { STAGES } from "@zt/core/relationship";
import { HelpTip } from "@/components/HelpTip";
import styles from "./PersonaEditor.module.css";

const STAGE_OPTIONS = STAGES.map((s) => ({ value: s.id as string, label: s.label }));
const stageLabel = (id: string) => STAGES.find((s) => s.id === id)?.label ?? id;

/** The editable text. Rules and safety aren't here: they live in the code. */
export function PersonaEditor({
  value,
  onChange,
  safetyExamples,
}: {
  value: PersonaContent;
  onChange: (next: PersonaContent) => void;
  safetyExamples: PersonaExample[];
}) {
  const setExample = (i: number, patch: Partial<PersonaExample>) =>
    onChange({ ...value, examples: value.examples.map((e, j) => (j === i ? { ...e, ...patch } : e)) });

  return (
    <div className={styles.editor}>
      <TextField
        id="persona-identity"
        label="Who she is"
        tip="Her background, looks, likes and dislikes, written to her as “you”. For example: “You love sweets and anything with honey.” One idea per line works best."
        value={value.identity}
        max={PERSONA_LIMITS.identity}
        onChange={(identity) => onChange({ ...value, identity })}
      />
      <TextField
        id="persona-voice"
        label="How she talks"
        tip="Her tone, habits and message length. For example: “Short, punchy lines with a smirk.” The relationship stage still decides how warm she is with each person."
        value={value.voice}
        max={PERSONA_LIMITS.voice}
        onChange={(voice) => onChange({ ...value, voice })}
      />

      <div>
        <div className={styles.labelRow}>
          <span className={styles.label}>
            Example chats
            <HelpTip
              label="Example chats"
              title="Short sample exchanges she copies the style of. They shape her voice more than any description. The stage says how close the person is to her in that example."
            />
          </span>
          <span className={styles.count}>
            {value.examples.length} of {PERSONA_LIMITS.examples}
          </span>
        </div>
        <p className={styles.hint}>Write your own lines. Don't copy dialogue from the anime or manga.</p>
        <ol className={styles.examples}>
          {value.examples.map((e, i) => (
            <li key={i} className={styles.example}>
              <div className={styles.exampleHead}>
                <Select
                  aria-label={`Example ${i + 1}: relationship stage`}
                  size="small"
                  className={styles.stage}
                  options={STAGE_OPTIONS}
                  value={e.stage}
                  onChange={(stage) => setExample(i, { stage })}
                />
                <Button
                  type="text"
                  size="small"
                  icon={<DeleteOutlined />}
                  aria-label={`Remove example ${i + 1}`}
                  disabled={value.examples.length <= PERSONA_LIMITS.minExamples}
                  onClick={() => onChange({ ...value, examples: value.examples.filter((_, j) => j !== i) })}
                />
              </div>
              <Input
                aria-label={`Example ${i + 1}: what they say`}
                placeholder="They say…"
                maxLength={PERSONA_LIMITS.exampleText}
                value={e.user}
                onChange={(ev) => setExample(i, { user: ev.target.value })}
              />
              <Input.TextArea
                aria-label={`Example ${i + 1}: what she answers`}
                placeholder="She answers…"
                autoSize={{ minRows: 1, maxRows: 5 }}
                maxLength={PERSONA_LIMITS.exampleText}
                value={e.reply}
                onChange={(ev) => setExample(i, { reply: ev.target.value })}
              />
            </li>
          ))}
        </ol>
        <Button
          icon={<PlusOutlined />}
          disabled={value.examples.length >= PERSONA_LIMITS.examples}
          onClick={() => onChange({ ...value, examples: [...value.examples, { stage: "stranger", user: "", reply: "" }] })}
        >
          Add example
        </Button>
      </div>

      <div>
        <span className={styles.label}>
          Always included
          <HelpTip
            label="Always included"
            title="These two examples and her safety rules are part of the code, so no edit here can remove them. You can read the rules in the prompt preview at the bottom of this page."
          />
        </span>
        <ul className={styles.locked}>
          {safetyExamples.map((e) => (
            <li key={e.user}>
              <span className={styles.lockedStage}>{stageLabel(e.stage)}</span>
              <span>{e.user}</span>
              <span className={styles.lockedReply}>{e.reply}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function TextField(p: { id: string; label: string; tip: string; value: string; max: number; onChange: (v: string) => void }) {
  return (
    <div>
      <div className={styles.labelRow}>
        <span className={styles.label}>
          <label htmlFor={p.id}>{p.label}</label>
          <HelpTip label={p.label} title={p.tip} />
        </span>
        <span className={styles.count}>
          {p.value.length} / {p.max}
        </span>
      </div>
      <Input.TextArea id={p.id} autoSize={{ minRows: 5, maxRows: 18 }} maxLength={p.max} value={p.value} onChange={(e) => p.onChange(e.target.value)} />
    </div>
  );
}
