import { motion } from "framer-motion";
import { useEffect, useMemo, useState } from "react";
import { Glyph } from "@/components/brand/Glyph";
import {
  AGENT_FLOW,
  AGENTS,
  FINISHED_STATUSES,
  SETTLED_STATUSES,
  type AgentDef,
  type AgentId,
  type AgentRun,
  type AgentStatus,
} from "@/lib/investigation";

/*
 * The live case board: every agent is a polaroid pinned to a felt board. Red thread
 * is strung as work hands off, a desk lamp follows whoever is working, and a rubber
 * stamp lands when an agent settles. Wide containers get a 1000 × 640 board with the
 * case note pinned in its open corner; phones and tablets a compact 3-column board
 * (the note sits beside or above it).
 */

type Pins = Record<AgentId, { x: number; y: number; tilt: number }>;
interface BoardLayout {
  /** Board space; (x, y) in `pin` is where a card's pin sits. */
  w: number;
  h: number;
  pin: Pins;
  /** Card width, and the lamp's size and drop below the pin. */
  card: string;
  lamp: string;
  lampDrop: number;
  sag: number;
  note: boolean;
  /** Where the rubber stamp lands on a card. */
  stamp: string;
}

const WIDE_PINS: Pins = {
  collector: { x: 95, y: 40, tilt: -3 },
  analyzer: { x: 275, y: 72, tilt: 2.5 },
  planner: { x: 455, y: 30, tilt: -1.5 },
  timeline: { x: 640, y: 26, tilt: 2 },
  linker: { x: 640, y: 262, tilt: -2.5 },
  validator: { x: 838, y: 140, tilt: 3 },
  researcher: { x: 850, y: 418, tilt: -2 },
  challenger: { x: 655, y: 452, tilt: 2.5 },
  subject: { x: 450, y: 420, tilt: -3 },
  report: { x: 225, y: 440, tilt: 1.5 },
};

// Three columns that snake down the board; the parallel pair (Timeline, Linker) share a row.
const NARROW_PINS: Pins = {
  collector: { x: 62, y: 22, tilt: -3 },
  analyzer: { x: 180, y: 34, tilt: 2 },
  planner: { x: 298, y: 20, tilt: -2 },
  validator: { x: 62, y: 186, tilt: 2.5 },
  linker: { x: 180, y: 176, tilt: -2 },
  timeline: { x: 298, y: 190, tilt: 3 },
  researcher: { x: 62, y: 344, tilt: -2 },
  challenger: { x: 180, y: 334, tilt: 2.5 },
  subject: { x: 298, y: 348, tilt: -3 },
  report: { x: 180, y: 500, tilt: 1.5 },
};

const WIDE: BoardLayout = {
  w: 1000,
  h: 640,
  pin: WIDE_PINS,
  card: "w-[14.5%]",
  lamp: "h-[70%] w-[46%]",
  lampDrop: 80,
  sag: 30,
  note: true,
  stamp: "bottom-[7%] right-[5%] text-[clamp(8px,0.95cqw,11px)]",
};
const NARROW: BoardLayout = {
  w: 360,
  h: 632,
  pin: NARROW_PINS,
  card: "w-[30%]",
  lamp: "h-[36%] w-[72%]",
  lampDrop: 56,
  sag: 16,
  note: false,
  stamp: "bottom-[36%] right-[6%] text-[8px]", // on the photo: the caption stays readable
};

const STAMP: Partial<Record<AgentStatus, { label: string; ink: string }>> = {
  done: { label: "Cleared", ink: "oklch(0.42 0.12 155)" },
  completed_with_warnings: { label: "Noted", ink: "oklch(0.55 0.16 52)" },
  completed_with_fallback: { label: "Fallback", ink: "oklch(0.55 0.16 52)" },
  failed: { label: "Void", ink: "oklch(0.5 0.2 27)" },
  skipped: { label: "N/A", ink: "oklch(0.5 0.01 var(--hue))" },
  blocked: { label: "Held", ink: "oklch(0.5 0.01 var(--hue))" },
};

const CAPTION: Record<AgentStatus, string> = {
  idle: "pending",
  running: "working…",
  done: "done",
  completed_with_warnings: "warnings",
  completed_with_fallback: "fallback",
  failed: "failed",
  skipped: "skipped",
  blocked: "blocked",
};

const SEGMENT: Record<AgentStatus, string> = {
  idle: "bg-white/10",
  running: "bg-[color:var(--signal)] animate-pulse",
  done: "bg-[color:var(--clear)]",
  completed_with_warnings: "bg-orange-400",
  completed_with_fallback: "bg-orange-400",
  failed: "bg-[color:var(--thread-glow)]",
  skipped: "bg-white/25",
  blocked: "bg-white/25",
};

const isSettled = (s?: AgentStatus) => !!s && SETTLED_STATUSES.includes(s);
const isFinished = (s?: AgentStatus) => !!s && FINISHED_STATUSES.includes(s);

function lastLine(run?: AgentRun) {
  return run?.lines[run.lines.length - 1]?.text ?? "";
}

function focusNotes(id: AgentId) {
  document.getElementById(`agent-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
}

/** Types the text out, restarting whenever it changes. */
function Typewriter({ text }: { text: string }) {
  const [n, setN] = useState(0);
  useEffect(() => {
    setN(0);
    if (!text) return;
    const id = window.setInterval(
      () =>
        setN((v) => {
          if (v >= text.length) window.clearInterval(id);
          return Math.min(v + 2, text.length);
        }),
      22,
    );
    return () => window.clearInterval(id);
  }, [text]);
  return <span className="caret">{text.slice(0, n)}</span>;
}

function Stamp({ status, className = "" }: { status: AgentStatus; className?: string }) {
  const stamp = STAMP[status];
  if (!stamp) return null;
  return (
    <span
      key={status}
      className={`stamp ${className}`}
      style={{ color: stamp.ink, ["--rot" as string]: "-9deg" }}
    >
      {stamp.label}
    </span>
  );
}

/** The "photo" on a polaroid: the agent's glyph, under a scanner while it works. */
function Exposure({
  agent,
  status,
  className,
}: {
  agent: AgentDef;
  status: AgentStatus;
  className: string;
}) {
  const running = status === "running";
  return (
    <div
      className={`relative grid place-items-center overflow-hidden bg-[oklch(0.19_0.01_var(--hue))] ${className}`}
      style={{
        background: running
          ? "radial-gradient(circle at 50% 40%, color-mix(in oklch, var(--signal) 40%, transparent), oklch(0.17 0.01 var(--hue)) 70%)"
          : undefined,
      }}
    >
      <Glyph
        name={agent.id}
        className={`h-1/2 w-1/2 transition-colors ${
          running
            ? "text-[color:var(--signal-glow)]"
            : isSettled(status)
              ? "text-foreground/80"
              : "text-foreground/30"
        }`}
      />
      {running && (
        <span className="absolute inset-x-0 top-0 h-[2px] animate-scan-y bg-[color:var(--signal-glow)] shadow-[0_0_10px_var(--signal)]" />
      )}
    </div>
  );
}

// ── Status summary (shared by both layouts) ─────────────────────────────────

export function BoardStatus({ runs, className = "" }: { runs: AgentRun[]; className?: string }) {
  const total = runs.length || AGENTS.length;
  const settled = runs.filter((r) => isSettled(r.status)).length;
  const failed = runs.some((r) => r.status === "failed");
  const blocked = runs.some((r) => r.status === "blocked");
  const working = runs.find((r) => r.status === "running");
  const agent = AGENTS.find((a) => a.id === working?.id);
  const complete = runs.every((r) => isFinished(r.status) || r.status === "skipped");

  const label = failed
    ? "Investigation failed"
    : blocked
      ? "Investigation blocked"
      : complete
        ? "Case closed"
        : working
          ? "Investigation live"
          : "Awaiting dispatch";

  return (
    <div className={className}>
      <div className="flex items-end gap-3">
        <span className="headline text-5xl leading-none text-foreground">
          {String(settled).padStart(2, "0")}
        </span>
        <div className="pb-1">
          <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-foreground/45">
            of {total} agents filed
          </div>
          <div
            className={`mt-0.5 font-mono text-[10.5px] uppercase tracking-[0.22em] ${
              failed ? "text-[color:var(--thread-glow)]" : "text-[color:var(--signal)]"
            }`}
          >
            {label}
          </div>
        </div>
      </div>
      <div className="mt-3 flex gap-1" aria-hidden>
        {AGENTS.map((a) => {
          const st = runs.find((r) => r.id === a.id)?.status ?? "idle";
          return <span key={a.id} className={`h-1 flex-1 rounded-full ${SEGMENT[st]}`} />;
        })}
      </div>
      <div
        className="mt-3 min-h-[2.6em] font-mono text-[11.5px] leading-snug text-foreground/70"
        aria-live="polite"
      >
        {working && agent ? (
          <>
            <span className="text-[color:var(--signal)]">{agent.short.toUpperCase()} › </span>
            <Typewriter text={lastLine(working) || agent.role} />
          </>
        ) : (
          <span className="text-foreground/40">
            {complete ? "All findings are on file." : "The board updates as agents report."}
          </span>
        )}
      </div>
    </div>
  );
}

// ── Wide layout: the board ──────────────────────────────────────────────────

function thread(layout: BoardLayout, a: AgentId, b: AgentId) {
  const p = layout.pin[a];
  const q = layout.pin[b];
  const sag = layout.sag + Math.hypot(q.x - p.x, q.y - p.y) * 0.12;
  return `M${p.x},${p.y} Q${(p.x + q.x) / 2},${(p.y + q.y) / 2 + sag} ${q.x},${q.y}`;
}

function Board({ runs, layout }: { runs: AgentRun[]; layout: BoardLayout }) {
  const { w: W, h: H, pin: PIN } = layout;
  const status = useMemo(
    () => Object.fromEntries(runs.map((r) => [r.id, r.status])) as Record<AgentId, AgentStatus>,
    [runs],
  );
  const lit =
    runs.find((r) => r.status === "running")?.id ??
    (runs.every((r) => isSettled(r.status)) ? "report" : null);

  return (
    <div
      className="board relative w-full overflow-hidden rounded-[26px]"
      style={{ aspectRatio: `${W} / ${H}` }}
    >
      {/* desk lamp */}
      {lit && (
        <motion.div
          className={`pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 rounded-full ${layout.lamp}`}
          style={{
            background: "radial-gradient(closest-side, oklch(0.9 0.06 75 / 0.24), transparent)",
          }}
          initial={false}
          animate={{
            left: `${(PIN[lit].x / W) * 100}%`,
            top: `${((PIN[lit].y + layout.lampDrop) / H) * 100}%`,
          }}
          transition={{ type: "spring", stiffness: 50, damping: 16 }}
        />
      )}

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden
      >
        {AGENT_FLOW.map(([a, b]) => {
          const d = thread(layout, a, b);
          const live = isSettled(status[a]) && status[b] === "running";
          const strung = isFinished(status[b]);
          const dead = status[b] === "failed" || status[b] === "skipped" || status[b] === "blocked";
          return (
            <g key={`${a}-${b}`}>
              <path
                d={d}
                fill="none"
                stroke="oklch(1 0 0 / 0.13)"
                strokeWidth={1.2}
                strokeDasharray="3 7"
              />
              {(live || strung) && (
                <motion.path
                  id={`t-${a}-${b}`}
                  d={d}
                  fill="none"
                  stroke="var(--thread-glow)"
                  strokeWidth={2.2}
                  strokeLinecap="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: live ? 1.6 : 0.9, ease: "easeInOut" }}
                  style={{ filter: "drop-shadow(0 2px 2px oklch(0 0 0 / 0.6))" }}
                />
              )}
              {dead && (
                <path
                  d={d}
                  fill="none"
                  stroke="oklch(1 0 0 / 0.25)"
                  strokeWidth={1.4}
                  strokeDasharray="2 5"
                />
              )}
              {live && (
                <circle
                  r={4}
                  fill="oklch(0.97 0.03 85)"
                  style={{ filter: "drop-shadow(0 0 6px var(--signal))" }}
                >
                  <animateMotion dur="1.6s" repeatCount="indefinite">
                    <mpath href={`#t-${a}-${b}`} />
                  </animateMotion>
                </circle>
              )}
            </g>
          );
        })}
      </svg>

      {AGENTS.map((agent, i) => {
        const run = runs.find((r) => r.id === agent.id);
        const st = run?.status ?? "idle";
        const p = PIN[agent.id];
        const running = st === "running";
        return (
          <motion.button
            key={agent.id}
            type="button"
            onClick={() => focusNotes(agent.id)}
            title={`${agent.name} — ${run?.reason || agent.role}`}
            initial={{ opacity: 0, y: -16 }}
            animate={{
              opacity: st === "idle" ? 0.5 : 1,
              y: 0,
              rotate: running ? 0 : p.tilt,
              scale: running ? 1.06 : 1,
            }}
            transition={{ delay: i * 0.04, type: "spring", stiffness: 160, damping: 18 }}
            whileHover={{ rotate: 0, scale: 1.08, zIndex: 30 }}
            className={`absolute z-10 -translate-x-1/2 text-left ${layout.card}`}
            style={{ left: `${(p.x / W) * 100}%`, top: `${(p.y / H) * 100}%` }}
          >
            <span
              className={`pin absolute -top-[7px] left-1/2 z-10 -translate-x-1/2 ${running ? "live" : ""}`}
            />
            <div
              className={`paper relative rounded-[3px] p-[6%] pb-[5%] ${running ? "signal-glow" : ""}`}
            >
              <span
                className="absolute right-[7%] top-0 h-[5px] w-[24%] rounded-b-[2px]"
                style={{ background: agent.tone }}
                aria-hidden
              />
              <Exposure agent={agent} status={st} className="aspect-[4/3]" />
              <div className="mt-[6%] flex items-baseline gap-1.5">
                <span className="font-mono text-[9px] opacity-50">
                  {String(i + 1).padStart(2, "0")}
                </span>
                <span className="truncate font-serif text-[clamp(13px,1.35cqw,17px)] leading-none">
                  {agent.short}
                </span>
              </div>
              <div className="mt-[3%] truncate font-mono text-[8.5px] uppercase tracking-[0.14em] opacity-55">
                {CAPTION[st]}
              </div>
              <Stamp status={st} className={`absolute ${layout.stamp}`} />
            </div>
          </motion.button>
        );
      })}

      {/* the case note in the open corner of the board */}
      {layout.note && (
        <div className="absolute left-[3%] top-[42%] w-[33%] rounded-xl border border-white/10 bg-[oklch(0.15_0.01_var(--hue)/0.85)] p-4 backdrop-blur-sm">
          <BoardStatus runs={runs} />
        </div>
      )}
    </div>
  );
}

// ── Narrow layout: the compact board, with the case note beside it (tablets) or above it ──

export function CaseBoard({ runs }: { runs: AgentRun[] }) {
  return (
    <section aria-label="Live case board" className="@container">
      <div className="hidden @4xl:block">
        <Board runs={runs} layout={WIDE} />
      </div>
      <div className="grid grid-cols-1 gap-3 @2xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)] @2xl:items-start @2xl:gap-4 @4xl:hidden">
        <div className="float-panel relative overflow-hidden rounded-[22px] p-4 @2xl:sticky @2xl:top-4">
          <BoardStatus runs={runs} />
          <p className="mt-3 border-t border-white/[0.07] pt-3 text-[11.5px] leading-snug text-foreground/45">
            Tap a card to read that agent's field notes.
          </p>
        </div>
        <div className="mx-auto w-full max-w-[26rem]">
          <Board runs={runs} layout={NARROW} />
        </div>
      </div>
    </section>
  );
}
