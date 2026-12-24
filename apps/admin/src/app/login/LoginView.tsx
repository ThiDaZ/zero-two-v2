"use client";

import { DiscordFilled } from "@ant-design/icons";
import { Alert, Button, Form, Input } from "antd";
import Image from "next/image";
import { startTransition, useActionState, useEffect } from "react";
import { useFormStatus } from "react-dom";
import { discordLoginAction, loginAction, type LoginState } from "@/server/auth";
import styles from "./login.module.css";

interface Values {
  username: string;
  password: string;
}

function DiscordButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="primary" size="large" htmlType="submit" block loading={pending} icon={<DiscordFilled />} className={styles.submit}>
      Log in with Discord
    </Button>
  );
}

export interface LoginViewProps {
  next: string;
  /** Which ways to sign in are switched on. */
  discord: boolean;
  password: boolean;
  /** Why the last Discord login or page visit ended up here. */
  error?: string;
}

export function LoginView({ next, discord, password, error }: LoginViewProps) {
  const [form] = Form.useForm<Values>();
  const [state, formAction, pending] = useActionState<LoginState, FormData>(loginAction, {});

  // After a failed try: clear the password and put the cursor back there.
  useEffect(() => {
    if (!state.error) return;
    form.setFieldValue("password", "");
    form.getFieldInstance("password")?.focus?.();
  }, [state, form]);

  const locked = !discord && !password;
  const shownError = state.error ?? error;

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
                  No way to sign in is set up. Add the Discord login or password settings from <code>.env.example</code>, then restart.
                </>
              }
            />
          )}
          {!locked && shownError && <Alert type="error" className={styles.alert} title={shownError} />}

          {discord && (
            <form action={discordLoginAction}>
              <input type="hidden" name="next" value={next} />
              <DiscordButton />
            </form>
          )}
          {discord && password && <p className={styles.or}>or with the emergency password</p>}

          {password && (
            <Form<Values>
              form={form}
              layout="vertical"
              requiredMark={false}
              disabled={pending}
              onFinish={onFinish}
              size="large"
            >
              <Form.Item
                label="Username"
                name="username"
                normalize={(v: string) => v.replace(/\s/g, "")}
                rules={[{ required: true, whitespace: true, message: "Enter your username" }]}
              >
                <Input autoComplete="username" autoFocus={!discord} maxLength={256} spellCheck={false} />
              </Form.Item>
              <Form.Item label="Password" name="password" rules={[{ required: true, message: "Enter your password" }]}>
                <Input.Password autoComplete="current-password" maxLength={256} />
              </Form.Item>
              <Button type={discord ? "default" : "primary"} htmlType="submit" block loading={pending} className={styles.submit}>
                Sign in
              </Button>
            </Form>
          )}

          {!locked && (
            <p className={styles.footnote}>Stays signed in on this device until you&apos;ve been away for 7 days, 30 days at most.</p>
          )}
        </div>
      </section>
    </main>
  );
}
