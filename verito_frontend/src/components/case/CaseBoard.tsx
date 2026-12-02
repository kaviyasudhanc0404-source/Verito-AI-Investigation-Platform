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
 * stamp lands when an agent settles. Narrow containers get the same story as a
 * vertical thread.
 */

// Board space: 1000 × 640. (x, y) is where the card's pin sits.
const W = 1000;
const H = 640;
const PIN: Record<AgentId, { x: number; y: number; tilt: number }> = {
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

function thread(a: AgentId, b: AgentId) {
  const p = PIN[a];
  const q = PIN[b];
  const sag = 30 + Math.hypot(q.x - p.x, q.y - p.y) * 0.12;
  return `M${p.x},${p.y} Q${(p.x + q.x) / 2},${(p.y + q.y) / 2 + sag} ${q.x},${q.y}`;
}

function Board({ runs }: { runs: AgentRun[] }) {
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
          className="pointer-events-none absolute h-[70%] w-[46%] -translate-x-1/2 -translate-y-1/2 rounded-full"
          style={{
            background: "radial-gradient(closest-side, oklch(0.9 0.06 75 / 0.24), transparent)",
          }}
          initial={false}
          animate={{ left: `${(PIN[lit].x / W) * 100}%`, top: `${((PIN[lit].y + 80) / H) * 100}%` }}
          transition={{ type: "spring", stiffness: 50, damping: 16 }}
        />
      )}

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="pointer-events-none absolute inset-0 h-full w-full"
        aria-hidden
      >
        {AGENT_FLOW.map(([a, b]) => {
          const d = thread(a, b);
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
            className="absolute z-10 w-[14.5%] -translate-x-1/2 text-left"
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
              <Stamp
                status={st}
                className="absolute bottom-[7%] right-[5%] text-[clamp(8px,0.95cqw,11px)]"
              />
            </div>
          </motion.button>
        );
      })}

      {/* the case note in the open corner of the board */}
      <div className="absolute left-[3%] top-[42%] w-[33%] rounded-xl border border-white/10 bg-[oklch(0.15_0.01_var(--hue)/0.85)] p-4 backdrop-blur-sm">
        <BoardStatus runs={runs} />
      </div>
    </div>
  );
}

// ── Narrow layout: a vertical thread ────────────────────────────────────────

function ThreadList({ runs }: { runs: AgentRun[] }) {
  return (
    <div className="space-y-4">
      <div className="glass rounded-2xl p-4">
        <BoardStatus runs={runs} />
      </div>
      <ol className="relative space-y-3 pl-7">
        <span className="absolute bottom-4 left-[9px] top-4 w-px bg-[color:var(--thread)]/50" />
        {AGENTS.map((agent, i) => {
          const run = runs.find((r) => r.id === agent.id);
          const st = run?.status ?? "idle";
          const running = st === "running";
          return (
            <motion.li
              key={agent.id}
              initial={{ opacity: 0, x: -8 }}
              animate={{ opacity: st === "idle" ? 0.55 : 1, x: 0 }}
              transition={{ delay: i * 0.03 }}
              className="relative"
            >
              <span className={`pin absolute -left-[25px] top-4 ${running ? "live" : ""}`} />
              <button
                type="button"
                onClick={() => focusNotes(agent.id)}
                className={`paper relative flex w-full items-center gap-3 overflow-hidden rounded-[4px] p-2 pl-3 pr-3 text-left ${running ? "signal-glow" : ""}`}
              >
                <span
                  className="absolute inset-y-0 left-0 w-1"
                  style={{ background: agent.tone }}
                  aria-hidden
                />
                <Exposure agent={agent} status={st} className="h-12 w-14 shrink-0 rounded-[2px]" />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline gap-1.5">
                    <span className="font-mono text-[9px] opacity-50">
                      {String(i + 1).padStart(2, "0")}
                    </span>
                    <span className="truncate font-serif text-[17px] leading-tight">
                      {agent.name}
                    </span>
                  </div>
                  <div className="mt-0.5 truncate text-[11.5px] opacity-60">
                    {running ? lastLine(run) || agent.role : run?.reason || agent.role}
                  </div>
                </div>
                <Stamp status={st} className="shrink-0 text-[9.5px]" />
              </button>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}

export function CaseBoard({ runs }: { runs: AgentRun[] }) {
  return (
    <section aria-label="Live case board" className="@container">
      <div className="hidden @4xl:block">
        <Board runs={runs} />
      </div>
      <div className="@4xl:hidden">
        <ThreadList runs={runs} />
      </div>
    </section>
  );
}
