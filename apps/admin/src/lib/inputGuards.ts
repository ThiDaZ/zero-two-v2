/**
 * Keystroke- and paste-level guards for number inputs. AntD's InputNumber only
 * fixes invalid values on blur, so these stop them from being typed at all.
 */
import type { ClipboardEvent, KeyboardEvent } from "react";

const NAV_KEYS = /^(Backspace|Delete|Tab|Arrow\w+|Home|End|Enter|Escape)$/;

/** The input's value if `insert` replaced the current selection. */
function nextValue(el: HTMLInputElement, insert: string): string {
  const start = el.selectionStart ?? el.value.length;
  const end = el.selectionEnd ?? el.value.length;
  return el.value.slice(0, start) + insert + el.value.slice(end);
}

function guard(isValid: (next: string) => boolean, charOk: (key: string) => boolean) {
  return {
    onKeyDown: (e: KeyboardEvent<HTMLInputElement>) => {
      if (e.ctrlKey || e.metaKey || NAV_KEYS.test(e.key)) return;
      if (!charOk(e.key) || !isValid(nextValue(e.currentTarget, e.key))) e.preventDefault();
    },
    onPaste: (e: ClipboardEvent<HTMLInputElement>) => {
      if (!isValid(nextValue(e.currentTarget, e.clipboardData.getData("text").trim()))) e.preventDefault();
    },
  };
}

/** Whole numbers from 0 to `max`. */
export const digitsUpTo = (max: number) => guard((v) => /^\d*$/.test(v) && (v === "" || Number(v) <= max), (k) => /^[0-9]$/.test(k));

/** Amounts like 0.25: digits, one dot, at most `decimals` decimals, never above `max`. */
export const moneyUpTo = (max: number, decimals = 2) =>
  guard((v) => new RegExp(`^\\d*(\\.\\d{0,${decimals}})?$`).test(v) && (v === "" || v === "." || Number(v) <= max), (k) => /^[0-9.]$/.test(k));
