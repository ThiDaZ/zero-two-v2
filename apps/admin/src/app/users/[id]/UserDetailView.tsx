"use client";

import { ArrowLeftOutlined, DeleteOutlined } from "@ant-design/icons";
import { App, Button, Checkbox, Empty, Popconfirm, Slider, Switch, Typography } from "antd";
import Link from "next/link";
import { useEffect, useRef, useState, useTransition } from "react";
import { AFFECTION_MAX, AFFECTION_MIN, STAGES, stageFor, type StageId } from "@zt/core/relationship";
import { AffectionBar, STAGE_COLORS, StageTag, signed } from "@/components/Affection";
import { HelpTip } from "@/components/HelpTip";
import { MemberAvatar } from "@/components/MemberAvatar";
import { PageHeader, Section } from "@/components/Page";
import { Time } from "@/components/Time";
import { formatDay, formatTime } from "@/lib/format";
import { deleteFactAction, forgetUserAction, setAffectionAction, setMinorAction, type ActionResult } from "@/server/actions";
import type { UserDetail } from "@/server/queries";
import styles from "./UserDetailView.module.css";

const SHORT: Record<StageId, string> = { hate: "Hate", stranger: "Stranger", friendly: "Friendly", close: "Close", darling: "Darling" };
const marks = Object.fromEntries(
  STAGES.map((s) => [s.min, { label: <span className={styles.mark}>{SHORT[s.id]}</span> }]),
);

export function UserDetailView({ detail }: { detail: UserDetail }) {
  const { user, facts, messages, events, mentions } = detail;
  const name = user.displayName ?? user.username;
  const { message, modal } = App.useApp();
  const [pending, startTransition] = useTransition();
  const [score, setScore] = useState(user.affection);

  const run = (fn: () => Promise<ActionResult>, success: string) =>
    startTransition(async () => {
      const res = await fn();
      if (res.ok) message.success(success);
      else message.error(res.error);
    });

  const confirmScore = () => {
    const from = stageFor(user.affection);
    const to = stageFor(score);
    modal.confirm({
      title: "Change affection?",
      content: `${signed(user.affection)} (${from.label}) → ${signed(score)} (${to.label}). This is logged in the history.`,
      okText: "Change",
      onOk: () => run(() => setAffectionAction(user.id, score), "Affection updated"),
    });
  };

  const confirmForget = () => {
    let reset = false;
    modal.confirm({
      title: `Forget ${name}?`,
      content: (
        <div className={styles.confirm}>
          <p>Deletes all chat history, remembered facts, her feelings and “talked about” logs for this member. The under-18 protection stays. This cannot be undone.</p>
          <Checkbox onChange={(e) => (reset = e.target.checked)}>Also reset affection to 0</Checkbox>
        </div>
      ),
      okText: "Forget",
      okButtonProps: { danger: true },
      onOk: () => run(() => forgetUserAction(user.id, reset), "Memory wiped"),
    });
  };

  const confirmMinor = (on: boolean) => {
    if (on) return run(() => setMinorAction(user.id, true), "Protection on. It applies from her next reply.");
    modal.confirm({
      title: "Turn off the under-18 protection?",
      content: `Only do this if you're sure ${name} is an adult. She may flirt with them again from her next reply. It turns back on if they say they're under 18.`,
      okText: "Turn off",
      okButtonProps: { danger: true },
      onOk: () => run(() => setMinorAction(user.id, false), "Protection off. It applies from her next reply."),
    });
  };

  const memories = [...facts].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "impression" ? -1 : 1));
  const impressions = facts.filter((f) => f.kind === "impression").length;

  return (
    <>
      <Link href="/users" className={styles.back}>
        <ArrowLeftOutlined /> Members
      </Link>

      <PageHeader
        title={
          <span className={styles.titleRow}>
            <MemberAvatar name={name} score={user.affection} size={44} />
            {name}
          </span>
        }
        meta={
          <>
            <span>@{user.username}</span>
            <Typography.Text copyable={{ text: user.id }} className={styles.id}>
              ID {user.id}
            </Typography.Text>
          </>
        }
      />

      <dl className={styles.stats}>
        <div>
          <dt>Stage</dt>
          <dd>
            <StageTag score={user.affection} />
          </dd>
        </div>
        <div className={styles.statAffection}>
          <dt>Affection</dt>
          <dd>
            <AffectionBar score={user.affection} fluid />
          </dd>
        </div>
        <div>
          <dt>Messages</dt>
          <dd className={styles.num}>{user.messageCount}</dd>
        </div>
        <div>
          <dt>First seen</dt>
          <dd>
            <Time value={user.createdAt} />
          </dd>
        </div>
        <div>
          <dt>Last active</dt>
          <dd>
            <Time value={user.lastInteractionAt} />
          </dd>
        </div>
      </dl>

      <div className={styles.grid}>
        <div className={styles.main}>
          <Section
            title={
              <>
                What she remembers
                <HelpTip
                  label="What she remembers"
                  title="The name after each one is where it was said. She only uses it there: nothing from a DM or another server comes up. Only the affection score is shared everywhere."
                />
              </>
            }
            extra={facts.length ? `${facts.length - impressions} facts · ${impressions} feelings` : undefined}
          >
            {memories.length === 0 ? (
              <p className={styles.empty}>Nothing yet. Facts and her feelings show up here as they chat.</p>
            ) : (
              <ul className={styles.memories}>
                {memories.map((f) => (
                  <li key={f.id} className={styles.memory}>
                    <span className={f.kind === "impression" ? styles.kindFeeling : styles.kindFact}>
                      {f.kind === "impression" ? "Feeling" : "Fact"}
                    </span>
                    <span className={f.kind === "impression" ? styles.feeling : undefined}>
                      {f.content} <span className={styles.place}>{f.place}</span>
                    </span>
                    <Popconfirm
                      title="Delete this memory?"
                      okText="Delete"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => run(() => deleteFactAction(user.id, f.id), "Memory deleted")}
                    >
                      <Button
                        type="text"
                        size="small"
                        icon={<DeleteOutlined />}
                        aria-label="Delete memory"
                        className={styles.rowAction}
                      />
                    </Popconfirm>
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section
            title={
              <>
                Conversation
                <HelpTip
                  label="Conversation"
                  title="Messages are deleted after 90 days. The newest 15 in each server and in DMs always stay, because she reads those when she replies. What she remembers isn't affected."
                />
              </>
            }
            extra={messages.length ? `Last ${messages.length} messages` : undefined}
            flush
          >
            <Conversation messages={messages} name={name} />
          </Section>
        </div>

        <aside className={styles.side}>
          <Section title="Adjust affection">
            <div className={styles.adjust}>
              <span className={styles.adjustValue}>
                <span className={styles.bigNum}>{signed(score)}</span>
                <StageTag score={score} />
              </span>
              {score !== user.affection && <span className={styles.was}>was {signed(user.affection)}</span>}
            </div>
            <Slider
              min={AFFECTION_MIN}
              max={AFFECTION_MAX}
              value={score}
              onChange={setScore}
              marks={marks}
              included={false}
              tooltip={{ open: false }}
              styles={{ handle: { color: STAGE_COLORS[stageFor(score).id] } }}
              className={styles.slider}
            />
            <div className={styles.adjustActions}>
              <Button onClick={() => setScore(user.affection)} disabled={score === user.affection}>
                Reset
              </Button>
              <Button type="primary" disabled={score === user.affection} loading={pending} onClick={confirmScore}>
                Save
              </Button>
            </div>
          </Section>

          <Section
            title={
              <>
                Under 18
                <HelpTip
                  label="Under 18"
                  title="Turns on by itself when they say they're under 18, and stays on, even after /forget. She never flirts with them, the top stages become Good friend and Best friend, and she shares no details about them with other members."
                />
              </>
            }
          >
            <div className={styles.minor}>
              <span>
                {user.minorAt ? (
                  <>
                    Protected, set <Time value={user.minorAt} />
                  </>
                ) : (
                  "They haven’t said so"
                )}
              </span>
              <Switch checked={!!user.minorAt} loading={pending} onChange={confirmMinor} aria-label="Under-18 protection" />
            </div>
          </Section>

          <Section title="History" extra={events.length ? `${events.length}` : undefined} flush>
            {events.length === 0 ? (
              <p className={`${styles.empty} ${styles.pad}`}>No changes yet.</p>
            ) : (
              <ol className={styles.history}>
                {events.slice(0, 30).map((e) => (
                  <li key={e.id}>
                    <span className={`${styles.delta} ${e.delta > 0 ? styles.up : styles.down}`}>{signed(e.delta)}</span>
                    <span className={styles.after}>→ {signed(e.scoreAfter)}</span>
                    <span className={styles.reason}>{e.reason ?? "—"}</span>
                    <span className={styles.when}>
                      <Time value={e.createdAt} />
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Section>

          <Section title="Talked about" flush>
            {mentions.length === 0 ? (
              <p className={`${styles.empty} ${styles.pad}`}>No one has asked about them, and they haven’t asked about anyone.</p>
            ) : (
              <ul className={styles.mentions}>
                {mentions.map((m) => (
                  <li key={m.id}>
                    <div className={styles.mentionHead}>
                      {m.direction === "asked_about_them" ? (
                        <span>
                          <Link href={`/users/${m.otherUserId}`}>{m.otherName}</Link> asked about them
                        </span>
                      ) : (
                        <span>
                          Asked about <Link href={`/users/${m.otherUserId}`}>{m.otherName}</Link>
                        </span>
                      )}
                      <span className={styles.when}>
                        <Time value={m.createdAt} />
                      </span>
                    </div>
                    <p className={styles.snippet}>“{m.snippet}”</p>
                    {m.direction === "asked_about_them" && (
                      <span className={m.toldAt ? styles.told : styles.pending}>
                        {m.toldAt ? "She told them" : "Not told yet"}
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Section>

          <Section title="Forget member" tone="danger">
            <p className={styles.dangerText}>Wipe everything she remembers about {name}. Affection can be kept.</p>
            <Button danger onClick={confirmForget}>
              Forget {name}…
            </Button>
          </Section>
        </aside>
      </div>
    </>
  );
}

function Conversation({ messages, name }: { messages: UserDetail["messages"]; name: string }) {
  const box = useRef<HTMLDivElement>(null);
  // Start at the newest message.
  useEffect(() => {
    if (box.current) box.current.scrollTop = box.current.scrollHeight;
  }, [messages.length]);

  if (messages.length === 0) {
    return <Empty description="No messages yet" image={Empty.PRESENTED_IMAGE_SIMPLE} className={styles.pad} />;
  }

  let lastDay = "";
  let lastRole = "";
  let lastPlace = "";
  return (
    <div ref={box} className={styles.chat}>
      {messages.map((m) => {
        const day = formatDay(m.createdAt);
        const newDay = day !== lastDay;
        const newPlace = m.place !== lastPlace;
        const showName = newDay || newPlace || m.role !== lastRole;
        lastDay = day;
        lastRole = m.role;
        lastPlace = m.place;
        const mine = m.role === "assistant";
        return (
          <div key={m.id}>
            {newDay && (
              <div className={styles.day} suppressHydrationWarning>
                {day}
              </div>
            )}
            <div className={`${styles.msg} ${mine ? styles.her : styles.them}`}>
              {showName && <span className={styles.sender}>{mine ? "Zero Two" : name}{newPlace || newDay ? ` · ${m.place}` : ""}</span>}
              <div className={styles.bubble}>{m.content}</div>
              <time className={styles.time} dateTime={new Date(m.createdAt).toISOString()} suppressHydrationWarning>
                {formatTime(m.createdAt)}
              </time>
            </div>
          </div>
        );
      })}
    </div>
  );
}
