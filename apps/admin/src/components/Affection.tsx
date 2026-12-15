"use client";

import { Progress, Tag, Tooltip } from "antd";
import { AFFECTION_MAX, AFFECTION_MIN, stageFor, type StageId } from "@zt/core/relationship";

export const STAGE_COLORS: Record<StageId, string> = {
  hate: "red",
  stranger: "default",
  friendly: "green",
  close: "magenta",
  darling: "pink",
};

export function StageTag({ score }: { score: number }) {
  const stage = stageFor(score);
  return (
    <Tag color={STAGE_COLORS[stage.id]}>
      {stage.emoji} {stage.label}
    </Tag>
  );
}

/** -100..100 mapped onto a 0..100% bar. */
export function AffectionBar({ score, width = 160 }: { score: number; width?: number }) {
  const percent = Math.round(((score - AFFECTION_MIN) / (AFFECTION_MAX - AFFECTION_MIN)) * 100);
  const color = score < -49 ? "#cf1322" : score <= 10 ? "#8c8c8c" : score <= 50 ? "#52c41a" : "#e0457b";
  return (
    <Tooltip title={`${score} / ${AFFECTION_MAX}`}>
      <div style={{ width }}>
        <Progress percent={percent} strokeColor={color} format={() => score} size="small" />
      </div>
    </Tooltip>
  );
}
