"use client";

import { App, Button, InputNumber, Progress, Tag } from "antd";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import type { BudgetStatus, ServerSpend } from "@zt/core";
import { BUDGET_RANGE, BUDGET_REASON_LABEL, formatUsd, validateGlobalBudget } from "@zt/core/budget";
import { HelpTip } from "@/components/HelpTip";
import { moneyUpTo } from "@/lib/inputGuards";
import { saveGlobalBudgetAction } from "@/server/budgetActions";
import styles from "./Budget.module.css";


function Meter({ label, help, spent, cap }: { label: string; help: string; spent: number; cap: number | null }) {
  const over = cap !== null && spent >= cap;
  return (
    <div className={styles.meter}>
      <div className={styles.meterHead}>
        <span className={styles.meterLabel}>
          {label}
          <HelpTip label={label} title={help} />
        </span>
        <span className={styles.meterValue}>
          <strong>{formatUsd(spent)}</strong>
          {cap !== null ? <> / {formatUsd(cap)}</> : <span className={styles.muted}> · no cap</span>}
        </span>
      </div>
      <Progress
        percent={cap === null ? 0 : Math.min(100, Math.round((spent / Math.max(cap, 0.0001)) * 100))}
        showInfo={false}
        strokeColor={over ? "var(--zt-negative)" : "var(--zt-accent)"}
        railColor="var(--zt-divider)"
        size="small"
      />
    </div>
  );
}

/** Global cost budget: live spend vs caps, the current mode, the form, and spend per server. */
export function BudgetPanel({ status, byServer }: { status: BudgetStatus; byServer: ServerSpend[] }) {
  const { message } = App.useApp();
  const router = useRouter();
  const [hourly, setHourly] = useState<number | null>(status.caps.hourly);
  const [daily, setDaily] = useState<number | null>(status.caps.daily);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  const dirty = hourly !== status.caps.hourly || daily !== status.caps.daily;
  const { decision } = status;

  const save = () => {
    const raw = { hourly, daily };
    const v = validateGlobalBudget(raw); // the server checks again
    if (!v.ok) return setError(v.error);
    startTransition(async () => {
      const res = await saveGlobalBudgetAction(raw);
      if (!res.ok) return setError(res.error);
      message.success("Saved. The bot picks it up within 15 seconds.");
      router.refresh();
    });
  };

  return (
    <div className={styles.panel}>
      <div className={styles.mode}>
        {decision.freeOnly ? (
          <>
            <Tag color="gold">Free models only</Tag>
            <span>
              {BUDGET_REASON_LABEL[decision.reason]}: {formatUsd(decision.spent)} of {formatUsd(decision.cap)}. She keeps chatting on Gemma until spending drops
              below the cap.
            </span>
          </>
        ) : (
          <>
            <Tag color="green">All models</Tag>
            <span>Under budget. Paid fallback models are used when Gemma is busy.</span>
          </>
        )}
      </div>

      <div className={styles.meters}>
        <Meter
          label="Last hour"
          help="Estimated spend in the last 60 minutes (rolling), all servers and DMs, at paid rates."
          spent={status.spend.hour}
          cap={status.caps.hourly}
        />
        <Meter
          label="Last 24 hours"
          help="Estimated spend in the last 24 hours (rolling), all servers and DMs, at paid rates."
          spent={status.spend.day}
          cap={status.caps.daily}
        />
      </div>

      <div className={styles.form}>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>
            Hourly budget
            <HelpTip
              label="Hourly budget"
              title="Once the last hour's estimated spend reaches this, she only uses free models (Gemma) until it drops below again. Empty = no hourly cap. 0 = always free models only."
            />
          </span>
          <InputNumber
            aria-label="Hourly budget in dollars"
            min={BUDGET_RANGE.min}
            max={BUDGET_RANGE.max}
            step={0.01}
            precision={2}
            prefix="$"
            placeholder="No cap"
            value={hourly}
            disabled={pending}
            onChange={(v) => {
              setError(null);
              setHourly(typeof v === "number" ? v : null);
            }}
            {...moneyUpTo(BUDGET_RANGE.max)}
            style={{ width: 150 }}
          />
        </label>
        <label className={styles.field}>
          <span className={styles.fieldLabel}>
            Daily budget
            <HelpTip
              label="Daily budget"
              title="Same, for the last 24 hours. Must be at least the hourly budget. Empty = no daily cap."
            />
          </span>
          <InputNumber
            aria-label="Daily budget in dollars"
            min={BUDGET_RANGE.min}
            max={BUDGET_RANGE.max}
            step={0.01}
            precision={2}
            prefix="$"
            placeholder="No cap"
            value={daily}
            disabled={pending}
            onChange={(v) => {
              setError(null);
              setDaily(typeof v === "number" ? v : null);
            }}
            {...moneyUpTo(BUDGET_RANGE.max)}
            style={{ width: 150 }}
          />
        </label>
        <div className={styles.actions}>
          <Button
            disabled={!dirty || pending}
            onClick={() => {
              setHourly(status.caps.hourly);
              setDaily(status.caps.daily);
              setError(null);
            }}
          >
            Reset
          </Button>
          <Button type="primary" disabled={!dirty} loading={pending} onClick={save}>
            Save
          </Button>
        </div>
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      <div>
        <span className={styles.fieldLabel}>
          Spend by server, last 24 hours
          <HelpTip label="Spend by server" title="Estimated spend per server. Calls from before this update weren't linked to a server or member, so they're grouped as “Not linked”." />
        </span>
        {byServer.length ? (
          <ul className={styles.servers}>
            {byServer.map((s) => (
              <li key={s.guildId ?? s.kind}>
                {s.kind === "server" && s.guildId ? (
                  <Link href={`/servers/${s.guildId}`}>{s.guildName ?? s.guildId}</Link>
                ) : (
                  <span className={styles.muted}>{s.kind === "dm" ? "DMs" : "Not linked (persona tests, older calls)"}</span>
                )}
                <span>{formatUsd(s.usd)}</span>
              </li>
            ))}
          </ul>
        ) : (
          <p className={styles.muted}>No calls in the last 24 hours.</p>
        )}
      </div>

      <p className={styles.note}>
        Estimates at paid rates from the tokens used. On the free tier your real cost is $0; these caps matter once billing is on.
        {status.unpriced.length > 0 && <> Unknown price (counted as $0): {status.unpriced.join(", ")}.</>}
      </p>
    </div>
  );
}
