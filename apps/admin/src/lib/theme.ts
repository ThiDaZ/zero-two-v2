/** What the user picked. "system" follows the OS setting. */
export type ThemeChoice = "system" | "light" | "dark";
/** What is actually shown. */
export type ResolvedTheme = "light" | "dark";

export const THEME_COOKIE = "zt_theme";
/** Last resolved theme, so the server renders "system" users correctly from the second visit on. */
export const RESOLVED_COOKIE = "zt_theme_resolved";
const ONE_YEAR = 60 * 60 * 24 * 365;

export const isChoice = (v: unknown): v is ThemeChoice => v === "system" || v === "light" || v === "dark";
export const isResolved = (v: unknown): v is ResolvedTheme => v === "light" || v === "dark";

export function resolveTheme(choice: ThemeChoice, systemDark: boolean): ResolvedTheme {
  return choice === "system" ? (systemDark ? "dark" : "light") : choice;
}

export function writeThemeCookies(choice: ThemeChoice, resolved: ResolvedTheme) {
  const opts = `; path=/; max-age=${ONE_YEAR}; samesite=lax`;
  document.cookie = `${THEME_COOKIE}=${choice}${opts}`;
  document.cookie = `${RESOLVED_COOKIE}=${resolved}${opts}`;
}

/**
 * Runs in <head> before first paint: applies the saved/system theme to <html>
 * so there's no flash. Kept tiny and dependency-free.
 */
export const THEME_BOOT_SCRIPT = `(function(){try{
var m=document.cookie.match(/(?:^|; )${THEME_COOKIE}=(system|light|dark)/);var c=m?m[1]:"system";
var r=c==="system"?(matchMedia("(prefers-color-scheme: dark)").matches?"dark":"light"):c;
var d=document.documentElement;d.dataset.theme=r;d.style.colorScheme=r;
document.cookie="${RESOLVED_COOKIE}="+r+"; path=/; max-age=${ONE_YEAR}; samesite=lax";
}catch(e){}})();`;
