import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ChevronDown } from "lucide-react";
import { Glyph } from "@/components/brand/Glyph";
import { AGENTS, FINISHED_STATUSES, type AgentLine, type AgentRun } from "@/lib/investigation";

const LINE_TONE: Record<AgentLine["kind"], { glyph: string; tone: string }> = {
  ok: { glyph: "✓", tone: "text-[color:var(--clear)]" },
  error: { glyph: "×", tone: "text-[color:var(--thread-glow)]" },
  warn: { glyph: "!", tone: "text-orange-300" },
  scan: { glyph: "›", tone: "text-[color:var(--signal)]" },
  info: { glyph: "›", tone: "text-foreground/40" },
};

const STATUS_STYLE: Record<AgentRun["status"], { label: string; chip: string; icon: string }> = {
  done: {
    label: "Cleared",
    chip: "bg-[color:var(--clear)]/10 text-[color:var(--clear)]",
    icon: "border-[color:var(--clear)]/30 text-[color:var(--clear)]",
  },
  completed_with_warnings: {
    label: "Warnings",
    chip: "bg-orange-400/10 text-orange-300",
    icon: "border-orange-400/30 text-orange-300",
  },
  completed_with_fallback: {
    label: "Used fallback",
    chip: "bg-orange-400/10 text-orange-300",
    icon: "border-orange-400/30 text-orange-300",
  },
  failed: {
    label: "Failed",
    chip: "bg-[color:var(--thread)]/15 text-[color:var(--thread-glow)]",
    icon: "border-[color:var(--thread)]/40 text-[color:var(--thread-glow)]",
  },
  skipped: {
    label: "Skipped",
    chip: "bg-white/5 text-foreground/45",
    icon: "border-white/10 text-foreground/35",
  },
  blocked: {
    label: "Blocked",
    chip: "bg-white/10 text-foreground/60",
    icon: "border-white/15 text-foreground/55",
  },
  running: {
    label: "Working",
    chip: "bg-[color:var(--signal)]/15 text-[color:var(--signal)]",
    icon: "border-[color:var(--signal)]/50 text-[color:var(--signal)] animate-pulse-node",
  },
  idle: {
    label: "Queued",
    chip: "bg-white/5 text-foreground/45",
    icon: "border-white/10 text-foreground/35",
  },
};

function AgentCard({ run, index }: { run: AgentRun; index: number }) {
  const meta = AGENTS.find((agent) => agent.id === run.id) ?? AGENTS[0];
  const [open, setOpen] = useState(run.status === "running");
  // Follow the run: open while an agent works, fold it away when it finishes (failures stay open).
  useEffect(() => {
    if (run.status === "running" || run.status === "failed") setOpen(true);
    else if (FINISHED_STATUSES.includes(run.status)) setOpen(false);
  }, [run.status]);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [run.lines.length]);

  const style = STATUS_STYLE[run.status];
  const running = run.status === "running";

  return (
    <motion.div
      id={`agent-${run.id}`}
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      className={`glass relative scroll-mt-24 overflow-hidden rounded-2xl ${running ? "signal-glow" : ""}`}
    >
      {running && (
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px overflow-hidden">
          <div className="h-px w-1/3 animate-laser bg-gradient-to-r from-transparent via-[color:var(--signal)] to-transparent" />
        </div>
      )}
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="flex w-full items-center gap-3 p-3.5 text-left md:p-4"
      >
        <div
          className={`grid h-10 w-10 shrink-0 place-items-center rounded-xl border bg-white/[0.02] ${style.icon}`}
        >
          <Glyph name={meta.id} className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-[10px] text-foreground/35">
              {String(index + 1).padStart(2, "0")}
            </span>
            <span className="truncate text-sm font-medium">{meta.name}</span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.16em] ${style.chip}`}
            >
              {style.label}
            </span>
          </div>
          <div className="mt-0.5 truncate text-xs text-muted-foreground">
            {(run.status === "skipped" || run.status === "blocked") && run.reason
              ? run.reason
              : meta.role}
          </div>
        </div>
        {run.summary.length > 0 && (
          <div className="hidden shrink-0 gap-1 md:flex">
            {run.summary.slice(0, 2).map((s, i) => (
              <span
                key={i}
                className="rounded-md border border-white/10 bg-white/[0.03] px-2 py-1 text-[10px] text-foreground/65"
              >
                {s}
              </span>
            ))}
          </div>
        )}
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-foreground/40 transition ${open ? "rotate-180" : ""}`}
        />
      </button>

      <AnimatePresence initial={false}>
        {open && run.lines.length > 0 && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            className="overflow-hidden"
          >
            <div
              ref={scrollRef}
              className="max-h-64 space-y-1 overflow-y-auto border-t border-white/5 bg-black/25 px-4 py-3.5 md:px-5"
            >
              {run.lines.map((l, i) => (
                <div
                  key={i}
                  className="flex items-start gap-2 font-mono text-[12px] leading-relaxed"
                >
                  <span className={`mt-px w-3 shrink-0 ${LINE_TONE[l.kind].tone}`}>
                    {LINE_TONE[l.kind].glyph}
                  </span>
                  <span className="text-foreground/80">{l.text}</span>
                </div>
              ))}
              {running && <div className="caret pt-0.5 font-mono text-[12px] text-foreground/40" />}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </motion.div>
  );
}

/** Field notes: each agent's own log, folded away once it is done. */
export function AgentStream({ runs }: { runs: AgentRun[] }) {
  return (
    <div className="space-y-3">
      {runs.map((r, i) => (
        <AgentCard key={r.id} run={r} index={i} />
      ))}
    </div>
  );
}
