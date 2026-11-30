import { motion } from "framer-motion";
import { useId } from "react";

/**
 * The VERITO mark: a lens with two red threads pinned into a "V" — separate clues
 * converging on one point of truth.
 */
export function VeritoMark({ className = "h-8 w-8", animate = false }) {
  const id = useId();
  const draw = (delay: number) =>
    animate
      ? {
          initial: { pathLength: 0 },
          animate: { pathLength: 1 },
          transition: { delay, duration: 0.9, ease: [0.6, 0, 0.2, 1] as const },
        }
      : {};
  const pop = (delay: number) =>
    animate
      ? {
          initial: { scale: 0 },
          animate: { scale: 1 },
          transition: { delay, type: "spring" as const, stiffness: 400, damping: 14 },
        }
      : {};

  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <defs>
        <linearGradient id={`${id}-ring`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.94 0.08 88)" />
          <stop offset="1" stopColor="oklch(0.7 0.13 70)" />
        </linearGradient>
        <radialGradient id={`${id}-glass`} cx=".35" cy=".3" r=".8">
          <stop offset="0" stopColor="oklch(0.8 0.13 76 / 0.22)" />
          <stop offset="1" stopColor="oklch(0.8 0.13 76 / 0)" />
        </radialGradient>
      </defs>
      <circle cx="20" cy="20" r="17" fill={`url(#${id}-glass)`} />
      <motion.circle
        cx="20"
        cy="20"
        r="17"
        fill="none"
        stroke={`url(#${id}-ring)`}
        strokeWidth="2"
        {...draw(0)}
      />
      <motion.path
        d="M10.5 12.5 Q15 21 20 28"
        fill="none"
        stroke="var(--thread-glow)"
        strokeWidth="1.8"
        strokeLinecap="round"
        {...draw(0.35)}
      />
      <motion.path
        d="M29.5 12.5 Q25 21 20 28"
        fill="none"
        stroke="var(--thread-glow)"
        strokeWidth="1.8"
        strokeLinecap="round"
        {...draw(0.5)}
      />
      <motion.circle cx="10.5" cy="12.5" r="2.4" fill="oklch(0.88 0.1 84)" {...pop(0.25)} />
      <motion.circle cx="29.5" cy="12.5" r="2.4" fill="oklch(0.88 0.1 84)" {...pop(0.4)} />
      <motion.circle cx="20" cy="28" r="3" fill="var(--thread-glow)" {...pop(1.1)} />
      <circle cx="19" cy="27" r=".9" fill="white" opacity=".6" />
    </svg>
  );
}

const SIZES = {
  sm: { mark: "h-7 w-7", text: "text-[26px]" },
  md: { mark: "h-10 w-10", text: "text-4xl" },
  lg: { mark: "h-14 w-14", text: "text-6xl" },
} as const;

export function VeritoWordmark({
  size = "sm",
  animate = false,
}: {
  size?: keyof typeof SIZES;
  animate?: boolean;
}) {
  const s = SIZES[size];
  return (
    <span className="inline-flex items-center gap-2.5" aria-label="Verito">
      <VeritoMark className={s.mark} animate={animate} />
      <motion.span
        initial={animate ? { opacity: 0, x: -6 } : false}
        animate={{ opacity: 1, x: 0 }}
        transition={{ delay: 0.3, duration: 0.6 }}
        className={`headline ${s.text} leading-none text-foreground`}
      >
        verito<span className="text-[color:var(--thread-glow)]">.</span>
      </motion.span>
    </span>
  );
}
