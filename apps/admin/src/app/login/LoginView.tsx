"use client";

import { Alert, Button, Form, Input } from "antd";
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
      <aside className={styles.portrait} aria-hidden="true">
        <Image src="/zero-two-portrait.webp" alt="" fill priority sizes="(max-width: 899px) 0px, 50vw" className={styles.portraitImg} />
        <figure className={styles.caption}>
          <span className={styles.code}>Code 002</span>
          <blockquote>Hmm? You want in? Prove you&apos;re my Darling.</blockquote>
        </figure>
      </aside>

      <section className={styles.panel}>
        <div className={styles.form}>
          <header className={styles.header}>
            <Image src="/zero-two.webp" alt="" width={40} height={40} className={styles.mark} />
            <p className={styles.eyebrow}>Zero Two · Admin</p>
            <h1 className={styles.title}>Sign in</h1>
            <p className={styles.lede}>Members, memories and relationships.</p>
          </header>

          {locked && (
            <Alert
              type="warning"
              className={styles.alert}
              title="Admin is locked"
              description={
                <>
                  Set <code>ADMIN_PASSWORD</code> and <code>ADMIN_SESSION_SECRET</code> in the root <code>.env</code>, then restart.
                </>
              }
            />
          )}
          {!locked && state.error && <Alert type="error" className={styles.alert} title={state.error} />}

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
              <Input autoComplete="username" autoFocus maxLength={256} spellCheck={false} />
            </Form.Item>
            <Form.Item label="Password" name="password" rules={[{ required: true, message: "Enter your password" }]}>
              <Input.Password autoComplete="current-password" maxLength={256} />
            </Form.Item>
            <Button type="primary" htmlType="submit" block loading={pending} className={styles.submit}>
              Sign in
            </Button>
          </Form>

          <p className={styles.footnote}>Stays signed in on this device until you&apos;ve been away for 7 days, 30 days at most.</p>
        </div>
      </section>
    </main>
  );
}
