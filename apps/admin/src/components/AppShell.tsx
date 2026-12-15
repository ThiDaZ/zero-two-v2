"use client";

import { HeartOutlined, TeamOutlined } from "@ant-design/icons";
import { App, ConfigProvider, Layout, Menu, Typography } from "antd";
import Link from "next/link";
import { usePathname } from "next/navigation";

const NAV = [
  { key: "/users", icon: <TeamOutlined />, label: <Link href="/users">Members</Link> },
  { key: "/persona", icon: <HeartOutlined />, label: <Link href="/persona">Persona</Link> },
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const active = NAV.find((n) => pathname.startsWith(n.key))?.key ?? "/users";

  return (
    <ConfigProvider
      theme={{
        token: { colorPrimary: "#e0457b", fontSize: 15, borderRadius: 8 },
        components: { Layout: { siderBg: "#1f1a24", headerBg: "#ffffff" } },
      }}
    >
      <App>
        <Layout style={{ minHeight: "100vh" }}>
          <Layout.Sider width={220} breakpoint="lg" collapsedWidth={0}>
            <div style={{ padding: "20px 20px 12px" }}>
              <Typography.Title level={4} style={{ color: "#ff8fb3", margin: 0 }}>
                Zero Two
              </Typography.Title>
              <Typography.Text style={{ color: "#bfb6c7" }}>Admin</Typography.Text>
            </div>
            <Menu theme="dark" mode="inline" selectedKeys={[active]} items={NAV} style={{ background: "transparent" }} />
          </Layout.Sider>
          <Layout.Content style={{ padding: 24, maxWidth: 1200, width: "100%" }}>{children}</Layout.Content>
        </Layout>
      </App>
    </ConfigProvider>
  );
}
