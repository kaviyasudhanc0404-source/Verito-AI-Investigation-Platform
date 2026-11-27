import { useEffect, useMemo, useRef, useState } from "react";
import { motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  Ban,
  Brain,
  CheckCircle2,
  ChevronDown,
  CircleDot,
  Coins,
  Compass,
  GitFork,
  Loader2,
  Pause,
  Play,
  Plus,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Wrench,
} from "lucide-react";
import { AgentStream, agentIcon } from "@/components/AgentStream";
import { investigationsApi } from "@/lib/api";
import {
  AGENTS,
  FINISHED_STATUSES,
  type AgentRun,
  type AgentStatus,
  type CaseRecord,
  type Decision,
  type RunBudget,
} from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { allowanceText, exhausted, refreshUsage, useUsage } from "@/lib/usage";

// ── Layout of the orchestration graph ─────────────────────────────────────────

const COL = 112;
const NODE: Record<string, { x: number; y: number }> = {
  collector: { x: 0, y: 1 },
  analyzer: { x: 1, y: 1 },
  planner: { x: 2, y: 1 },
  timeline: { x: 3, y: 0 },
  linker: { x: 3, y: 2 },
  validator: { x: 4, y: 1 },
  researcher: { x: 5, y: 1 },
  challenger: { x: 6, y: 1 },
  subject: { x: 7, y: 1 },
  report: { x: 8, y: 1 },
};
const EDGES: [string, string][] = [
  ["collector", "analyzer"],
  ["analyzer", "planner"],
  ["planner", "timeline"],
  ["planner", "linker"],
  ["timeline", "validator"],
  ["linker", "validator"],
  ["validator", "researcher"],
  ["researcher", "challenger"],
  ["challenger", "subject"],
  ["subject", "report"],
];

const NODE_COLOR: Record<AgentStatus, { ring: string; fill: string; text: string }> = {
  idle: {
    ring: "rgba(255,255,255,0.15)",
    fill: "rgba(255,255,255,0.03)",
    text: "rgba(255,255,255,0.45)",
  },
  running: {
    ring: "var(--crimson-glow)",
    fill: "color-mix(in oklab, var(--crimson) 25%, transparent)",
    text: "#fff",
  },
  done: { ring: "rgb(52 211 153 / 0.7)", fill: "rgb(52 211 153 / 0.12)", text: "rgb(167 243 208)" },
  completed_with_warnings: {
    ring: "rgb(251 191 36 / 0.7)",
    fill: "rgb(251 191 36 / 0.1)",
    text: "rgb(253 230 138)",
  },
  completed_with_fallback: {
    ring: "rgb(251 191 36 / 0.7)",
    fill: "rgb(251 191 36 / 0.1)",
    text: "rgb(253 230 138)",
  },
  skipped: { ring: "rgba(255,255,255,0.18)", fill: "transparent", text: "rgba(255,255,255,0.35)" },
  failed: {
    ring: "rgb(248 113 113 / 0.8)",
    fill: "rgb(248 113 113 / 0.12)",
    text: "rgb(254 202 202)",
  },
  blocked: { ring: "rgba(255,255,255,0.12)", fill: "transparent", text: "rgba(255,255,255,0.3)" },
};

function point(id: string) {
  const n = NODE[id];
  return { x: 56 + n.x * COL, y: 30 + n.y * 46 };
}

export function AgentGraph({ runs }: { runs: AgentRun[] }) {
  const status = useMemo(() => Object.fromEntries(runs.map((r) => [r.id, r.status])), [runs]);
  const width = 56 * 2 + COL * 8;
  return (
    <div className="glass overflow-x-auto rounded-2xl px-2 py-3">
      <svg
        viewBox={`0 0 ${width} 150`}
        className="min-w-[760px]"
        role="img"
        aria-label="Agent orchestration graph"
      >
        {EDGES.map(([a, b]) => {
          const p = point(a);
          const q = point(b);
          const live =
            FINISHED_STATUSES.includes(status[a] as AgentStatus) && status[b] === "running";
          const done = FINISHED_STATUSES.includes(status[b] as AgentStatus);
          const mid = (p.x + q.x) / 2;
          return (
            <path
              key={`${a}-${b}`}
              d={`M${p.x + 17},${p.y} C${mid},${p.y} ${mid},${q.y} ${q.x - 17},${q.y}`}
              fill="none"
              stroke={
                live
                  ? "var(--crimson-glow)"
                  : done
                    ? "rgb(52 211 153 / 0.45)"
                    : "rgba(255,255,255,0.12)"
              }
              strokeWidth={live ? 2 : 1.25}
              strokeDasharray={live ? "5 5" : status[b] === "skipped" ? "3 4" : undefined}
            >
              {live && (
                <animate
                  attributeName="stroke-dashoffset"
                  from="20"
                  to="0"
                  dur="0.8s"
                  repeatCount="indefinite"
                />
              )}
            </path>
          );
        })}
        {AGENTS.map((agent) => {
          const { x, y } = point(agent.id);
          const st = (status[agent.id] ?? "idle") as AgentStatus;
          const color = NODE_COLOR[st];
          const Icon = agentIcon(agent.id);
          return (
            <g key={agent.id}>
              <title>{`${agent.name} — ${st.replace(/_/g, " ")}`}</title>
              {st === "running" && (
                <circle
                  cx={x}
                  cy={y}
                  r={17}
                  fill="none"
                  stroke="var(--crimson-glow)"
                  strokeOpacity={0.5}
                >
                  <animate
                    attributeName="r"
                    from="17"
                    to="26"
                    dur="1.4s"
                    repeatCount="indefinite"
                  />
                  <animate
                    attributeName="stroke-opacity"
                    from="0.6"
                    to="0"
                    dur="1.4s"
                    repeatCount="indefinite"
                  />
                </circle>
              )}
              <circle
                cx={x}
                cy={y}
                r={17}
                fill={color.fill}
                stroke={color.ring}
                strokeWidth={1.5}
                strokeDasharray={st === "skipped" ? "3 3" : undefined}
              />
              <Icon x={x - 8} y={y - 8} width={16} height={16} color={color.text} strokeWidth={2} />
              <text
                x={x}
                y={y + 31}
                textAnchor="middle"
                fontSize={10}
                fill={color.text}
                fontFamily="var(--font-mono)"
              >
                {agent.short.toUpperCase()}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// ── Orchestrator decisions ────────────────────────────────────────────────────

const DECISION_ICON: Record<string, { icon: typeof Brain; tone: string }> = {
  start: { icon: Play, tone: "text-[color:var(--gold)]" },
  dispatch: { icon: Sparkles, tone: "text-[color:var(--crimson-glow)]" },
  parallel: { icon: GitFork, tone: "text-sky-300" },
  budget: { icon: Coins, tone: "text-amber-300" },
  recover: { icon: Wrench, tone: "text-amber-300" },
  quality: { icon: ShieldCheck, tone: "text-emerald-300" },
  approval: { icon: Pause, tone: "text-[color:var(--gold)]" },
  stop: { icon: Ban, tone: "text-red-300" },
  done: { icon: CheckCircle2, tone: "text-emerald-300" },
};

export function OrchestratorFeed({ decisions, live }: { decisions: Decision[]; live: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [decisions.length]);
  return (
    <div className="glass flex min-h-0 flex-col rounded-2xl">
      <div className="flex items-center gap-2 border-b border-white/5 px-4 py-3">
        <Brain className="h-4 w-4 text-[color:var(--crimson-glow)]" />
        <div className="text-xs font-semibold tracking-widest text-foreground/70">
          ORCHESTRATOR DECISIONS
        </div>
        {live && (
          <span className="ml-auto h-1.5 w-1.5 animate-pulse rounded-full bg-[color:var(--crimson-glow)]" />
        )}
      </div>
      <div ref={scroller} className="max-h-72 space-y-2 overflow-y-auto px-4 py-3">
        {decisions.length === 0 ? (
          <p className="text-xs text-foreground/45">
            The orchestrator explains each choice here — which agents it dispatches, what it skips
            and why.
          </p>
        ) : (
          decisions.map((d, i) => {
            const style = DECISION_ICON[d.kind] ?? { icon: CircleDot, tone: "text-foreground/50" };
            const Icon = style.icon;
            return (
              <motion.div
                key={`${i}-${d.text}`}
                initial={{ opacity: 0, y: 4 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex gap-2 text-[13px] leading-snug"
              >
                <Icon className={`mt-0.5 h-3.5 w-3.5 shrink-0 ${style.tone}`} />
                <span className="text-foreground/85">{d.text}</span>
              </motion.div>
            );
          })
        )}
      </div>
    </div>
  );
}

// ── Budget ────────────────────────────────────────────────────────────────────

export function BudgetMeter({ budget }: { budget: RunBudget }) {
  if (!budget.limit) return null;
  const used = budget.used ?? 0;
  const pct = Math.min(100, Math.round((used / budget.limit) * 100));
  return (
    <div className="glass rounded-2xl px-4 py-3">
      <div className="flex items-center justify-between text-xs">
        <span className="flex items-center gap-1.5 font-semibold tracking-widest text-foreground/70">
          <Coins className="h-3.5 w-3.5 text-[color:var(--gold)]" /> AI BUDGET
        </span>
        <span className="font-mono text-foreground/60">
          {used.toLocaleString()} / {budget.limit.toLocaleString()} tokens
        </span>
      </div>
      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/5">
        <div
          className={`h-full rounded-full ${pct > 85 ? "bg-amber-400" : "bg-gradient-to-r from-[color:var(--crimson)] to-[color:var(--gold)]"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-1.5 text-[11px] text-foreground/45">
        {budget.calls ?? 0} AI calls
        {budget.cached ? ` · ${budget.cached} answered from cache (no tokens spent)` : ""}
      </div>
    </div>
  );
}

// ── Plan ──────────────────────────────────────────────────────────────────────

function PlanCard({ caseRec, onChanged }: { caseRec: CaseRecord; onChanged: () => void }) {
  // the live run's plan; for older or script-started runs, the plan saved with the report
  const plan = caseRec.run.plan.hypotheses?.length
    ? caseRec.run.plan
    : (caseRec.report?.run?.plan ?? {});
  const awaiting =
    caseRec.run.status === "awaiting_approval" || caseRec.status === "awaiting_approval";
  const [draft, setDraft] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    setDraft((plan.hypotheses ?? []).map((h) => h.statement));
  }, [plan.hypotheses]);
  if (!plan.hypotheses?.length) return null;

  const approve = async (edited: boolean) => {
    setBusy(true);
    try {
      await investigationsApi.approvePlan(
        caseRec.id,
        edited ? draft.filter((d) => d.trim()) : undefined,
      );
      toast.success("Plan approved — the agents are continuing.");
      onChanged();
    } catch (err) {
      toast.error(messageOf(err, "The plan could not be approved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className={`glass rounded-2xl p-5 ${awaiting ? "ring-1 ring-[color:var(--gold)]/40" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Compass className="h-4 w-4 text-[color:var(--gold)]" />
        <span className="text-xs font-semibold tracking-widest text-foreground/70">
          INVESTIGATION PLAN
        </span>
        {plan.case_type && (
          <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px]">
            {plan.case_type}
          </span>
        )}
        {plan.source === "rules" && (
          <span className="text-[11px] text-amber-300/80">rule-based plan</span>
        )}
        {plan.edited && (
          <span className="text-[11px] text-[color:var(--gold)]">edited by analyst</span>
        )}
      </div>
      {plan.objective && <p className="mt-2 text-sm text-foreground/85">{plan.objective}</p>}
      {awaiting ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs text-foreground/55">
            Review the hypotheses the agents will test. Edit, remove or add, then approve.
          </p>
          {draft.map((text, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="mt-2 font-mono text-[11px] text-[color:var(--gold)]">H{i + 1}</span>
              <textarea
                value={text}
                rows={2}
                onChange={(e) => setDraft((d) => d.map((v, j) => (j === i ? e.target.value : v)))}
                className="min-h-[44px] flex-1 resize-y rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm focus:border-[color:var(--gold)]/50 focus:outline-none"
              />
              <button
                onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}
                className="mt-1.5 grid h-8 w-8 place-items-center rounded-md text-foreground/50 hover:bg-white/5 hover:text-red-300"
                aria-label={`Remove hypothesis ${i + 1}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {draft.length < 6 && (
              <button
                onClick={() => setDraft((d) => [...d, ""])}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 py-1.5 text-xs hover:bg-white/5"
              >
                <Plus className="h-3.5 w-3.5" /> Add hypothesis
              </button>
            )}
            <button
              disabled={busy || !draft.some((d) => d.trim())}
              onClick={() => approve(true)}
              className="ml-auto inline-flex items-center gap-2 rounded-full bg-[color:var(--crimson)] px-4 py-2 text-xs font-semibold tracking-widest text-white hover:bg-[color:var(--crimson-glow)] disabled:opacity-40"
            >
              {busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              APPROVE &amp; CONTINUE
            </button>
          </div>
        </div>
      ) : (
        <ol className="mt-3 space-y-1.5">
          {plan.hypotheses.map((h) => (
            <li key={h.id} className="flex gap-2 text-sm">
              <span className="font-mono text-[11px] text-[color:var(--gold)]">{h.id}</span>
              <span className="text-foreground/85">{h.statement}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ── Run inspector ─────────────────────────────────────────────────────────────

export function RunInspector({ caseRec }: { caseRec: CaseRecord }) {
  const [open, setOpen] = useState(false);
  const diagnostics = caseRec.report?.diagnostics ?? {};
  const rows = AGENTS.flatMap((agent) => {
    const d = diagnostics[agent.id];
    return d ? [{ agent, d }] : [];
  });
  const notes = caseRec.report?.processing_notes ?? [];
  if (!rows.length && !notes.length) return null;
  const totals = rows.reduce(
    (acc, { d }) => ({
      ms: acc.ms + d.duration_ms,
      calls: acc.calls + d.llm.calls,
      tokens: acc.tokens + d.llm.prompt_tokens + d.llm.completion_tokens,
    }),
    { ms: 0, calls: 0, tokens: 0 },
  );
  return (
    <div className="glass rounded-2xl">
      <button
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-4 py-3 text-left"
      >
        <Activity className="h-4 w-4 text-[color:var(--crimson-glow)]" />
        <span className="text-xs font-semibold tracking-widest text-foreground/70">
          RUN INSPECTOR
        </span>
        <span className="ml-2 hidden font-mono text-[11px] text-foreground/45 sm:inline">
          {(totals.ms / 1000).toFixed(1)}s · {totals.calls} AI calls ·{" "}
          {totals.tokens.toLocaleString()} tokens
        </span>
        <ChevronDown
          className={`ml-auto h-4 w-4 text-foreground/50 transition ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="space-y-4 border-t border-white/5 px-4 py-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-xs">
              <thead className="text-foreground/45">
                <tr>
                  {["Agent", "Status", "Time", "AI calls", "Tokens", "Fallbacks", "Notes"].map(
                    (h) => (
                      <th key={h} className="pb-2 font-medium">
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-foreground/80">
                {rows.map(({ agent, d }) => (
                  <tr key={agent.id}>
                    <td className="py-1.5">{agent.name}</td>
                    <td>{d.status.replace(/_/g, " ")}</td>
                    <td className="font-mono">{(d.duration_ms / 1000).toFixed(1)}s</td>
                    <td className="font-mono">
                      {d.llm.calls}
                      {d.llm.failures ? (
                        <span className="text-amber-300"> ({d.llm.failures} failed)</span>
                      ) : null}
                    </td>
                    <td className="font-mono">
                      {(d.llm.prompt_tokens + d.llm.completion_tokens).toLocaleString()}
                    </td>
                    <td className="font-mono">{d.fallbacks}</td>
                    <td className="max-w-[220px] truncate text-foreground/50" title={d.reason}>
                      {d.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {notes.length > 0 && (
            <div>
              <div className="mb-1 text-[10px] font-semibold tracking-widest text-foreground/45">
                PROCESSING NOTES
              </div>
              <ul className="list-disc space-y-1 pl-4 text-xs text-foreground/65">
                {notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// ── The tab ───────────────────────────────────────────────────────────────────

export function InvestigationTab({
  caseRec,
  onRefresh,
  onOpenReport,
  onOpenOverview,
}: {
  caseRec: CaseRecord;
  onRefresh: () => void;
  onOpenReport: () => void;
  onOpenOverview: () => void;
}) {
  const [reviewPlan, setReviewPlan] = useState(false);
  const [busy, setBusy] = useState<"" | "start" | "resume" | "cancel">("");
  const usage = useUsage();
  const runsNote = allowanceText(usage?.runs, "runs");
  const noRuns = exhausted(usage?.runs);
  const runStatus = caseRec.run.status;
  const running = runStatus === "running" || caseRec.status === "processing";
  const started = runStatus !== "none" || caseRec.runs.some((r) => r.status !== "idle");

  const act = async (kind: "start" | "resume" | "cancel") => {
    setBusy(kind);
    try {
      if (kind === "start") {
        await investigationsApi.startRun(caseRec.id, reviewPlan);
        void refreshUsage();
      }
      if (kind === "resume") await investigationsApi.resumeRun(caseRec.id);
      if (kind === "cancel") await investigationsApi.cancelRun(caseRec.id);
      if (kind === "cancel") toast.info("Stopping the investigation…");
      onRefresh();
    } catch (err) {
      toast.error(messageOf(err));
    } finally {
      setBusy("");
    }
  };

  if (!caseRec.evidence.length) {
    return (
      <div className="glass rounded-2xl p-8 text-center">
        <AlertTriangle className="mx-auto mb-3 h-6 w-6 text-[color:var(--gold)]" />
        <div className="text-base font-semibold">Add evidence first</div>
        <p className="mt-1 text-sm text-muted-foreground">
          The agents investigate the files you upload. Add them in the Overview tab.
        </p>
        <button
          onClick={onOpenOverview}
          className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-xs font-semibold tracking-widest hover:bg-white/5"
        >
          GO TO OVERVIEW <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Controls */}
      {!started ? (
        <div className="glass relative overflow-hidden rounded-2xl p-6 md:p-8">
          <div
            className="pointer-events-none absolute inset-0 opacity-40"
            aria-hidden
            style={{
              background:
                "radial-gradient(60% 100% at 50% 0%, oklch(0.66 0.24 22 / 0.3), transparent 70%)",
            }}
          />
          <div className="relative">
            <div className="font-mono text-[10px] tracking-[0.3em] text-[color:var(--crimson-glow)]">
              READY TO INVESTIGATE
            </div>
            <h3 className="mt-2 text-xl font-semibold">
              {caseRec.evidence.length} file{caseRec.evidence.length === 1 ? "" : "s"} ready for the
              agents
            </h3>
            <p className="mt-1 max-w-2xl text-sm text-foreground/70">
              The orchestrator reads every file, plans hypotheses, dispatches ten specialised
              agents, validates every finding against the evidence and writes a report you can act
              on.
            </p>
            <label className="mt-5 flex w-fit cursor-pointer items-center gap-3 text-sm">
              <span
                role="switch"
                aria-checked={reviewPlan}
                tabIndex={0}
                onKeyDown={(e) => (e.key === " " || e.key === "Enter") && setReviewPlan((v) => !v)}
                onClick={() => setReviewPlan((v) => !v)}
                className={`relative h-5 w-9 rounded-full transition ${reviewPlan ? "bg-[color:var(--gold)]/70" : "bg-white/15"}`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition ${reviewPlan ? "left-[18px]" : "left-0.5"}`}
                />
              </span>
              <span className="text-foreground/80">
                Let me review the plan before the agents continue
              </span>
            </label>
            <button
              onClick={() => act("start")}
              disabled={busy !== "" || noRuns}
              className="crimson-glow mt-5 inline-flex items-center gap-3 rounded-full bg-[color:var(--crimson)] px-6 py-3 text-sm font-semibold tracking-[0.2em] text-white transition hover:bg-[color:var(--crimson-glow)] disabled:opacity-50"
            >
              {busy === "start" ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              START INVESTIGATION
            </button>
            {runsNote && <p className="mt-2 text-xs text-foreground/50">{runsNote}</p>}
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {running && runStatus !== "stalled" && (
            <button
              onClick={() => act("cancel")}
              disabled={busy !== ""}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-xs font-semibold tracking-widest hover:bg-white/5 disabled:opacity-50"
            >
              <Square className="h-3.5 w-3.5" /> STOP
            </button>
          )}
          {(runStatus === "stalled" || runStatus === "failed" || runStatus === "cancelled") && (
            <button
              onClick={() => act("resume")}
              disabled={busy !== ""}
              className="inline-flex items-center gap-2 rounded-full bg-[color:var(--crimson)] px-4 py-2 text-xs font-semibold tracking-widest text-white hover:bg-[color:var(--crimson-glow)] disabled:opacity-50"
            >
              {busy === "resume" ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              RESUME
            </button>
          )}
          {!running && runStatus !== "awaiting_approval" && (
            <button
              onClick={() => act("start")}
              disabled={busy !== "" || noRuns}
              className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-xs font-semibold tracking-widest hover:bg-white/5 disabled:opacity-50"
              title={runsNote ?? "Run the agents again — files already read are reused"}
            >
              <RefreshCw className="h-3.5 w-3.5" /> RE-RUN
            </button>
          )}
          {!running && runsNote && (
            <span className="text-[11px] text-foreground/45">{runsNote}</span>
          )}
          {caseRec.report && caseRec.status === "complete" && (
            <button
              onClick={onOpenReport}
              className="ml-auto inline-flex items-center gap-2 rounded-full bg-[color:var(--crimson)] px-4 py-2 text-xs font-semibold tracking-widest text-white hover:bg-[color:var(--crimson-glow)]"
            >
              OPEN REPORT <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {runStatus === "stalled" && (
        <div className="flex gap-2 rounded-xl border border-amber-400/30 bg-amber-400/10 p-3 text-sm text-amber-100">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          The server running this investigation stopped responding (free servers sleep when idle).
          Resume — files and AI answers already processed are reused, so it continues quickly.
        </div>
      )}

      {started && (
        <>
          <AgentGraph runs={caseRec.runs} />
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
            <div className="min-w-0 space-y-5">
              <PlanCard caseRec={caseRec} onChanged={onRefresh} />
              <AgentStream runs={caseRec.runs} />
            </div>
            <div className="space-y-5 lg:sticky lg:top-4 lg:self-start">
              <OrchestratorFeed
                decisions={
                  caseRec.run.decisions.length || running
                    ? caseRec.run.decisions
                    : (caseRec.report?.run?.decisions ?? [])
                }
                live={running}
              />
              <BudgetMeter budget={caseRec.report?.run?.budget ?? caseRec.run.budget} />
              <RunInspector caseRec={caseRec} />
            </div>
          </div>
        </>
      )}
    </div>
  );
}
