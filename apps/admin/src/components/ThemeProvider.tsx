"use client";

import { App, ConfigProvider, theme, type ThemeConfig } from "antd";
import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { resolveTheme, writeThemeCookies, type ResolvedTheme, type ThemeChoice } from "@/lib/theme";

const shared: ThemeConfig["token"] = { fontSize: 15, borderRadius: 8 };

/** AntD theme per mode; colours mirror the --zt-* tokens in globals.css. */
function antdTheme(mode: ResolvedTheme): ThemeConfig {
  const dark = mode === "dark";
  const c = dark
    ? { primary: "#ec5f91", link: "#f38bb0", text: "#efe9ed", text2: "#9d939f", border: "#2e2831", layout: "#141115", container: "#1e1a20", elevated: "#26212a", hover: "#262028" }
    : { primary: "#e0457b", link: "#b8336a", text: "#1d1a1f", text2: "#6f6672", border: "#ece6e9", layout: "#f7f4f5", container: "#ffffff", elevated: "#ffffff", hover: "#fbf7f9" };
  return {
    algorithm: dark ? theme.darkAlgorithm : theme.defaultAlgorithm,
    token: {
      ...shared,
      colorPrimary: c.primary,
      colorLink: c.link,
      colorText: c.text,
      colorTextSecondary: c.text2,
      colorBorderSecondary: c.border,
      colorBgLayout: c.layout,
      colorBgContainer: c.container,
      colorBgElevated: c.elevated,
    },
    components: {
      Table: {
        headerBg: "transparent",
        headerColor: c.text2,
        headerSplitColor: "transparent",
        headerSortActiveBg: "transparent",
        headerSortHoverBg: "transparent",
        bodySortBg: "transparent",
        rowHoverBg: c.hover,
        colorBgContainer: "transparent",
      },
      Tooltip: { fontSize: 13 },
    },
  };
}

interface ThemeState {
  choice: ThemeChoice;
  resolved: ResolvedTheme;
  setChoice: (c: ThemeChoice) => void;
}

const ThemeContext = createContext<ThemeState | null>(null);

export function useTheme(): ThemeState {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error("useTheme must be used inside <ThemeProvider>");
  return ctx;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

export function ThemeProvider({
  initialChoice,
  initialResolved,
  children,
}: {
  initialChoice: ThemeChoice;
  initialResolved: ResolvedTheme;
  children: React.ReactNode;
}) {
  const [choice, setChoiceState] = useState(initialChoice);
  const [resolved, setResolved] = useState(initialResolved);

  // Follow the OS while on "system"; react to it changing live.
  useEffect(() => {
    const mq = window.matchMedia(DARK_QUERY);
    const update = () => setResolved(resolveTheme(choice, mq.matches));
    update();
    if (choice !== "system") return;
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, [choice]);

  // Apply to <html> (drives the --zt-* CSS tokens) and remember it.
  useEffect(() => {
    const el = document.documentElement;
    el.dataset.theme = resolved;
    el.style.colorScheme = resolved;
    writeThemeCookies(choice, resolved);
  }, [choice, resolved]);

  const setChoice = useCallback((c: ThemeChoice) => setChoiceState(c), []);
  const value = useMemo(() => ({ choice, resolved, setChoice }), [choice, resolved, setChoice]);
  const config = useMemo(() => antdTheme(resolved), [resolved]);

  return (
    <ThemeContext.Provider value={value}>
      <ConfigProvider theme={config}>
        <App>{children}</App>
      </ConfigProvider>
    </ThemeContext.Provider>
  );
}
