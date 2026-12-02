import { motion, useMotionValue, useSpring, useTransform, type MotionValue } from "framer-motion";
import type { ReactNode } from "react";
import { Glyph } from "./brand/Glyph";

/** Board space is 100 × 80 (aspect 5:4); card positions are percentages of the board. */
interface Pinned {
  id: string;
  x: number;
  y: number;
  w: number;
  tilt: number;
  depth: number;
  mobile?: boolean;
  body: ReactNode;
}

const CENTER = { x: 50, y: 33 };

const CARDS: Pinned[] = [
  {
    id: "cctv",
    x: 4,
    y: 6,
    w: 30,
    tilt: -6,
    depth: 1.2,
    mobile: true,
    body: (
      <div className="paper rounded-[3px] p-[5%] pb-[3%]">
        <div
          className="relative aspect-[4/3] overflow-hidden bg-[oklch(0.2_0.01_var(--hue))]"
          style={{
            background:
              "radial-gradient(circle at 74% 22%, oklch(0.9 0.1 82 / 0.75), transparent 22%), radial-gradient(ellipse 90% 60% at 74% 100%, oklch(0.5 0.06 70 / 0.5), transparent 70%), linear-gradient(180deg, oklch(0.22 0.01 var(--hue)), oklch(0.12 0.01 var(--hue)))",
          }}
        >
          <svg viewBox="0 0 40 30" className="absolute inset-0 h-full w-full" aria-hidden>
            <path d="M29 4v26" stroke="oklch(0.35 0.01 var(--hue))" strokeWidth="0.8" />
            <path
              d="M12 30v-8.5c0-1.6.9-2.6 2-3 -1-.5-1.5-1.4-1.5-2.4a2.5 2.5 0 0 1 5 0c0 1-.5 1.9-1.5 2.4 1.1.4 2 1.4 2 3V30z M11.6 13.6h6.8 M13 13.6l.6-2.4h3l.6 2.4"
              fill="oklch(0.06 0.01 var(--hue))"
              stroke="oklch(0.06 0.01 var(--hue))"
              strokeWidth="0.6"
            />
          </svg>
          <span className="absolute left-[5%] top-[6%] font-mono text-[clamp(6px,1.1vw,9px)] text-white/70">
            ● REC CAM-09
          </span>
          <div className="absolute inset-x-0 top-0 h-px animate-scan-y bg-white/40" />
        </div>
        <div className="mt-[4%] font-hand text-[clamp(11px,1.6vw,17px)] leading-none">
          Dock 9 · 21:42
        </div>
      </div>
    ),
  },
  {
    id: "statement",
    x: 63,
    y: 4,
    w: 33,
    tilt: 4,
    depth: 0.8,
    mobile: true,
    body: (
      <div className="paper rounded-[3px] p-[7%]">
        <div className="font-mono text-[clamp(6px,0.9vw,9px)] tracking-[0.2em] opacity-60">
          STATEMENT · E-003
        </div>
        <p className="mt-[5%] font-serif text-[clamp(11px,1.5vw,16px)] italic leading-snug">
          “I left the warehouse{" "}
          <mark className="bg-[oklch(0.88_0.16_95/0.7)] px-0.5 text-inherit">before nine</mark>.”
        </p>
        <div className="mt-[6%] space-y-1 opacity-40">
          <div className="h-[2px] w-full bg-current" />
          <div className="h-[2px] w-4/5 bg-current" />
        </div>
      </div>
    ),
  },
  {
    id: "chat",
    x: 37,
    y: 5,
    w: 22,
    tilt: 3,
    depth: 0.5,
    body: (
      <div className="rounded-lg border border-white/10 bg-[oklch(0.21_0.01_var(--hue))] p-[8%] shadow-xl">
        <div className="font-mono text-[clamp(6px,0.8vw,8.5px)] tracking-[0.18em] text-[color:var(--clear)]">
          CHAT · MAR 14 · 22:03
        </div>
        <div className="mt-[8%] rounded-md rounded-tl-none bg-white/8 px-[8%] py-[6%] text-[clamp(8px,1vw,11px)] leading-snug text-foreground/85">
          move the pallets tonight. not on the log.
        </div>
      </div>
    ),
  },
  {
    id: "invoice",
    x: 4,
    y: 52,
    w: 28,
    tilt: 5,
    depth: 1,
    mobile: true,
    body: (
      <div className="paper relative rounded-[3px] p-[7%] font-mono text-[clamp(7px,0.95vw,10px)] leading-relaxed">
        <div className="truncate tracking-[0.2em] opacity-60">INV-2291</div>
        <div className="mt-[6%] flex justify-between">
          <span>Qty</span>
          <span>400</span>
        </div>
        <div className="flex justify-between">
          <span>Amount</span>
          <span>$48,200</span>
        </div>
        <div className="flex justify-between">
          <span>Delivery note</span>
          <span className="text-[color:var(--thread)]">none</span>
        </div>
        <span
          className="stamp mt-[6%] text-[clamp(8px,1.1vw,12px)] text-[oklch(0.5_0.2_27)]"
          style={{ ["--rot" as string]: "-6deg" }}
        >
          PAID
        </span>
      </div>
    ),
  },
  {
    id: "note",
    x: 68,
    y: 55,
    w: 27,
    tilt: -4,
    depth: 1.4,
    mobile: true,
    body: (
      <div
        className="p-[9%] font-hand text-[clamp(13px,1.9vw,21px)] leading-[1.05] text-[oklch(0.25_0.03_70)] shadow-xl"
        style={{ background: "linear-gradient(170deg, oklch(0.93 0.13 98), oklch(0.86 0.14 92))" }}
      >
        Gap: 21:10 → 21:52
        <br />
        who signed out?
      </div>
    ),
  },
  {
    id: "print",
    x: 5,
    y: 37,
    w: 24,
    tilt: -2,
    depth: 0.6,
    body: (
      <div className="flex items-center gap-[8%] rounded-lg border border-white/10 bg-[oklch(0.2_0.01_var(--hue))] p-[6%] shadow-xl">
        <Glyph name="fingerprint" className="h-auto w-[30%] shrink-0 text-[color:var(--clear)]" />
        <div className="font-mono text-[clamp(6px,0.8vw,8.5px)] leading-snug tracking-[0.16em] text-foreground/55">
          PARTIAL PRINT
          <br />
          E-011
        </div>
      </div>
    ),
  },
];

function Card({
  card,
  px,
  py,
}: {
  card: Pinned;
  px: MotionValue<number>;
  py: MotionValue<number>;
}) {
  const x = useTransform(px, (v) => v * card.depth * 18);
  const y = useTransform(py, (v) => v * card.depth * 14);
  const i = CARDS.indexOf(card);
  return (
    <motion.div
      initial={{ opacity: 0, y: 24, rotate: card.tilt * 2, scale: 0.92 }}
      animate={{ opacity: 1, y: 0, rotate: card.tilt, scale: 1 }}
      transition={{ delay: 0.35 + i * 0.12, type: "spring", stiffness: 140, damping: 16 }}
      className={`absolute z-10 ${card.mobile ? "" : "hidden sm:block"}`}
      style={{ left: `${card.x}%`, top: `${(card.y / 80) * 100}%`, width: `${card.w}%` }}
    >
      <motion.div style={{ x, y }} className="relative">
        <span className="pin absolute -top-[7px] left-1/2 z-10 -translate-x-1/2" />
        {card.body}
      </motion.div>
    </motion.div>
  );
}

function threadPath(c: Pinned) {
  const sx = c.x + c.w / 2;
  const sy = c.y + 0.6;
  const mx = (sx + CENTER.x) / 2;
  const my = (sy + CENTER.y) / 2 + 7;
  return `M${sx},${sy} Q${mx},${my} ${CENTER.x},${CENTER.y}`;
}

export function HeroBoard({ compact = false }: { compact?: boolean }) {
  const rawX = useMotionValue(0);
  const rawY = useMotionValue(0);
  const px = useSpring(rawX, { stiffness: 60, damping: 18 });
  const py = useSpring(rawY, { stiffness: 60, damping: 18 });

  return (
    <div
      onPointerMove={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        const fx = (e.clientX - r.left) / r.width;
        const fy = (e.clientY - r.top) / r.height;
        rawX.set(fx - 0.5);
        rawY.set(fy - 0.5);
        e.currentTarget.style.setProperty("--lx", `${fx * 100}%`);
        e.currentTarget.style.setProperty("--ly", `${fy * 100}%`);
      }}
      onPointerLeave={() => {
        rawX.set(0);
        rawY.set(0);
      }}
      className={`board relative aspect-[5/4] w-full select-none overflow-hidden rounded-[22px] ${compact ? "" : "md:rounded-[28px]"}`}
      aria-label="Illustration: evidence pinned to a case board and connected by red thread"
      role="img"
    >
      {/* desk-lamp pool that follows the pointer */}
      <div
        className="pointer-events-none absolute inset-0 transition-[background] duration-300"
        style={{
          background:
            "radial-gradient(circle at var(--lx, 62%) var(--ly, 24%), oklch(0.92 0.06 80 / 0.2), transparent 42%)",
        }}
      />

      <svg
        viewBox="0 0 100 80"
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden
      >
        {CARDS.map((c, i) => {
          const d = threadPath(c);
          return (
            <g key={c.id} className={c.mobile ? "" : "max-sm:hidden"}>
              <motion.path
                id={`hb-${c.id}`}
                d={d}
                fill="none"
                stroke="var(--thread-glow)"
                strokeWidth="0.35"
                strokeLinecap="round"
                initial={{ pathLength: 0, opacity: 0 }}
                animate={{ pathLength: 1, opacity: 0.9 }}
                transition={{ delay: 1.2 + i * 0.18, duration: 1.1, ease: "easeInOut" }}
                style={{ filter: "drop-shadow(0 0.4px 0.4px oklch(0 0 0 / 0.6))" }}
              />
              <circle r="0.7" fill="oklch(0.95 0.08 85)" opacity="0.9">
                <animateMotion
                  dur={`${3 + i * 0.4}s`}
                  begin={`${2.4 + i * 0.3}s`}
                  repeatCount="indefinite"
                  keyPoints="0;1"
                  keyTimes="0;1"
                  calcMode="linear"
                >
                  <mpath href={`#hb-${c.id}`} />
                </animateMotion>
              </circle>
            </g>
          );
        })}
      </svg>

      {CARDS.map((c) => (
        <Card key={c.id} card={c} px={px} py={py} />
      ))}

      {/* The finding everything converges on */}
      <motion.div
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ delay: 2.1, type: "spring", stiffness: 160, damping: 14 }}
        className="absolute z-20 w-[34%] -translate-x-1/2"
        style={{ left: `${CENTER.x}%`, top: `${(CENTER.y / 80) * 100}%` }}
      >
        <span className="pin absolute -top-[7px] left-1/2 z-10 -translate-x-1/2" />
        <div className="paper relative rotate-[-1.5deg] rounded-[3px] p-[7%] shadow-2xl">
          <div className="font-mono text-[clamp(6px,0.85vw,9px)] tracking-[0.2em] opacity-60">
            FINDING · F-01
          </div>
          <div className="mt-[4%] font-serif text-[clamp(14px,2.2vw,24px)] leading-[1.05]">
            Paid for, never delivered.
          </div>
          <div className="mt-[5%] text-[clamp(8px,1vw,11px)] opacity-70">
            Invoice, CCTV &amp; statement agree.
          </div>
          <span
            className="stamp mt-[6%] text-[clamp(7px,0.95vw,10px)] text-[oklch(0.42_0.12_155)]"
            style={{ ["--rot" as string]: "-4deg", animationDelay: "2.6s" }}
          >
            Corroborated
          </span>
        </div>
      </motion.div>
    </div>
  );
}
