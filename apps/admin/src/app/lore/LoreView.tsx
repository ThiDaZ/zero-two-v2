"use client";

import { DeleteOutlined, EditOutlined, PlusOutlined, SearchOutlined } from "@ant-design/icons";
import { Alert, App, Button, Drawer, Form, Input, InputNumber, Popconfirm, Select, Switch, Table, Tooltip, type TableColumnsType } from "antd";
import { useMemo, useState, useTransition } from "react";
import type { LoreRow } from "@zt/core";
import { LORE_KINDS, LORE_LIMITS, normalizeKeywords, validateLoreInput, type LoreInput, type LoreKind } from "@zt/core/lore";
import { PageHeader, Section } from "@/components/Page";
import { HelpTip } from "@/components/HelpTip";
import { Time } from "@/components/Time";
import { deleteLoreAction, saveLoreAction, testLoreAction, toggleLoreAction, type LoreTestResult } from "@/server/loreActions";
import styles from "./LoreView.module.css";

const KIND_LABEL: Record<LoreKind, string> = {
  character: "Character",
  place: "Place",
  term: "Term",
  event: "Event",
  self: "About her",
};

const EMPTY: LoreInput = {
  title: "",
  kind: "term",
  keywords: [],
  content: "",
  spoiler: false,
  alwaysOn: false,
  enabled: true,
  priority: 0,
};

/** Only digits and one leading minus, checked as you type (InputNumber alone only fixes it on blur). */
const PRIORITY_KEYS = /^[0-9-]$|^(Backspace|Delete|Tab|Arrow\w+|Home|End|Enter)$/;

export function LoreView({ rows, error }: { rows: LoreRow[]; error: string | null }) {
  const { message } = App.useApp();
  const [pending, startTransition] = useTransition();
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState<LoreKind | "all">("all");
  const [editing, setEditing] = useState<LoreRow | "new" | null>(null);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows.filter(
      (r) =>
        (kind === "all" || r.kind === kind) &&
        (!q || r.title.toLowerCase().includes(q) || r.content.toLowerCase().includes(q) || r.keywords.some((k) => k.includes(q))),
    );
  }, [rows, query, kind]);

  const enabledCount = rows.filter((r) => r.enabled).length;

  const run = (fn: () => Promise<{ ok: boolean; error?: string }>, success: string) =>
    startTransition(async () => {
      const res = await fn();
      if (res.ok) message.success(success);
      else message.error(res.error ?? "Something went wrong");
    });

  const columns: TableColumnsType<LoreRow> = [
    {
      title: "Entry",
      key: "entry",
      render: (_, r) => (
        <div className={styles.entry}>
          <span className={styles.title}>
            {r.title}
            {r.alwaysOn && <span className={styles.flagCore}>Always on</span>}
            {r.spoiler && <span className={styles.flagSpoiler}>Spoiler</span>}
          </span>
          <span className={styles.preview}>{r.content}</span>
        </div>
      ),
    },
    { title: "Kind", dataIndex: "kind", width: 120, render: (k: LoreKind) => <span className={styles.muted}>{KIND_LABEL[k]}</span> },
    {
      title: "Triggers",
      key: "keywords",
      width: 260,
      render: (_, r) =>
        r.alwaysOn ? (
          <span className={styles.muted}>Every message</span>
        ) : (
          <span className={styles.keywords}>
            {r.keywords.slice(0, 4).map((k) => (
              <code key={k}>{k}</code>
            ))}
            {r.keywords.length > 4 && (
              <Tooltip title={r.keywords.slice(4).join(", ")}>
                <span className={styles.more}>+{r.keywords.length - 4}</span>
              </Tooltip>
            )}
          </span>
        ),
    },
    {
      title: "On",
      key: "enabled",
      width: 70,
      render: (_, r) => (
        <Switch
          size="small"
          checked={r.enabled}
          disabled={pending}
          aria-label={`${r.enabled ? "Disable" : "Enable"} ${r.title}`}
          onChange={(v) => run(() => toggleLoreAction(r.id, v), v ? "Enabled" : "Disabled")}
        />
      ),
    },
    {
      title: "",
      key: "actions",
      width: 88,
      align: "right",
      render: (_, r) => (
        <span className={styles.rowActions}>
          <Button type="text" size="small" icon={<EditOutlined />} aria-label={`Edit ${r.title}`} onClick={() => setEditing(r)} />
          <Popconfirm
            title={`Delete "${r.title}"?`}
            okText="Delete"
            okButtonProps={{ danger: true }}
            onConfirm={() => run(() => deleteLoreAction(r.id), "Entry deleted")}
          >
            <Button type="text" size="small" icon={<DeleteOutlined />} aria-label={`Delete ${r.title}`} className={styles.delete} />
          </Popconfirm>
        </span>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Lore"
        description={`What Zero Two knows about her world. ${enabledCount} of ${rows.length} entries on; matching ones are added to her prompt (up to ${LORE_LIMITS.maxEntries} per reply).`}
        actions={
          <Button type="primary" icon={<PlusOutlined />} onClick={() => setEditing("new")}>
            Add entry
          </Button>
        }
      />
      {error && <Alert type="error" title={error} style={{ marginBottom: 16 }} />}

      <TestBox />

      <div className={styles.toolbar}>
        <Input
          prefix={<SearchOutlined className={styles.muted} />}
          placeholder="Search title, text or trigger"
          allowClear
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          className={styles.search}
        />
        <Select
          value={kind}
          onChange={setKind}
          className={styles.kind}
          options={[{ value: "all", label: "All kinds" }, ...LORE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))]}
          aria-label="Filter by kind"
        />
      </div>

      <div className={styles.surface}>
        <Table
          rowKey="id"
          columns={columns}
          dataSource={filtered}
          scroll={{ x: 820 }}
          pagination={{ pageSize: 25, hideOnSinglePage: true }}
          rowClassName={(r) => (r.enabled ? "" : (styles.disabledRow ?? ""))}
          locale={{ emptyText: rows.length ? "No entries match." : "No lore yet. Run pnpm lore:seed or add an entry." }}
        />
      </div>

      <LoreDrawer
        entry={editing}
        onClose={() => setEditing(null)}
        onSaved={(isNew) => {
          setEditing(null);
          message.success(isNew ? "Entry added" : "Entry saved");
        }}
      />
    </>
  );
}

function TestBox() {
  const [text, setText] = useState("");
  const [result, setResult] = useState<LoreTestResult | null>(null);
  const [pending, startTransition] = useTransition();

  const test = () => startTransition(async () => setResult(await testLoreAction(text)));

  return (
    <Section
      title={
        <>
          Try a message
          <HelpTip
            label="Try a message"
            title="Uses the same search as the bot: trigger words first, then up to 2 entries that match the meaning. Spoilers only come up through their trigger words. New and edited entries can be found by meaning a few minutes after saving, while the bot is running."
          />
        </>
      }
      extra="See which entries she'd get"
    >
      <div className={styles.testRow}>
        <Input
          placeholder="e.g. what do you think of ichigo?"
          value={text}
          maxLength={500}
          onChange={(e) => setText(e.target.value)}
          onPressEnter={test}
        />
        <Button onClick={test} loading={pending} disabled={!text.trim()}>
          Test
        </Button>
      </div>
      {result && !result.ok && <p className={styles.testError}>{result.error}</p>}
      {result?.ok && (
        <p className={styles.testResult}>
          {result.matched.length ? (
            <>
              Adds{" "}
              {result.matched.map((m, i) => (
                <span key={m.title}>
                  {i > 0 && ", "}
                  <strong>{m.title}</strong>
                  {m.spoiler && <span className={styles.flagSpoiler}>Spoiler</span>}
                  {m.byMeaning && <span className={styles.muted}> (by meaning)</span>}
                </span>
              ))}
            </>
          ) : (
            "No entries match; she only gets the always-on core."
          )}
        </p>
      )}
      {result?.ok && result.meaning !== "on" && (
        <p className={styles.testNote}>
          {result.meaning === "no-key"
            ? "Trigger words only: set GEMINI_API_KEY for the admin to test meaning search here. The bot uses its own key."
            : "Meaning search didn't answer just now, so this shows trigger words only. Try again in a minute."}
        </p>
      )}
    </Section>
  );
}

function LoreDrawer({
  entry,
  onClose,
  onSaved,
}: {
  entry: LoreRow | "new" | null;
  onClose: () => void;
  onSaved: (isNew: boolean) => void;
}) {
  const [form] = Form.useForm<LoreInput>();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const isNew = entry === "new";
  const alwaysOn = Form.useWatch("alwaysOn", form);

  const initial: LoreInput =
    entry && entry !== "new"
      ? {
          title: entry.title,
          kind: entry.kind,
          keywords: entry.keywords,
          content: entry.content,
          spoiler: entry.spoiler,
          alwaysOn: entry.alwaysOn,
          enabled: entry.enabled,
          priority: entry.priority,
        }
      : EMPTY;

  const submit = (values: LoreInput) => {
    setError(null);
    const v = validateLoreInput(values); // same rules the server uses
    if (!v.ok) return setError(v.error);
    startTransition(async () => {
      const res = await saveLoreAction(isNew ? null : (entry as LoreRow).id, v.value);
      if (res.ok) onSaved(isNew);
      else setError(res.error);
    });
  };

  return (
    <Drawer
      open={entry !== null}
      onClose={onClose}
      title={isNew ? "Add lore entry" : "Edit lore entry"}
      size={520}
      destroyOnHidden
      afterOpenChange={(open) => {
        if (open) {
          form.setFieldsValue(initial);
          setError(null);
        }
      }}
      footer={
        <div className={styles.drawerFooter}>
          {entry && entry !== "new" && (
            <span className={styles.muted}>
              Updated <Time value={entry.updatedAt} />
            </span>
          )}
          <span className={styles.drawerButtons}>
            <Button onClick={onClose}>Cancel</Button>
            <Button type="primary" loading={pending} onClick={() => form.submit()}>
              {isNew ? "Add" : "Save"}
            </Button>
          </span>
        </div>
      }
    >
      {error && <Alert type="error" title={error} style={{ marginBottom: 16 }} />}
      <Form<LoreInput> form={form} layout="vertical" requiredMark={false} onFinish={submit} initialValues={initial} disabled={pending}>
        <Form.Item
          label="Title"
          name="title"
          rules={[{ required: true, whitespace: true, message: "Enter a title" }]}
        >
          <Input maxLength={LORE_LIMITS.title} showCount placeholder="e.g. Ichigo (015)" />
        </Form.Item>

        <Form.Item label="Kind" name="kind" rules={[{ required: true }]}>
          <Select options={LORE_KINDS.map((k) => ({ value: k, label: KIND_LABEL[k] }))} />
        </Form.Item>

        <Form.Item
          label="Trigger words"
          name="keywords"
          extra={alwaysOn ? "Not needed: always-on entries go in every prompt." : "Whole words or phrases, lowercase. Press Enter or comma after each. She can also find entries by meaning, except spoilers."}
          normalize={(v: unknown) => normalizeKeywords(v)}
          rules={[
            {
              validator: (_, v: string[] = []) =>
                alwaysOn || v.length > 0
                  ? v.length <= LORE_LIMITS.keywords
                    ? Promise.resolve()
                    : Promise.reject(new Error(`At most ${LORE_LIMITS.keywords} trigger words`))
                  : Promise.reject(new Error("Add at least one trigger word, or make it always on")),
            },
          ]}
          dependencies={["alwaysOn"]}
        >
          <Select
            mode="tags"
            tokenSeparators={[","]}
            open={false}
            suffixIcon={null}
            maxCount={LORE_LIMITS.keywords}
            placeholder="ichigo, 015"
          />
        </Form.Item>

        <Form.Item
          label={
            <span>
              What she knows <span className={styles.labelHint}>· her point of view, your own words (no script quotes)</span>
            </span>
          }
          name="content"
          rules={[{ required: true, whitespace: true, message: "Write the entry" }]}
        >
          <Input.TextArea maxLength={LORE_LIMITS.content} showCount autoSize={{ minRows: 5, maxRows: 14 }} />
        </Form.Item>

        <div className={styles.switches}>
          <Form.Item name="spoiler" valuePropName="checked" noStyle>
            <SwitchRow label="Late-story spoiler" hint="Only shared when someone clearly asks" />
          </Form.Item>
          <Form.Item name="alwaysOn" valuePropName="checked" noStyle>
            <SwitchRow label="Always on" hint="In every prompt, keep it short" />
          </Form.Item>
          <Form.Item name="enabled" valuePropName="checked" noStyle>
            <SwitchRow label="Enabled" hint="Off = she won't use it" />
          </Form.Item>
        </div>

        <Form.Item label="Priority" name="priority" extra="Wins ties when more entries match than fit. −100 to 100.">
          <InputNumber
            min={-100}
            max={100}
            precision={0}
            style={{ width: 120 }}
            onKeyDown={(e) => {
              if (!e.ctrlKey && !e.metaKey && !PRIORITY_KEYS.test(e.key)) e.preventDefault();
            }}
          />
        </Form.Item>
      </Form>
    </Drawer>
  );
}

/** Switch with its label, for Form.Item (receives checked/onChange). */
function SwitchRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked?: boolean;
  onChange?: (v: boolean) => void;
}) {
  return (
    <label className={styles.switchRow}>
      <Switch size="small" checked={checked} onChange={onChange} />
      <span className={styles.switchLabel}>{label}</span>
      {hint && <span className={styles.switchHint}>{hint}</span>}
    </label>
  );
}
