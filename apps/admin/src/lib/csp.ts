/**
 * Content-Security-Policy: only our own scripts run, so text from Discord (names, messages, lore)
 * can't become code even if a page ever forgot to escape it. Next puts the nonce on its scripts.
 */
export function contentSecurityPolicy(nonce: string, isDev = false): string {
  return [
    "default-src 'self'",
    // React needs eval in development only.
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${isDev ? " 'unsafe-eval'" : ""}`,
    // Ant Design writes its styles into the page while it runs.
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://cdn.discordapp.com", // server icons
    "font-src 'self' data:",
    "connect-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self' https://discord.com", // "Log in with Discord" ends up there
    "frame-ancestors 'none'",
  ].join("; ");
}
