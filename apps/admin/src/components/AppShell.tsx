"use client";

import { HeartOutlined, LogoutOutlined, TeamOutlined } from "@ant-design/icons";
import { App, Button, ConfigProvider, Layout, Menu, Typography } from "antd";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { logoutAction } from "@/server/auth";

const NAV = [
  { key: "/users", icon: <TeamOutlined />, label: <Link href="/users">Members</Link> },
  { key: "/persona", icon: <HeartOutlined />, label: <Link href="/persona">Persona</Link> },
];

const THEME = {
  token: { colorPrimary: "#e0457b", fontSize: 15, borderRadius: 8 },
  components: { Layout: { siderBg: "#1f1a24", headerBg: "#ffffff" } },
};

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const active = NAV.find((n) => pathname.startsWith(n.key))?.key ?? "/users";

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
        <Layout style={{ minHeight: "100vh" }}>
          <Layout.Sider width={220} breakpoint="lg" collapsedWidth={0}>
            <div style={{ display: "flex", flexDirection: "column", height: "100%" }}>
              <div style={{ padding: "20px 20px 12px", display: "flex", alignItems: "center", gap: 12 }}>
                <Image
                  src="/zero-two.webp"
                  alt=""
                  width={40}
                  height={40}
                  style={{ borderRadius: "50%", boxShadow: "0 0 0 2px #e0457b", objectFit: "cover" }}
                />
                <div>
                  <Typography.Title level={4} style={{ color: "#ff8fb3", margin: 0, lineHeight: 1.2 }}>
                    Zero Two
                  </Typography.Title>
                  <Typography.Text style={{ color: "#bfb6c7" }}>Admin</Typography.Text>
                </div>
              </div>
              <Menu theme="dark" mode="inline" selectedKeys={[active]} items={NAV} style={{ background: "transparent", flex: 1 }} />
              <form action={logoutAction} style={{ padding: 16 }}>
                <Button htmlType="submit" icon={<LogoutOutlined />} block ghost>
                  Log out
                </Button>
              </form>
            </div>
          </Layout.Sider>
          <Layout.Content style={{ padding: 24, maxWidth: 1200, width: "100%" }}>{children}</Layout.Content>
        </Layout>
      </App>
    </ConfigProvider>
  );
}
