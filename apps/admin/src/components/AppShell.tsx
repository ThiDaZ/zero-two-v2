"use client";

import { BarChartOutlined, BookOutlined, ClusterOutlined, DesktopOutlined, HeartOutlined, LogoutOutlined, MoonOutlined, SunOutlined, TeamOutlined } from "@ant-design/icons";
import { Tooltip } from "antd";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ThemeChoice } from "@/lib/theme";
import { logoutAction } from "@/server/auth";
import styles from "./AppShell.module.css";
import { useTheme } from "./ThemeProvider";

const NAV = [
  { href: "/users", icon: <TeamOutlined />, label: "Members" },
  { href: "/servers", icon: <ClusterOutlined />, label: "Servers" },
  { href: "/lore", icon: <BookOutlined />, label: "Lore" },
  { href: "/persona", icon: <HeartOutlined />, label: "Persona" },
  { href: "/usage", icon: <BarChartOutlined />, label: "Usage" },
];

const THEME_OPTIONS: { value: ThemeChoice; label: string; icon: React.ReactNode }[] = [
  { value: "system", label: "System", icon: <DesktopOutlined /> },
  { value: "light", label: "Light", icon: <SunOutlined /> },
  { value: "dark", label: "Dark", icon: <MoonOutlined /> },
];

function ThemeSwitch() {
  const { choice, setChoice } = useTheme();
  return (
    <div className={styles.themeSwitch} role="radiogroup" aria-label="Theme">
      {THEME_OPTIONS.map((o) => (
        <Tooltip key={o.value} title={o.label} mouseEnterDelay={0.4}>
          <button
            type="button"
            role="radio"
            aria-checked={choice === o.value}
            aria-label={`${o.label} theme`}
            className={`${styles.themeOption} ${choice === o.value ? styles.themeOn : ""}`}
            onClick={() => setChoice(o.value)}
          >
            {o.icon}
          </button>
        </Tooltip>
      ))}
    </div>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  // The login page is full-screen: no sidebar.
  if (pathname === "/login") return <>{children}</>;

  return (
    <div className={styles.shell}>
      <aside className={styles.sidebar}>
        <Link href="/users" className={styles.brand}>
          <Image src="/zero-two.webp" alt="" width={32} height={32} priority className={styles.mark} />
          <span>
            <span className={styles.brandName}>Zero Two</span>
            <span className={styles.brandSub}>Admin</span>
          </span>
        </Link>

        <nav className={styles.nav} aria-label="Main">
          {NAV.map((n) => {
            const active = pathname.startsWith(n.href);
            return (
              <Link
                key={n.href}
                href={n.href}
                className={`${styles.navItem} ${active ? styles.active : ""}`}
                aria-current={active ? "page" : undefined}
              >
                <span className={styles.navIcon}>{n.icon}</span>
                {n.label}
              </Link>
            );
          })}
        </nav>

        <div className={styles.footer}>
          <ThemeSwitch />
          <form action={logoutAction}>
            <button type="submit" className={styles.navItem}>
              <span className={styles.navIcon}>
                <LogoutOutlined />
              </span>
              Log out
            </button>
          </form>
        </div>
      </aside>

      <main className={styles.content}>{children}</main>
    </div>
  );
}
