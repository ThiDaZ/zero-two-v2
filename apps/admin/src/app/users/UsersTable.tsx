"use client";

import { Alert, Input, Table, Typography, type TableColumnsType } from "antd";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { AffectionBar, StageTag } from "@/components/Affection";
import type { UserRow } from "@/server/queries";

const fmt = (d: Date | null) => (d ? new Date(d).toLocaleString() : "—");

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
        <div>
          <Typography.Text strong>{r.displayName ?? r.username}</Typography.Text>
          <br />
          <Typography.Text type="secondary">@{r.username}</Typography.Text>
        </div>
      ),
    },
    { title: "Stage", key: "stage", render: (_, r) => <StageTag score={r.affection} /> },
    {
      title: "Affection",
      dataIndex: "affection",
      sorter: (a, b) => a.affection - b.affection,
      render: (v: number) => <AffectionBar score={v} />,
    },
    { title: "Messages", dataIndex: "messageCount", sorter: (a, b) => a.messageCount - b.messageCount },
    { title: "Memories", dataIndex: "facts" },
    {
      title: "Last active",
      dataIndex: "lastInteractionAt",
      defaultSortOrder: "descend",
      sorter: (a, b) => new Date(a.lastInteractionAt ?? 0).getTime() - new Date(b.lastInteractionAt ?? 0).getTime(),
      render: fmt,
    },
  ];

  return (
    <>
      <Typography.Title level={3}>Members</Typography.Title>
      <Typography.Paragraph type="secondary">
        Everyone who has talked to Zero Two, with her feelings toward them.
      </Typography.Paragraph>
      {error && <Alert type="error" showIcon title={error} style={{ marginBottom: 16 }} />}
      <Input.Search
        placeholder="Search by name, username or ID"
        allowClear
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        style={{ maxWidth: 360, marginBottom: 16 }}
      />
      <Table
        rowKey="id"
        columns={columns}
        dataSource={filtered}
        pagination={{ pageSize: 20, hideOnSinglePage: true }}
        onRow={(r) => ({ onClick: () => router.push(`/users/${r.id}`), style: { cursor: "pointer" } })}
        locale={{ emptyText: "No one has talked to her yet." }}
      />
    </>
  );
}
