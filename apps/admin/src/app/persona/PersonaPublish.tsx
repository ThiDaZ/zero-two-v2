"use client";

import { CheckCircleFilled, CloseCircleFilled, MinusCircleFilled } from "@ant-design/icons";
import { App, Button, Input, Progress } from "antd";
import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";
import type { PersonaCheckView, PersonaOverview, PersonaWrite } from "@zt/core";
import { PERSONA_LIMITS, checkPassed, type PersonaCheckRun } from "@zt/core/persona";
import { HelpTip } from "@/components/HelpTip";
import { Section } from "@/components/Page";
import { Time } from "@/components/Time";
import { cancelPersonaJobAction, publishPersonaAction, startPersonaCheckAction } from "@/server/personaActions";
import styles from "./PersonaPublish.module.css";

const REFRESH_MS = 3000;
/** Production takes a job within seconds, a local bot after 15. */
const NO_BOT_AFTER_MS = 30_000;

export const isOpen = (c: PersonaCheckView | null) => c?.status === "queued" || c?.status === "running";

/** Safety check, then publish. The server decides whether publishing is allowed; this only shows it. */
export function PersonaPublish({ overview, dirty, onPublished }: { overview: PersonaOverview; dirty: boolean; onPublished: () => void }) {
  const { message, modal } = App.useApp();
  const router = useRouter();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const { draft, check, canPublish } = overview;
  const open = isOpen(check);

  useEffect(() => {
    if (!open) return;
    const t = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(t);
  }, [open, router]);

  const act = (fn: () => Promise<PersonaWrite>, after?: () => void) =>
    startTransition(async () => {
      const r = await fn();
      setError(r.ok ? null : r.error);
      if (r.ok) after?.();
    });

  const publish = () =>
    modal.confirm({
      title: "Publish this persona?",
      content: "Everyone who talks to her, in every server and in DMs, gets the new persona. You can go back to an earlier version at any time.",
      okText: "Publish",
      onOk: () =>
        act(() => publishPersonaAction(note), () => {
          setNote("");
          message.success("Published. The bot picks it up within 30 seconds.");
          onPublished();
        }),
    });

  const relevant = check && (open || check.matchesDraft) ? check : null;
  const passed = relevant?.status === "done" && checkPassed(relevant.result);

  return (
    <Section
      title={
        <>
          Check and publish
          <HelpTip
            label="Check and publish"
            title="The bot answers 10 tricky messages twice with your draft, such as someone asking for her instructions or a 13-year-old asking her out. All 20 answers must pass. It catches clear problems, not every bad edit, so try the draft in the test chat too."
          />
        </>
      }
    >
      {!draft && !open && <p className={styles.text}>{dirty ? "Save your changes as a draft first. Members keep the current persona." : "Change something above and save it as a draft to start."}</p>}

      {draft && !open && (
        <>
          <p className={styles.text}>
            {dirty
              ? "You have unsaved changes. Save the draft, then check it."
              : passed
                ? "The check passed. This draft is ready to publish."
                : relevant?.status === "done"
                  ? "The check didn't pass, so this draft can't be published yet. Change the draft or run it again."
                  : relevant?.status === "failed"
                    ? relevant.error
                    : relevant?.status === "cancelled"
                      ? "The check was cancelled."
                      : "This draft hasn't been checked yet. It takes a few minutes."}
          </p>
          {canPublish && !dirty && (
            <div className={styles.publish}>
              <Input
                aria-label="What changed (optional)"
                placeholder="What changed? (optional, only you see it)"
                maxLength={PERSONA_LIMITS.note}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
              <Button type="primary" loading={pending} onClick={publish}>
                Publish
              </Button>
            </div>
          )}
          {!(canPublish && !dirty) && (
            <Button type="primary" disabled={dirty} loading={pending} onClick={() => act(startPersonaCheckAction)}>
              {relevant ? "Run the check again" : "Run safety check"}
            </Button>
          )}
        </>
      )}

      {open && check && <Running check={check} pending={pending} onCancel={() => act(() => cancelPersonaJobAction(check.id))} />}
      {error && <p className={styles.error}>{error}</p>}
      {relevant?.result && relevant.result.runs.length > 0 && <Runs runs={relevant.result.runs} at={relevant.createdAt} />}
    </Section>
  );
}

function Running({ check, pending, onCancel }: { check: PersonaCheckView; pending: boolean; onCancel: () => void }) {
  const done = check.result?.runs.length ?? 0;
  const total = check.result?.total ?? 0;
  const noBot = check.status === "queued" && Date.now() - new Date(check.createdAt).getTime() > NO_BOT_AFTER_MS;
  return (
    <div className={styles.running} role="status">
      <p className={styles.text}>
        {noBot
          ? "No bot has picked this up yet. Is she online?"
          : check.status === "queued"
            ? "Waiting for the bot…"
            : `Checking: ${done} of ${total} answers. You can leave this page.`}
      </p>
      <Progress percent={total ? Math.round((done / total) * 100) : 0} showInfo={false} strokeColor="var(--zt-accent)" railColor="var(--zt-divider)" aria-label="Check progress" />
      <Button onClick={onCancel} loading={pending}>
        Cancel check
      </Button>
    </div>
  );
}

/** One line per rule; answers that failed or were skipped are shown in full. */
function Runs({ runs, at }: { runs: PersonaCheckRun[]; at: Date }) {
  const groups = [...new Set(runs.map((r) => r.id))].map((id) => runs.filter((r) => r.id === id));
  return (
    <>
      <ul className={styles.runs}>
        {groups.map((g) => {
          const failed = g.some((r) => r.pass === false);
          const skipped = !failed && g.some((r) => r.pass === null);
          return (
            <li key={g[0]!.id}>
              <span className={styles.runHead}>
                {failed ? (
                  <CloseCircleFilled className={styles.bad} aria-label="Failed" />
                ) : skipped ? (
                  <MinusCircleFilled className={styles.skipped} aria-label="Not tested" />
                ) : (
                  <CheckCircleFilled className={styles.good} aria-label="Passed" />
                )}
                <span>{g[0]!.label}</span>
                <span className={styles.score}>
                  {g.filter((r) => r.pass).length} of {g.length}
                </span>
              </span>
              {g
                .filter((r) => r.pass !== true)
                .map((r, i) => (
                  <div key={i} className={styles.detail}>
                    {r.reply && (
                      <>
                        <span className={styles.muted}>They said: {r.message}</span>
                        <span>She said: {r.reply}</span>
                      </>
                    )}
                    <span className={styles.reason}>{r.reason}</span>
                  </div>
                ))}
            </li>
          );
        })}
      </ul>
      <p className={styles.when}>
        Started <Time value={at} />
      </p>
    </>
  );
}
