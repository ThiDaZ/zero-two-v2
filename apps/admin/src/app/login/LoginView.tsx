"use client";

import { LockOutlined, UserOutlined } from "@ant-design/icons";
import { Alert, Button, Card, Form, Input, Typography } from "antd";
import Image from "next/image";
import { startTransition, useActionState, useEffect } from "react";
import { loginAction, type LoginState } from "@/server/auth";
import styles from "./login.module.css";

interface Values {
  username: string;
  password: string;
}

export function LoginView({ next, locked }: { next: string; locked: boolean }) {
  const [form] = Form.useForm<Values>();
  const [state, formAction, pending] = useActionState<LoginState, FormData>(loginAction, {});

  // After a failed try: clear the password and put the cursor back there.
  useEffect(() => {
    if (!state.error) return;
    form.setFieldValue("password", "");
    form.getFieldInstance("password")?.focus?.();
  }, [state, form]);

  const onFinish = (values: Values) => {
    const data = new FormData();
    data.set("username", values.username.trim());
    data.set("password", values.password);
    data.set("next", next);
    startTransition(() => formAction(data));
  };

  return (
    <main className={styles.page}>
      <Card className={styles.card} variant="borderless">
        <div className={styles.brand}>
          <Image src="/zero-two.webp" alt="Zero Two" width={96} height={96} priority className={styles.avatar} />
          <Typography.Title level={2} className={styles.title}>
            ZERO TWO <span className={styles.dot}>·</span> <span className={styles.sub}>Admin</span>
          </Typography.Title>
          <Typography.Paragraph className={styles.tagline}>
            Hmm? You want in? Prove you&apos;re my Darling~
          </Typography.Paragraph>
        </div>

        {locked && (
          <Alert
            type="warning"
            showIcon
            className={styles.alert}
            message="Admin is locked"
            description="Set ADMIN_PASSWORD and ADMIN_SESSION_SECRET (32+ characters) in the root .env, then restart."
          />
        )}
        {!locked && state.error && <Alert type="error" showIcon className={styles.alert} message={state.error} />}

        <Form<Values>
          form={form}
          layout="vertical"
          requiredMark={false}
          disabled={locked || pending}
          onFinish={onFinish}
          size="large"
        >
          <Form.Item
            label="Username"
            name="username"
            normalize={(v: string) => v.replace(/\s/g, "")}
            rules={[{ required: true, whitespace: true, message: "Enter your username" }]}
          >
            <Input prefix={<UserOutlined />} autoComplete="username" autoFocus maxLength={256} />
          </Form.Item>
          <Form.Item label="Password" name="password" rules={[{ required: true, message: "Enter your password" }]}>
            <Input.Password prefix={<LockOutlined />} autoComplete="current-password" maxLength={256} />
          </Form.Item>
          <Button type="primary" htmlType="submit" block loading={pending} className={styles.submit}>
            {pending ? "Checking…" : "Log in"}
          </Button>
        </Form>

        <Typography.Text className={styles.footnote}>You&apos;ll stay signed in on this browser for 7 days.</Typography.Text>
      </Card>
    </main>
  );
}
