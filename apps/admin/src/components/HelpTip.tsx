"use client";

import { QuestionCircleOutlined } from "@ant-design/icons";
import { Tooltip } from "antd";
import styles from "./HelpTip.module.css";

/**
 * A small "?" that explains a setting. It's a real button so it works with the
 * keyboard (Tab to it, the tooltip opens on focus) and on touch (tap to open).
 */
export function HelpTip({ title, label }: { title: React.ReactNode; label: string }) {
  return (
    <Tooltip title={title} placement="top" trigger={["hover", "focus", "click"]} styles={{ root: { maxWidth: 320 } }}>
      <button
        type="button"
        className={styles.tip}
        aria-label={`About ${label}`}
        // Inside a <label> (e.g. a radio card), don't let the click select the option.
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <QuestionCircleOutlined />
      </button>
    </Tooltip>
  );
}
