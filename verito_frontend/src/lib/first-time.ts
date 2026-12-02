import { useCallback, useEffect, useState } from "react";

/**
 * True once, until dismissed: a first-time tip remembered in this browser under `key`.
 * Storage errors (private mode) just mean the tip may show again.
 */
export function useFirstTime(key: string, enabled = true, delay = 1200): [boolean, () => void] {
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (!enabled) return;
    try {
      if (localStorage.getItem(key) === "seen") return;
    } catch {
      /* storage unavailable: show it this once */
    }
    const id = window.setTimeout(() => setShow(true), delay);
    return () => window.clearTimeout(id);
  }, [key, enabled, delay]);

  const dismiss = useCallback(() => {
    setShow(false);
    try {
      localStorage.setItem(key, "seen");
    } catch {
      /* ignore */
    }
  }, [key]);

  return [show, dismiss];
}
