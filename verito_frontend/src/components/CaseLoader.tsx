import { motion } from "framer-motion";

// Concentric ridges of a print, inner to outer.
const RIDGES = [
  "M30 34c0-2 1-3.4 2.6-3.4s2.6 1.4 2.6 3.4v5",
  "M26.5 40c.6-2.4.5-4.6.5-6.2 0-3.6 2.4-6.2 5.6-6.2s5.6 2.6 5.6 6.2c0 3-.3 6-1.1 8.8",
  "M23.2 38.6c.4-1.6.6-3.2.6-4.8 0-5.4 3.8-9.4 8.8-9.4s8.8 4 8.8 9.4c0 4.6-.7 9-2.2 12.6",
  "M20.4 36c.2-.8.3-1.5.3-2.2 0-7.2 5.2-12.6 11.9-12.6S44.5 26.6 44.5 33.8c0 5.6-.9 10.8-2.8 15",
  "M18 29.8c1.9-6.6 7.6-11.4 14.6-11.4 8.6 0 15.1 6.8 15.1 15.4 0 3.2-.3 6.2-.8 9",
  "M17.6 23.6c3.4-5 9-8.4 15-8.4 6.2 0 11.6 3.2 15 8.2",
  "M21.4 15.4c3.4-2 7.2-3.2 11.2-3.2s7.8 1.2 11.2 3.2",
  "M28.6 46.4c-.8 2.6-2 5-3.6 7",
  "M34.6 44.4c-.6 4-1.8 7.6-3.8 10.6",
];

/** Loading state: a latent print developing under the scanner. */
export function CaseLoader({ label, compact = false }: { label: string; compact?: boolean }) {
  return (
    <div
      className={`flex items-center ${compact ? "gap-3" : "flex-col gap-5"}`}
      role="status"
      aria-live="polite"
    >
      <div
        className={`relative shrink-0 overflow-hidden border border-white/[0.08] bg-white/[0.02] ${compact ? "h-10 w-10 rounded-xl" : "h-24 w-24 rounded-3xl"}`}
      >
        <svg viewBox="0 0 64 64" className="absolute inset-0 h-full w-full" aria-hidden>
          {RIDGES.map((d, i) => (
            <motion.path
              key={i}
              d={d}
              fill="none"
              stroke="var(--uv)"
              strokeWidth="1.6"
              strokeLinecap="round"
              initial={{ pathLength: 0, opacity: 0.2 }}
              animate={{ pathLength: [0, 1, 1, 0], opacity: [0.2, 1, 1, 0.2] }}
              transition={{
                duration: 3.2,
                times: [0, 0.4, 0.8, 1],
                delay: i * 0.12,
                repeat: Infinity,
                ease: "easeInOut",
              }}
            />
          ))}
        </svg>
        {/* scanner beam */}
        <motion.span
          className="absolute inset-x-0 h-6 bg-gradient-to-b from-transparent via-[color:var(--uv)]/25 to-transparent"
          animate={{ top: ["-25%", "100%"] }}
          transition={{ duration: 1.6, repeat: Infinity, ease: "linear" }}
          aria-hidden
        />
      </div>
      <div className="font-mono text-[10.5px] uppercase tracking-[0.24em] text-foreground/55">
        {label}
        <span className="caret" />
      </div>
    </div>
  );
}

/** Full-screen version, used while a route loads. */
export function PageLoader() {
  return (
    <div className="grid min-h-[100svh] place-items-center">
      <CaseLoader label="Dusting for prints" />
    </div>
  );
}
