"use client";

import {
  BarChartOutlined,
  BookOutlined,
  CloseOutlined,
  ClusterOutlined,
  DesktopOutlined,
  HeartOutlined,
  LaptopOutlined,
  LogoutOutlined,
  MenuOutlined,
  MoonOutlined,
  NotificationOutlined,
  SunOutlined,
  TeamOutlined,
} from "@ant-design/icons";
import { Drawer, Tooltip } from "antd";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ThemeChoice } from "@/lib/theme";
import { logoutAction } from "@/server/auth";
import styles from "./AppShell.module.css";
import { useTheme } from "./ThemeProvider";

const NAV = [
  { href: "/users", icon: <TeamOutlined />, label: "Members" },
  { href: "/servers", icon: <ClusterOutlined />, label: "Servers" },
  { href: "/lore", icon: <BookOutlined />, label: "Lore" },
  { href: "/persona", icon: <HeartOutlined />, label: "Persona" },
  { href: "/announcements", icon: <NotificationOutlined />, label: "Announcements" },
  { href: "/usage", icon: <BarChartOutlined />, label: "Usage" },
  { href: "/devices", icon: <LaptopOutlined />, label: "Devices" },
];

/** Below this width (phones and tablets) the sidebar lives in a drawer. Keep in sync with AppShell.module.css. */
const DRAWER_QUERY = "(max-width: 1023px)";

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

function Brand({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <Link href="/users" className={styles.brand} onClick={onNavigate}>
      <Image src="/zero-two.webp" alt="" width={32} height={32} priority className={styles.mark} />
      <span>
        <span className={styles.brandName}>Zero Two</span>
        <span className={styles.brandSub}>Admin</span>
      </span>
    </Link>
  );
}

/** Nav + theme + logout. Rendered in the desktop sidebar and in the mobile/tablet drawer. */
function SidebarBody({ pathname, onNavigate }: { pathname: string; onNavigate?: () => void }) {
  return (
    <>
      <nav className={styles.nav} aria-label="Main">
        {NAV.map((n) => {
          const active = pathname.startsWith(n.href);
          return (
            <Link
              key={n.href}
              href={n.href}
              onClick={onNavigate}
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
    </>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  // Close the drawer after navigating, and if the window grows into the desktop layout.
  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    const mq = window.matchMedia(DRAWER_QUERY);
    const onChange = () => {
      if (!mq.matches) setOpen(false);
    };
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  // The login page is full-screen: no sidebar.
  if (pathname === "/login") return <>{children}</>;

  const current = NAV.find((n) => pathname.startsWith(n.href))?.label;
  const close = () => setOpen(false);

  return (
    <div className={styles.shell}>
      {/* Desktop */}
      <aside className={styles.sidebar}>
        <Brand />
        <SidebarBody pathname={pathname} />
      </aside>

      {/* Phones and tablets: top bar + drawer */}
      <header className={styles.topbar}>
        <button
          type="button"
          className={styles.iconButton}
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          aria-controls="zt-nav-drawer"
        >
          <MenuOutlined />
        </button>
        <Link href="/users" className={styles.topBrand}>
          <Image src="/zero-two.webp" alt="" width={28} height={28} className={styles.mark} />
          <span className={styles.brandName}>Zero Two</span>
        </Link>
        {current && (
          <span className={styles.topPage} aria-hidden="true">
            {current}
          </span>
        )}
      </header>

      <Drawer
        id="zt-nav-drawer"
        open={open}
        onClose={close}
        placement="left"
        size={288}
        closable={false}
        title={null}
        rootClassName={styles.drawerRoot}
        styles={{ body: { padding: 0 } }}
        aria-label="Main menu"
      >
        <div className={styles.drawerInner}>
          <div className={styles.drawerHead}>
            <Brand onNavigate={close} />
            <button type="button" className={styles.iconButton} onClick={close} aria-label="Close menu">
              <CloseOutlined />
            </button>
          </div>
          <SidebarBody pathname={pathname} onNavigate={close} />
        </div>
      </Drawer>

      <main className={styles.content}>{children}</main>
    </div>
  );
}
