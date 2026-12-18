"use client";

import { Alert, App, Switch, Table, type TableColumnsType } from "antd";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { GuildListRow } from "@zt/core";
import { REPLY_MODE_INFO } from "@zt/core/reply-rules";
import { PageHeader, Section } from "@/components/Page";
import { ServerIcon } from "@/components/ServerIcon";
import { Time } from "@/components/Time";
import { setDmsEnabledAction } from "@/server/guildActions";
import styles from "./Servers.module.css";

const int = new Intl.NumberFormat("en-US");

export function ServersView({ rows, dmsEnabled, error }: { rows: GuildListRow[]; dmsEnabled: boolean; error: string | null }) {
  const router = useRouter();
  const active = rows.filter((r) => !r.leftAt).length;

  const columns: TableColumnsType<GuildListRow> = [
    {
      title: "Server",
      key: "server",
      render: (_, r) => (
        <span className={styles.server}>
          <ServerIcon id={r.id} icon={r.icon} name={r.name} />
          <span className={styles.names}>
            <span className={styles.name}>
              {r.name}
              {r.leftAt && <span className={styles.left}>Removed</span>}
            </span>
            <span className={styles.sub}>{r.memberCount !== null ? `${int.format(r.memberCount)} members` : "—"}</span>
          </span>
        </span>
      ),
    },
    {
      title: "Replies",
      key: "mode",
      width: 230,
      render: (_, r) => (
        <span className={styles.mode} data-mode={r.replyMode}>
          <i className={styles.modeDot} aria-hidden />
          {REPLY_MODE_INFO[r.replyMode].label}
          {REPLY_MODE_INFO[r.replyMode].needsChannels && (
            <span className={styles.sub}>
              {" "}
              · {r.chatChannelCount} channel{r.chatChannelCount === 1 ? "" : "s"}
            </span>
          )}
        </span>
      ),
    },
    {
      title: "She knows",
      dataIndex: "knownMembers",
      width: 110,
      align: "right",
      sorter: (a, b) => a.knownMembers - b.knownMembers,
      render: (n: number) => <span className={styles.num}>{int.format(n)}</span>,
    },
    {
      title: "Messages, 7d",
      dataIndex: "messages7d",
      width: 130,
      align: "right",
      sorter: (a, b) => a.messages7d - b.messages7d,
      render: (n: number) => <span className={n ? styles.num : `${styles.num} ${styles.muted}`}>{int.format(n)}</span>,
    },
    {
      title: "Last message",
      dataIndex: "lastMessageAt",
      width: 140,
      render: (d: Date | null) => <Time value={d} />,
    },
  ];

  return (
    <>
      <PageHeader
        title="Servers"
        description={`Where Zero Two lives and when she replies. In ${active} server${active === 1 ? "" : "s"}${
          rows.length > active ? `, removed from ${rows.length - active}` : ""
        }. Changes reach the bot within 30 seconds.`}
      />
      {error && <Alert type="error" title={error} style={{ marginBottom: 16 }} />}

      <div className={styles.surface}>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={rows}
          pagination={false}
          scroll={{ x: 760 }}
          rowClassName={(r) => `${styles.row} ${r.leftAt ? (styles.removed ?? "") : ""}`}
          onRow={(r) => ({
            onClick: () => router.push(`/servers/${r.id}`),
            onKeyDown: (e) => {
              if (e.key === "Enter") router.push(`/servers/${r.id}`);
            },
            tabIndex: 0,
            "aria-label": `Open ${r.name}`,
          })}
          locale={{ emptyText: "No servers yet. Start the bot so it can sync the servers it's in." }}
        />
      </div>

      <div className={styles.spaced}>
        <Section title="Direct messages">
          <DmSwitch initial={dmsEnabled} />
        </Section>
      </div>
    </>
  );
}

function DmSwitch({ initial }: { initial: boolean }) {
  const { message } = App.useApp();
  const [on, setOn] = useState(initial);
  const [pending, startTransition] = useTransition();
  return (
    <label className={styles.dm}>
      <Switch
        checked={on}
        loading={pending}
        onChange={(v) =>
          startTransition(async () => {
            const res = await setDmsEnabledAction(v);
            if (res.ok) {
              setOn(v);
              message.success(v ? "DMs on" : "DMs off");
            } else message.error(res.error);
          })
        }
      />
      <span>
        <strong>Reply to DMs</strong>
        <span className={styles.sub}>
          {on
            ? "She answers every direct message. Memories and relationship are shared with servers; other members are never discussed in DMs."
            : "She ignores direct messages. Slash commands still work."}
        </span>
      </span>
    </label>
  );
}
