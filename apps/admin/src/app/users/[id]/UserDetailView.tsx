"use client";

import { ArrowLeftOutlined, DeleteOutlined } from "@ant-design/icons";
import {
  App,
  Button,
  Card,
  Checkbox,
  Col,
  Descriptions,
  Empty,
  List,
  Popconfirm,
  Row,
  Slider,
  Space,
  Table,
  Tag,
  Typography,
} from "antd";
import Link from "next/link";
import { useState, useTransition } from "react";
import { AFFECTION_MAX, AFFECTION_MIN, STAGES, stageFor } from "@zt/core/relationship";
import { AffectionBar, StageTag } from "@/components/Affection";
import { deleteFactAction, forgetUserAction, setAffectionAction, type ActionResult } from "@/server/actions";
import type { UserDetail } from "@/server/queries";

const fmt = (d: Date | null) => (d ? new Date(d).toLocaleString() : "—");
const marks = Object.fromEntries(STAGES.map((s) => [s.min, s.emoji]));

export function UserDetailView({ detail }: { detail: UserDetail }) {
  const { user, facts, messages, events, mentions } = detail;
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
      content: `${user.affection} (${from.label}) → ${score} (${to.label}). This is logged in the history.`,
      okText: "Change",
      onOk: () => run(() => setAffectionAction(user.id, score), "Affection updated"),
    });
  };

  const confirmForget = () => {
    let reset = false;
    modal.confirm({
      title: `Forget ${user.displayName ?? user.username}?`,
      content: (
        <Space orientation="vertical">
          <span>Deletes all chat history, remembered facts, her feelings and "talked about" logs for this member. This cannot be undone.</span>
          <Checkbox onChange={(e) => (reset = e.target.checked)}>Also reset affection to 0</Checkbox>
        </Space>
      ),
      okText: "Forget",
      okButtonProps: { danger: true },
      onOk: () => run(() => forgetUserAction(user.id, reset), "Memory wiped"),
    });
  };

  return (
    <Space orientation="vertical" size="large" style={{ width: "100%" }}>
      <Link href="/users">
        <ArrowLeftOutlined /> Members
      </Link>

      <Card>
        <Descriptions
          title={
            <Space>
              <Typography.Title level={3} style={{ margin: 0 }}>
                {user.displayName ?? user.username}
              </Typography.Title>
              <StageTag score={user.affection} />
            </Space>
          }
          column={{ xs: 1, md: 3 }}
          items={[
            { label: "Username", children: `@${user.username}` },
            { label: "Discord ID", children: <Typography.Text copyable>{user.id}</Typography.Text> },
            { label: "Affection", children: <AffectionBar score={user.affection} width={200} /> },
            { label: "Messages", children: user.messageCount },
            { label: "First seen", children: fmt(user.createdAt) },
            { label: "Last active", children: fmt(user.lastInteractionAt) },
          ]}
        />
      </Card>

      <Row gutter={[16, 16]}>
        <Col xs={24} lg={12}>
          <Card title="Adjust affection">
            <Slider
              min={AFFECTION_MIN}
              max={AFFECTION_MAX}
              value={score}
              onChange={setScore}
              marks={marks}
              tooltip={{ formatter: (v) => `${v} · ${stageFor(v ?? 0).label}` }}
            />
            <Space style={{ marginTop: 16 }}>
              <Typography.Text>
                New: <b>{score}</b> <StageTag score={score} />
              </Typography.Text>
              <Button type="primary" disabled={score === user.affection} loading={pending} onClick={confirmScore}>
                Save
              </Button>
              <Button disabled={score === user.affection} onClick={() => setScore(user.affection)}>
                Undo
              </Button>
            </Space>
          </Card>
        </Col>
        <Col xs={24} lg={12}>
          <Card
            title={`What she remembers (${facts.length})`}
            extra={<Button danger onClick={confirmForget}>Forget member…</Button>}
          >
            <List
              size="small"
              dataSource={[...facts].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "impression" ? -1 : 1))}
              locale={{ emptyText: <Empty description="Nothing yet" image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
              renderItem={(f) => (
                <List.Item
                  actions={[
                    <Popconfirm
                      key="del"
                      title="Delete this memory?"
                      okText="Delete"
                      okButtonProps={{ danger: true }}
                      onConfirm={() => run(() => deleteFactAction(user.id, f.id), "Memory deleted")}
                    >
                      <Button type="text" danger icon={<DeleteOutlined />} aria-label="Delete memory" />
                    </Popconfirm>,
                  ]}
                >
                  <Space align="start">
                    {f.kind === "impression" ? <Tag color="magenta">Her feeling</Tag> : <Tag>Fact</Tag>}
                    <span style={f.kind === "impression" ? { fontStyle: "italic" } : undefined}>{f.content}</span>
                  </Space>
                </List.Item>
              )}
            />
          </Card>
        </Col>
      </Row>

      <Card title="Recent conversation (last 50)">
        {messages.length === 0 ? (
          <Empty description="No messages" image={Empty.PRESENTED_IMAGE_SIMPLE} />
        ) : (
          <Space orientation="vertical" style={{ width: "100%" }}>
            {messages.map((m) => (
              <div key={m.id} style={{ display: "flex", justifyContent: m.role === "user" ? "flex-start" : "flex-end" }}>
                <div
                  style={{
                    maxWidth: "75%",
                    padding: "8px 12px",
                    borderRadius: 10,
                    background: m.role === "user" ? "#f5f5f5" : "#fde7ef",
                  }}
                >
                  <Typography.Text type="secondary" style={{ fontSize: 12 }}>
                    {m.role === "user" ? user.displayName ?? user.username : "Zero Two"} · {fmt(m.createdAt)}
                  </Typography.Text>
                  <div style={{ whiteSpace: "pre-wrap" }}>{m.content}</div>
                </div>
              </div>
            ))}
          </Space>
        )}
      </Card>

      <Card title="Talked about (same server)">
        <Table
          rowKey="id"
          size="small"
          dataSource={mentions}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          locale={{ emptyText: "No one has asked about them, and they haven't asked about anyone." }}
          columns={[
            { title: "When", dataIndex: "createdAt", render: fmt },
            {
              title: "Who",
              key: "who",
              render: (_, m) =>
                m.direction === "asked_about_them" ? (
                  <span>
                    <Link href={`/users/${m.otherUserId}`}>{m.otherName}</Link> asked about them
                  </span>
                ) : (
                  <span>
                    They asked about <Link href={`/users/${m.otherUserId}`}>{m.otherName}</Link>
                  </span>
                ),
            },
            { title: "Said", dataIndex: "snippet", render: (s: string) => <Typography.Text italic>“{s}”</Typography.Text> },
            {
              title: "Told",
              key: "told",
              render: (_, m) =>
                m.direction === "asked_about_them" ? (
                  m.toldAt ? <Tag color="green">Told {fmt(m.toldAt)}</Tag> : <Tag color="gold">Not told yet</Tag>
                ) : (
                  "—"
                ),
            },
          ]}
        />
      </Card>

      <Card title="Relationship history">
        <Table
          rowKey="id"
          size="small"
          dataSource={events}
          pagination={{ pageSize: 10, hideOnSinglePage: true }}
          columns={[
            { title: "When", dataIndex: "createdAt", render: fmt },
            {
              title: "Change",
              dataIndex: "delta",
              render: (d: number) => <Tag color={d > 0 ? "green" : "red"}>{d > 0 ? `+${d}` : d}</Tag>,
            },
            { title: "Score after", dataIndex: "scoreAfter", render: (s: number) => <AffectionBar score={s} /> },
            { title: "Source", dataIndex: "reason", render: (r: string | null) => <Tag>{r ?? "—"}</Tag> },
          ]}
        />
      </Card>
    </Space>
  );
}
