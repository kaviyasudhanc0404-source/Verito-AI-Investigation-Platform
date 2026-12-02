/**
 * lib/toast.tsx
 * -------------
 * Minimal global toasts: toast.error("…") / toast.success("…") / toast.info("…") from
 * anywhere, rendered by <Toaster /> (mounted once in the workspace). No dependency.
 */

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

type Kind = "error" | "success" | "info";
interface Toast {
  id: number;
  kind: Kind;
  text: string;
}

let nextId = 1;
let toasts: Toast[] = [];
const listeners = new Set<(items: Toast[]) => void>();

function publish() {
  for (const listener of listeners) listener(toasts);
}

function push(kind: Kind, text: string, ms = kind === "error" ? 7000 : 4000) {
  const item = { id: nextId++, kind, text };
  toasts = [...toasts.filter((t) => t.text !== text), item].slice(-4);
  publish();
  setTimeout(() => dismiss(item.id), ms);
}

function dismiss(id: number) {
  toasts = toasts.filter((t) => t.id !== id);
  publish();
}

export const toast = {
  error: (text: string) => push("error", text),
  success: (text: string) => push("success", text),
  info: (text: string) => push("info", text),
};

/** Turn any thrown value into a short user-facing message. */
export function messageOf(error: unknown, fallback = "Something went wrong."): string {
  if (error instanceof Error && error.message) return error.message;
  return fallback;
}

const STYLE: Record<Kind, { icon: typeof Info; tone: string }> = {
  error: { icon: AlertTriangle, tone: "border-red-500/30 text-red-200" },
  success: { icon: CheckCircle2, tone: "border-[color:var(--clear)]/30 text-[color:var(--clear)]" },
  info: { icon: Info, tone: "border-white/15 text-foreground/85" },
};

export function Toaster() {
  const [items, setItems] = useState<Toast[]>(toasts);
  useEffect(() => {
    listeners.add(setItems);
    return () => {
      listeners.delete(setItems);
    };
  }, []);
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed bottom-4 right-4 z-[100] flex w-[min(380px,calc(100vw-2rem))] flex-col gap-2"
    >
      <AnimatePresence initial={false}>
        {items.map((item) => {
          const { icon: Icon, tone } = STYLE[item.kind];
          return (
            <motion.div
              key={item.id}
              initial={{ opacity: 0, y: 12, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 8 }}
              className={`pointer-events-auto flex items-start gap-2 rounded-xl border bg-[color:var(--popover)]/95 px-3 py-2.5 text-sm shadow-2xl backdrop-blur ${tone}`}
            >
              <Icon className="mt-0.5 h-4 w-4 shrink-0" />
              <span className="min-w-0 flex-1 leading-snug">{item.text}</span>
              <button
                onClick={() => dismiss(item.id)}
                className="shrink-0 opacity-60 transition hover:opacity-100"
                aria-label="Dismiss"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
