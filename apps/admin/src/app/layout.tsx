import type { Metadata } from "next";
import { cookies, headers } from "next/headers";
import { AntdRegistry } from "@ant-design/nextjs-registry";
import { AppShell } from "@/components/AppShell";
import { ThemeProvider } from "@/components/ThemeProvider";
import { RESOLVED_COOKIE, THEME_BOOT_SCRIPT, THEME_COOKIE, isChoice, isResolved } from "@/lib/theme";
import "./globals.css";

const APP_NAME = "Zero Two Admin";

export const metadata: Metadata = {
  // Page name first: browsers truncate tab titles from the end.
  title: { default: APP_NAME, template: `%s | ${APP_NAME}` },
  applicationName: APP_NAME,
  description: "Manage Zero Two's memory and relationships",
  robots: { index: false, follow: false },
};

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const jar = await cookies();
  const nonce = (await headers()).get("x-nonce") ?? undefined; // set by proxy.ts
  const saved = jar.get(THEME_COOKIE)?.value;
  const last = jar.get(RESOLVED_COOKIE)?.value;
  const choice = isChoice(saved) ? saved : "system";
  // Explicit choice wins; for "system", use what the browser resolved last time.
  const resolved = choice !== "system" ? choice : isResolved(last) ? last : "light";

  return (
    // The boot script may correct data-theme before React hydrates.
    <html lang="en" data-theme={resolved} style={{ colorScheme: resolved }} suppressHydrationWarning>
      <head>
        {/* Browsers hide the nonce from the page, which React would report as a mismatch. */}
        <script nonce={nonce} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: THEME_BOOT_SCRIPT }} />
      </head>
      <body>
        <AntdRegistry>
          <ThemeProvider initialChoice={choice} initialResolved={resolved}>
            <AppShell>{children}</AppShell>
          </ThemeProvider>
        </AntdRegistry>
      </body>
    </html>
  );
}
