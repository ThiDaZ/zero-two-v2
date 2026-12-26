"use client";

import { Button, Input, Select } from "antd";
import { useEffect, useRef, useState } from "react";
import { PERSONA_LIMITS, type PersonaContent } from "@zt/core/persona";
import { STAGES, type StageId } from "@zt/core/relationship";
import { signed } from "@/components/Affection";
import { HelpTip } from "@/components/HelpTip";
import { Section } from "@/components/Page";
import { cancelPersonaJobAction, pollPersonaChatAction, sendPersonaChatAction } from "@/server/personaActions";
import styles from "./PersonaChat.module.css";

interface Line {
  role: "user" | "assistant";
  content: string;
  delta?: number;
}

const POLL_MS = 1200;
const GIVE_UP_MS = 90_000;
const STAGE_OPTIONS = STAGES.map((s) => ({ value: s.id, label: s.label }));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Talk to the persona in the editor (saved or not). The bot answers; nothing is remembered. */
export function PersonaChat({ persona }: { persona: PersonaContent }) {
  const [stage, setStage] = useState<StageId>("friendly");
  const [lines, setLines] = useState<Line[]>([]);
  const [text, setText] = useState("");
  const [waiting, setWaiting] = useState<"queued" | "running" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  /** Changes on clear and unmount, so a late answer isn't shown. */
  const run = useRef(0);

  useEffect(() => {
    const current = run;
    return () => void current.current++;
  }, []);
  useEffect(() => {
    box.current?.scrollTo({ top: box.current.scrollHeight });
  }, [lines, waiting]);

  const clear = () => {
    run.current++;
    setLines([]);
    setWaiting(null);
    setError(null);
  };

  const send = async () => {
    const message = text.trim();
    if (!message || waiting) return;
    const mine = ++run.current;
    const stale = () => run.current !== mine;
    const history = lines.map(({ role, content }) => ({ role, content }));
    setError(null);
    setWaiting("queued");
    setLines((l) => [...l, { role: "user", content: message }]);
    setText("");
    const fail = (why: string) => {
      setError(why);
      setWaiting(null);
      setLines((l) => l.slice(0, -1)); // so it can be sent again
      setText(message);
    };
    try {
      const sent = await sendPersonaChatAction(persona, { stage, message, history });
      if (stale()) return;
      if (!sent.ok) return fail(sent.error);
      const until = Date.now() + GIVE_UP_MS;
      while (Date.now() < until) {
        await sleep(POLL_MS);
        const r = await pollPersonaChatAction(sent.id);
        if (stale()) return;
        if (r.state === "failed") return fail(r.error);
        if (r.state === "done") {
          setWaiting(null);
          return setLines((l) => [...l, { role: "assistant", content: r.result.reply, delta: r.result.delta }]);
        }
        setWaiting(r.state);
      }
      await cancelPersonaJobAction(sent.id);
      if (!stale()) fail("No answer from the bot. Is she online?");
    } catch {
      if (!stale()) fail("Couldn't reach the server. Try again.");
    }
  };

  return (
    <Section
      title={
        <>
          Test chat
          <HelpTip
            label="Test chat"
            title="Talk to the persona in the editor, even before saving. The bot must be online. Nothing here is remembered, no member sees it, and it doesn't change anyone's affection."
          />
        </>
      }
      extra={
        <Button size="small" type="text" onClick={clear} disabled={!lines.length}>
          Clear
        </Button>
      }
    >
      <div className={styles.stageRow}>
        <span id="chat-stage">Talk to her as</span>
        <Select aria-labelledby="chat-stage" size="small" className={styles.stage} options={STAGE_OPTIONS} value={stage} onChange={setStage} />
        <HelpTip label="Talk to her as" title="How close you are to her in this test. A stranger gets teased; a Darling gets her soft side." />
      </div>

      <div ref={box} className={styles.log} aria-live="polite">
        {!lines.length && <p className={styles.empty}>Say something to see how the persona in the editor answers.</p>}
        {lines.map((l, i) => (
          <div key={i} className={l.role === "user" ? styles.you : styles.her}>
            {l.content}
            {l.delta !== undefined && l.delta !== 0 && <span className={styles.delta}>Affection {signed(l.delta)}</span>}
          </div>
        ))}
        {waiting && <p className={styles.empty}>{waiting === "queued" ? "Waiting for the bot…" : "She's typing…"}</p>}
      </div>

      {error && <p className={styles.error}>{error}</p>}
      <div className={styles.inputRow}>
        <Input
          aria-label="Test message"
          placeholder="e.g. what are you doing today?"
          maxLength={PERSONA_LIMITS.chatMessage}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onPressEnter={() => void send()}
        />
        <Button onClick={() => void send()} loading={!!waiting} disabled={!text.trim()}>
          Send
        </Button>
      </div>
    </Section>
  );
}
