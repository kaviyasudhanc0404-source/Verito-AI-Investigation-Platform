/**
 * The signed-in user's daily allowance and storage use, shared by every component that shows
 * it (Investigation: runs left, Ask: questions left, Overview: storage meter). Call
 * refreshUsage() after an action that spends some of it.
 */

import { useEffect, useSyncExternalStore } from "react";
import { usageApi } from "./api";
import type { Allowance, Usage } from "./investigation";

let current: Usage | null = null;
let loading: Promise<void> | null = null;
const listeners = new Set<() => void>();

export function refreshUsage(): Promise<void> {
  loading ??= usageApi
    .get()
    .then((next) => {
      current = next;
      listeners.forEach((notify) => notify());
    })
    .catch(() => undefined) // keep the last known value; the server enforces the limits anyway
    .finally(() => {
      loading = null;
    });
  return loading;
}

function subscribe(notify: () => void) {
  listeners.add(notify);
  return () => listeners.delete(notify);
}

export function useUsage(): Usage | null {
  const usage = useSyncExternalStore(
    subscribe,
    () => current,
    () => null,
  );
  useEffect(() => {
    if (!current) void refreshUsage();
  }, []);
  return usage;
}

/** "2 of 3 runs left today" — or null when there is no limit. */
export function allowanceText(a: Allowance | undefined, noun: string): string | null {
  if (!a || !a.limit) return null;
  if (a.left) return `${a.left} of ${a.limit} ${noun} left today`;
  const at = a.resets_at
    ? new Date(a.resets_at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : "tomorrow";
  return `Daily limit of ${a.limit} ${noun} reached — more at ${at}`;
}

export const exhausted = (a: Allowance | undefined) => !!a && a.limit > 0 && a.left === 0;
