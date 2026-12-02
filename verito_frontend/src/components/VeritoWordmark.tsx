import { Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { useId } from "react";

/**
 * The VERITO mark: a detective's fedora resting on a magnifying lens, with the "V"
 * showing through the glass. Parchment hat, red band, brass rim over UV glass, red "V".
 */
export function VeritoMark({ className = "h-8 w-8", animate = false }) {
  const id = useId();
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <defs>
        <linearGradient id={`${id}-hat`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="oklch(0.96 0.02 88)" />
          <stop offset="1" stopColor="oklch(0.8 0.03 80)" />
        </linearGradient>
        <linearGradient id={`${id}-lens`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.9 0.09 75)" />
          <stop offset="1" stopColor="oklch(0.6 0.11 50)" />
        </linearGradient>
        <radialGradient id={`${id}-glass`} cx=".4" cy=".35" r=".75">
          <stop offset="0" stopColor="color-mix(in oklch, var(--uv) 38%, transparent)" />
          <stop offset="1" stopColor="color-mix(in oklch, var(--uv) 5%, transparent)" />
        </radialGradient>
        <clipPath id={`${id}-clip`}>
          <circle cx="19" cy="23.5" r="7.2" />
        </clipPath>
      </defs>

      {/* handle */}
      <path
        d="M24.4 29 L32.5 37"
        stroke={`url(#${id}-hat)`}
        strokeWidth="3.4"
        strokeLinecap="round"
      />
      {/* lens */}
      <circle cx="19" cy="23.5" r="7.2" fill={`url(#${id}-glass)`} />
      <circle cx="19" cy="23.5" r="7.2" fill="none" stroke={`url(#${id}-lens)`} strokeWidth="2.4" />
      <path
        d="M15.6 20.6 L19 26.6 L22.4 20.6"
        fill="none"
        stroke="var(--signal-glow)"
        strokeWidth="1.9"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* glint */}
      <g clipPath={`url(#${id}-clip)`}>
        <motion.rect
          x={animate ? -4 : 11}
          y="12"
          width="3"
          height="24"
          fill="white"
          opacity=".35"
          transform="rotate(25 19 23.5)"
          animate={animate ? { attrX: [-4, 34] } : undefined}
          transition={
            animate
              ? { duration: 1.6, repeat: Infinity, repeatDelay: 3.2, ease: "easeInOut" }
              : undefined
          }
        />
      </g>
      {/* fedora */}
      <path
        d="M9 14.2 C9 7.4 12.2 4.6 15.4 5.4 C17 5.8 17.8 7.1 19 7.1 C20.2 7.1 21 5.8 22.6 5.4 C25.8 4.6 29 7.4 29 14.2 Z"
        fill={`url(#${id}-hat)`}
      />
      <path d="M9.3 11.6 H28.7 V13.9 H9.3 Z" fill="var(--thread-glow)" />
      <path d="M3 15.6 C9 13.2 29 13.2 35 15.6 C29 16.9 9 16.9 3 15.6 Z" fill={`url(#${id}-hat)`} />
    </svg>
  );
}

const SIZES = {
  sm: { mark: "h-8 w-8", text: "text-[15px]" },
  md: { mark: "h-11 w-11", text: "text-xl" },
  lg: { mark: "h-14 w-14", text: "text-3xl" },
} as const;

export function VeritoWordmark({
  size = "sm",
  animate = false,
  showText = true,
}: {
  size?: keyof typeof SIZES;
  animate?: boolean;
  showText?: boolean;
}) {
  const s = SIZES[size];
  return (
    <span className="inline-flex items-center gap-2.5" aria-label="Verito">
      <VeritoMark className={s.mark} animate={animate} />
      {showText && (
        <span
          className={`font-[family-name:var(--font-heading)] ${s.text} font-semibold leading-none tracking-[0.32em] text-foreground`}
        >
          VERITO
        </span>
      )}
    </span>
  );
}

/** The brand, linked to the home page — use wherever the logo appears. */
export function HomeLogo({
  showText = true,
  animate = false,
  className = "",
}: {
  showText?: boolean;
  animate?: boolean;
  className?: string;
}) {
  return (
    <Link to="/" aria-label="Verito — home" className={`inline-flex shrink-0 ${className}`}>
      {showText ? <VeritoWordmark animate={animate} /> : <VeritoMark animate={animate} />}
    </Link>
  );
}
