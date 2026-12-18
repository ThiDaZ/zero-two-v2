"use client";

import { CopyOutlined, PlusOutlined } from "@ant-design/icons";
import { App, Button, Space, Tooltip } from "antd";
import { HelpTip } from "./HelpTip";

/**
 * "Add to server" (opens Discord's invite screen in a new tab) + copy link.
 * `url` is null when DISCORD_CLIENT_ID isn't set; the button then explains why.
 */
export function InviteButton({
  url,
  permissions,
  label = "Add to server",
  copy = true,
}: {
  url: string | null;
  permissions: string[];
  label?: string;
  copy?: boolean;
}) {
  const { message } = App.useApp();

  if (!url) {
    return (
      <Tooltip title="Set DISCORD_CLIENT_ID in the root .env and restart the admin.">
        <Button icon={<PlusOutlined />} disabled>
          {label}
        </Button>
      </Tooltip>
    );
  }

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(url);
      message.success("Invite link copied");
    } catch {
      message.error("Couldn't copy. Your browser blocked the clipboard.");
    }
  };

  return (
    <Space size={8} align="center">
      <Space.Compact>
        <Button type="primary" icon={<PlusOutlined />} href={url} target="_blank" rel="noopener noreferrer">
          {label}
        </Button>
        {copy && (
          <Tooltip title="Copy invite link">
            <Button icon={<CopyOutlined />} onClick={copyLink} aria-label="Copy invite link" />
          </Tooltip>
        )}
      </Space.Compact>
      <HelpTip
        label="invite link"
        title={
          <>
            Opens Discord, where you pick a server you manage. She only asks for: {permissions.join(", ").toLowerCase()}, plus slash
            commands. New servers start in “Mentions only”; the server shows up here within seconds.
          </>
        }
      />
    </Space>
  );
}
