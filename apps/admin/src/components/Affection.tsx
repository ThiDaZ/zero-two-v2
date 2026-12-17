"use client";

import { Tooltip } from "antd";
import { AFFECTION_MAX, stageFor, type StageId } from "@zt/core/relationship";
import styles from "./Affection.module.css";

/** One palette for stages, used by the dot, the meter and the persona scale. */
export const STAGE_COLORS: Record<StageId, string> = {
  hate: "#c0392b",
  stranger: "#8d8592",
  friendly: "#2f8a5b",
  close: "#c2417a",
  darling: "#e0457b",
};

export const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function StageTag({ score }: { score: number }) {
  const stage = stageFor(score);
  return (
    <span className={styles.stage}>
      <span className={styles.dot} style={{ background: STAGE_COLORS[stage.id] }} aria-hidden="true" />
      {stage.label}
    </span>
  );
}

/**
 * Centred on 0: fills left for negative, right for positive.
 * `fluid` stretches the track to the container instead of a fixed width.
 */
export function AffectionBar({ score, width = 140, fluid = false }: { score: number; width?: number; fluid?: boolean }) {
  const stage = stageFor(score);
  const half = (Math.min(Math.abs(score), AFFECTION_MAX) / AFFECTION_MAX) * 50;
  return (
    <Tooltip title={`${signed(score)} · ${stage.label}`}>
      <span className={`${styles.meter} ${fluid ? styles.fluid : ""}`}>
        <span className={styles.track} style={fluid ? undefined : { width }} aria-hidden="true">
          <span
            className={styles.fill}
            style={{
              background: STAGE_COLORS[stage.id],
              width: `${half}%`,
              ...(score < 0 ? { right: "50%" } : { left: "50%" }),
            }}
          />
        </span>
        <span className={styles.value}>{signed(score)}</span>
      </span>
    </Tooltip>
  );
}
