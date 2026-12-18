/** Server icon from Discord's CDN, or the first letter when the server has none. */
export function ServerIcon({ id, icon, name, size = 32 }: { id: string; icon: string | null; name: string; size?: number }) {
  const style: React.CSSProperties = {
    flex: "none",
    width: size,
    height: size,
    borderRadius: size * 0.3,
    outline: "1px solid var(--zt-image-outline)",
    outlineOffset: -1,
  };
  if (icon) {
    const ext = icon.startsWith("a_") ? "gif" : "png";
    return (
      // eslint-disable-next-line @next/next/no-img-element -- tiny remote icon; next/image would need remotePatterns config
      <img src={`https://cdn.discordapp.com/icons/${id}/${icon}.${ext}?size=${size * 2}`} alt="" width={size} height={size} style={style} loading="lazy" />
    );
  }
  return (
    <span
      aria-hidden="true"
      style={{
        ...style,
        display: "inline-grid",
        placeItems: "center",
        fontSize: size * 0.4,
        fontWeight: 600,
        color: "var(--zt-accent-strong)",
        background: "var(--zt-accent-soft)",
      }}
    >
      {name.trim().charAt(0).toUpperCase() || "?"}
    </span>
  );
}
