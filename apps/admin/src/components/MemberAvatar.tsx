import { stageFor } from "@zt/core/relationship";
import { STAGE_COLORS } from "./Affection";

/** Initial on a circle tinted with the member's stage colour (we don't store Discord avatars). */
export function MemberAvatar({ name, score, size = 32 }: { name: string; score: number; size?: number }) {
  const color = STAGE_COLORS[stageFor(score).id];
  return (
    <span
      aria-hidden="true"
      style={{
        display: "inline-grid",
        placeItems: "center",
        flex: "none",
        width: size,
        height: size,
        borderRadius: "50%",
        fontSize: size * 0.42,
        fontWeight: 600,
        lineHeight: 1,
        color,
        background: `${color}1f`,
      }}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
