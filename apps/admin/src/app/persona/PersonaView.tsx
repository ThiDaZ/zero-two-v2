"use client";

import { Card, Table, Typography } from "antd";
import { STAGES } from "@zt/core/relationship";
import { StageTag } from "@/components/Affection";

export function PersonaView({ name, preview }: { name: string; preview: string }) {
  return (
    <>
      <Typography.Title level={3}>{name} persona</Typography.Title>
      <Typography.Paragraph type="secondary">
        Edit in <Typography.Text code>packages/ai/src/persona/zero-two.ts</Typography.Text> and stage rules in{" "}
        <Typography.Text code>packages/core/src/relationship.ts</Typography.Text>.
      </Typography.Paragraph>

      <Card title="Relationship stages" style={{ marginBottom: 16 }}>
        <Table
          rowKey="id"
          size="small"
          pagination={false}
          dataSource={[...STAGES]}
          columns={[
            { title: "Stage", key: "stage", render: (_, s) => <StageTag score={s.min} /> },
            { title: "From score", dataIndex: "min" },
            { title: "How she behaves", dataIndex: "tone" },
          ]}
        />
      </Card>

      <Card title="Prompt preview (example user, Friendly stage)">
        <pre style={{ whiteSpace: "pre-wrap", fontSize: 13, margin: 0 }}>{preview}</pre>
      </Card>
    </>
  );
}
