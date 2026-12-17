"use client";

import { HeartOutlined, LogoutOutlined, TeamOutlined } from "@ant-design/icons";
import { App, ConfigProvider, type ThemeConfig } from "antd";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/server/auth";
import styles from "./AppShell.module.css";

const NAV = [
  { href: "/users", icon: <TeamOutlined />, label: "Members" },
  { href: "/persona", icon: <HeartOutlined />, label: "Persona" },
];

const THEME: ThemeConfig = {
  token: {
    colorPrimary: "#e0457b",
    colorLink: "#b8336a",
    colorText: "#1d1a1f",
    colorTextSecondary: "#6f6672",
    colorBorderSecondary: "#ece6e9",
    colorBgLayout: "#f7f4f5",
    fontSize: 15,
    borderRadius: 8,
  },
  components: {
    Table: {
      headerBg: "transparent",
      headerColor: "#6f6672",
      headerSplitColor: "transparent",
      headerSortActiveBg: "transparent",
      headerSortHoverBg: "transparent",
      bodySortBg: "transparent",
      rowHoverBg: "#fbf7f9",
    },
    Tooltip: { fontSize: 13 },
  },
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();

  // The login page is full-screen: no sidebar.
  if (pathname === "/login") {
    return (
      <ConfigProvider theme={THEME}>
        <App>{children}</App>
      </ConfigProvider>
    );
  }

  return (
    <ConfigProvider theme={THEME}>
      <App>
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

            <form action={logoutAction} className={styles.footer}>
              <button type="submit" className={styles.navItem}>
                <span className={styles.navIcon}>
                  <LogoutOutlined />
                </span>
                Log out
              </button>
            </form>
          </aside>

          <main className={styles.content}>{children}</main>
        </div>
      </App>
    </ConfigProvider>
  );
}
