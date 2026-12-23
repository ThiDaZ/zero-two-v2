"use client";

import { DesktopOutlined, MobileOutlined } from "@ant-design/icons";
import { Alert, App, Button } from "antd";
import type { AdminSession } from "@zt/core";
import { HelpTip } from "@/components/HelpTip";
import { PageHeader, Section } from "@/components/Page";
import { Time } from "@/components/Time";
import { endDeviceAction, endOtherDevicesAction, type DeviceResult } from "@/server/deviceActions";
import styles from "./Devices.module.css";

const isPhone = (device: string) => /iPhone|iPad|Android/.test(device);

export function DevicesView({ sessions, currentId, error }: { sessions: AdminSession[]; currentId: number; error: string | null }) {
  const { message, modal } = App.useApp();
  // This browser first; the rest stay sorted by last active.
  const sorted = [...sessions].sort((a, b) => Number(b.id === currentId) - Number(a.id === currentId));
  const others = sessions.filter((s) => s.id !== currentId).length;

  const confirm = (title: string, content: string, run: () => Promise<DeviceResult>, done: string) =>
    modal.confirm({
      title,
      content,
      okText: "Log out",
      okButtonProps: { danger: true },
      onOk: async () => {
        const res = await run();
        if (res.ok) message.success(done);
        else message.error(res.error);
      },
    });

  return (
    <>
      <PageHeader
        title="Devices"
        description="Browsers signed in to this admin. Log out any you don’t recognise."
        actions={
          others > 0 && (
            <Button
              danger
              onClick={() =>
                confirm(
                  "Log out everywhere else?",
                  `${others} other device${others === 1 ? "" : "s"} will need to sign in again. This one stays signed in.`,
                  endOtherDevicesAction,
                  "Logged out everywhere else.",
                )
              }
            >
              Log out everywhere else
            </Button>
          )
        }
      />
      {error && <Alert type="error" title={error} style={{ marginBottom: 16 }} />}

      <Section
        flush
        title={
          <>
            Signed in
            <HelpTip
              label="Signed-in devices"
              title="A device is signed out after 7 days without a visit, and 30 days after logging in at the latest. “Active” is updated every few minutes. Logging one out works from its next page load or click."
            />
          </>
        }
      >
        <ul className={styles.list}>
          {sorted.map((s) => (
            <li key={s.id} className={styles.item}>
              <span className={styles.icon} aria-hidden="true">
                {isPhone(s.device) ? <MobileOutlined /> : <DesktopOutlined />}
              </span>
              <div className={styles.text}>
                <p className={styles.device}>
                  {s.device}
                  {s.id === currentId && <span className={styles.current}>This device</span>}
                </p>
                <p className={styles.meta}>
                  <span>{s.method === "discord" ? `Discord, ${s.name}` : "Emergency password"}</span>
                  <span>
                    Signed in <Time value={s.createdAt} />
                  </span>
                  <span>{s.id === currentId ? "Active now" : <>Active <Time value={s.lastSeenAt} /></>}</span>
                </p>
              </div>
              {s.id !== currentId && (
                <Button
                  aria-label={`Log out ${s.device}`}
                  onClick={() =>
                    confirm(`Log out ${s.device}?`, "It will need to sign in again.", () => endDeviceAction(s.id), `Logged out ${s.device}.`)
                  }
                >
                  Log out
                </Button>
              )}
            </li>
          ))}
        </ul>
      </Section>
    </>
  );
}
