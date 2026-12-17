/** Date display helpers. Render inside <Time> so server/client timezone differences don't warn. */

const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
});
const timeOnly = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit" });
const dayOnly = new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", year: "numeric" });

const toDate = (d: Date | string) => (d instanceof Date ? d : new Date(d));

export const formatDateTime = (d: Date | string) => dateTime.format(toDate(d));
export const formatTime = (d: Date | string) => timeOnly.format(toDate(d));
export const formatDay = (d: Date | string) => dayOnly.format(toDate(d));

/** "just now", "5m ago", "3h ago", "2d ago", then a date. */
export function timeAgo(d: Date | string, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - toDate(d).getTime()) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const days = Math.round(h / 24);
  if (days < 7) return `${days}d ago`;
  return dayOnly.format(toDate(d));
}
