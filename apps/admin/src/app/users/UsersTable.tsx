"use client";

import { SearchOutlined } from "@ant-design/icons";
import { Alert, Input, Table, type TableColumnsType } from "antd";
import { stageFor } from "@zt/core/relationship";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AffectionBar, STAGE_COLORS, StageTag } from "@/components/Affection";
import { PageHeader } from "@/components/Page";
import { Time } from "@/components/Time";
import type { UserRow } from "@/server/queries";
import styles from "./UsersTable.module.css";

export function MemberAvatar({ name, score, size = 32 }: { name: string; score: number; size?: number }) {
  const color = STAGE_COLORS[stageFor(score).id];
  return (
    <span
      className={styles.avatar}
      style={{ width: size, height: size, fontSize: size * 0.42, color, background: `${color}1f` }}
      aria-hidden="true"
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}

export function UsersTable({ rows, error }: { rows: UserRow[]; error: string | null }) {
  const router = useRouter();
  const [query, setQuery] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => [r.username, r.displayName ?? "", r.id].some((v) => v.toLowerCase().includes(q)));
  }, [rows, query]);

  const columns: TableColumnsType<UserRow> = [
    {
      title: "Member",
      key: "member",
      render: (_, r) => (
        <span className={styles.member}>
          <MemberAvatar name={r.displayName ?? r.username} score={r.affection} />
          <span className={styles.names}>
            <span className={styles.name}>{r.displayName ?? r.username}</span>
            <span className={styles.handle}>@{r.username}</span>
          </span>
        </span>
      ),
    },
    { title: "Stage", key: "stage", width: 140, render: (_, r) => <StageTag score={r.affection} /> },
    {
      title: "Affection",
      dataIndex: "affection",
      width: 200,
      sorter: (a, b) => a.affection - b.affection,
      render: (v: number) => <AffectionBar score={v} width={110} />,
    },
    {
      title: "Messages",
      dataIndex: "messageCount",
      width: 110,
      align: "right",
      sorter: (a, b) => a.messageCount - b.messageCount,
      render: (v: number) => <span className={styles.num}>{v}</span>,
    },
    {
      title: "Memories",
      dataIndex: "facts",
      width: 110,
      align: "right",
      render: (v: number) => <span className={styles.num}>{v}</span>,
    },
    {
      title: "Last active",
      dataIndex: "lastInteractionAt",
      width: 140,
      defaultSortOrder: "descend",
      sorter: (a, b) => new Date(a.lastInteractionAt ?? 0).getTime() - new Date(b.lastInteractionAt ?? 0).getTime(),
      render: (v: Date | null) => (
        <span className={styles.muted}>
          <Time value={v} />
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Members"
        description={`${rows.length} ${rows.length === 1 ? "person has" : "people have"} talked to Zero Two.`}
        actions={
          <Input
            prefix={<SearchOutlined className={styles.muted} />}
            placeholder="Search name, username or ID"
            allowClear
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            className={styles.search}
          />
        }
      />
      {error && <Alert type="error" title={error} style={{ marginBottom: 16 }} />}
      <div className={styles.surface}>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={filtered}
          showSorterTooltip={false}
          scroll={{ x: 860 }}
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          onRow={(r) => ({
            onClick: () => router.push(`/users/${r.id}`),
            onKeyDown: (e) => {
              if (e.key === "Enter") router.push(`/users/${r.id}`);
            },
            tabIndex: 0,
            className: styles.row,
          })}
          locale={{ emptyText: query ? "No members match that search." : "No one has talked to her yet." }}
        />
      </div>
    </>
  );
}
