import { AnimatePresence, motion } from "framer-motion";
import type { ReactNode } from "react";

const ARROW = {
  right: "-right-[7px] top-1/2 -translate-y-1/2 border-r border-t",
  top: "-top-[7px] right-6 border-l border-t",
  bottom: "-bottom-[7px] left-1/2 -translate-x-1/2 border-b border-r",
  "bottom-end": "-bottom-[7px] right-[22px] border-b border-r",
} as const;
const ENTER = {
  right: { x: 24 },
  top: { y: -10 },
  bottom: { y: 10 },
  "bottom-end": { y: 10 },
} as const;

/**
 * A small pointer card next to a control people tend to miss. Position it with `className`:
 * on the screen (default), or `anchored` inside the control's own relative wrapper.
 */
export function CoachMark({
  show,
  side,
  anchored = false,
  className,
  icon,
  title,
  children,
  actions,
  label,
}: {
  show: boolean;
  /** Where the arrow points: at a control to the card's right, above it, or below it. */
  side: keyof typeof ARROW;
  anchored?: boolean;
  className: string;
  icon?: ReactNode;
  title: string;
  children: ReactNode;
  actions: ReactNode;
  label: string;
}) {
  return (
    <AnimatePresence>
      {show && (
        <motion.div
          initial={{ opacity: 0, ...ENTER[side] }}
          animate={{ opacity: 1, x: 0, y: 0 }}
          exit={{ opacity: 0, ...ENTER[side] }}
          transition={{ type: "spring", stiffness: 260, damping: 26 }}
          className={`float-panel ${anchored ? "absolute" : "fixed"} z-40 rounded-2xl p-4 text-left ${className}`}
          role="dialog"
          aria-label={label}
        >
          <span
            className={`absolute h-3.5 w-3.5 rotate-45 border-white/[0.09] bg-[oklch(0.19_0.008_var(--hue))] ${ARROW[side]}`}
            aria-hidden
          />
          <div className="flex items-start gap-3">
            {icon}
            <div className="min-w-0">
              <div className="font-[family-name:var(--font-heading)] text-[15px] font-semibold tracking-tight">
                {title}
              </div>
              <div className="mt-1 text-[13px] leading-relaxed text-foreground/60">{children}</div>
            </div>
          </div>
          <div className="mt-3.5 flex items-center justify-end gap-2">{actions}</div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** The quiet "not now" action of a coach mark. */
export function CoachDismiss({
  onClick,
  children = "Later",
}: {
  onClick: () => void;
  children?: ReactNode;
}) {
  return (
    <button
      onClick={onClick}
      className="rounded-full px-3 py-1.5 text-xs text-foreground/50 transition hover:bg-white/[0.06] hover:text-foreground"
    >
      {children}
    </button>
  );
}
