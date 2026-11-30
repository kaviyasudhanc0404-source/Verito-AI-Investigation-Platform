import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, ChevronDown, Loader2, Plus, Trash2 } from "lucide-react";
import { AgentStream } from "@/components/AgentStream";
import { Glyph } from "@/components/brand/Glyph";
import { investigationsApi } from "@/lib/api";
import { AGENTS, type CaseRecord, type Decision, type RunBudget } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { allowanceText, exhausted, refreshUsage, useUsage } from "@/lib/usage";
import { CaseBoard } from "./CaseBoard";

const panelTitle = "font-mono text-[10.5px] uppercase tracking-[0.24em] text-foreground/55";

// ── Orchestrator decisions, as a teletype dispatch log ────────────────────────

const DECISION_TONE: Record<string, string> = {
  start: "text-[color:var(--signal)]",
  dispatch: "text-[color:var(--signal)]",
  parallel: "text-[color:var(--uv)]",
  budget: "text-orange-300",
  recover: "text-orange-300",
  quality: "text-[color:var(--uv)]",
  approval: "text-[color:var(--paper)]",
  stop: "text-[color:var(--thread-glow)]",
  done: "text-[color:var(--uv)]",
};

function OrchestratorFeed({ decisions, live }: { decisions: Decision[]; live: boolean }) {
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
  }, [decisions.length]);
  return (
    <div className="glass flex min-h-0 flex-col overflow-hidden rounded-2xl">
      <div className="flex items-center gap-2 border-b border-white/5 px-4 py-3">
        <span className={panelTitle}>Dispatch log</span>
        {live && (
          <span className="ml-auto inline-flex items-center gap-1.5 font-mono text-[9.5px] tracking-[0.2em] text-[color:var(--thread-glow)]">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[color:var(--thread-glow)]" />
            ON AIR
          </span>
        )}
      </div>
      <div
        ref={scroller}
        className="max-h-80 space-y-2.5 overflow-y-auto bg-black/20 px-4 py-3.5 font-mono text-[11.5px] leading-relaxed"
      >
        {decisions.length === 0 ? (
          <p className="text-foreground/40">
            The orchestrator explains each choice here — which agents it dispatches, what it skips
            and why.
          </p>
        ) : (
          decisions.map((d, i) => (
            <motion.div
              key={`${i}-${d.text}`}
              initial={{ opacity: 0, y: 4 }}
              animate={{ opacity: 1, y: 0 }}
            >
              <span className={`mr-2 ${DECISION_TONE[d.kind] ?? "text-foreground/40"}`}>
                [{d.kind.toUpperCase()}]
              </span>
              <span className="text-foreground/75">{d.text}</span>
            </motion.div>
          ))
        )}
        {live && <div className="caret text-foreground/30" />}
      </div>
    </div>
  );
}

// ── Budget ────────────────────────────────────────────────────────────────────

function BudgetMeter({ budget }: { budget: RunBudget }) {
  if (!budget.limit) return null;
  const used = budget.used ?? 0;
  const pct = Math.min(100, Math.round((used / budget.limit) * 100));
  return (
    <div className="glass rounded-2xl px-4 py-3.5">
      <div className="flex items-center justify-between">
        <span className={panelTitle}>AI budget</span>
        <span className="font-mono text-[11px] text-foreground/55">{pct}%</span>
      </div>
      <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-white/5">
        <div
          className={`h-full rounded-full ${pct > 85 ? "bg-orange-400" : "bg-[color:var(--signal)]"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      <div className="mt-2 font-mono text-[10.5px] text-foreground/45">
        {used.toLocaleString()} / {budget.limit.toLocaleString()} tokens · {budget.calls ?? 0} calls
        {budget.cached ? ` · ${budget.cached} from cache` : ""}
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

  const approve = async () => {
    setBusy(true);
    try {
      await investigationsApi.approvePlan(
        caseRec.id,
        draft.filter((d) => d.trim()),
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
      className={`glass rounded-2xl p-5 md:p-6 ${awaiting ? "ring-1 ring-[color:var(--signal)]/50" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Glyph name="planner" className="h-4 w-4 text-[color:var(--signal)]" />
        <span className={panelTitle}>Investigation plan</span>
        {plan.case_type && (
          <span className="rounded-full border border-white/10 bg-white/5 px-2 py-0.5 text-[11px]">
            {plan.case_type}
          </span>
        )}
        {plan.source === "rules" && (
          <span className="text-[11px] text-orange-300/80">rule-based plan</span>
        )}
        {plan.edited && (
          <span className="text-[11px] text-[color:var(--paper)]">edited by analyst</span>
        )}
      </div>
      {plan.objective && (
        <p className="headline mt-3 text-[22px] leading-snug text-foreground/90">
          {plan.objective}
        </p>
      )}
      {awaiting ? (
        <div className="mt-4 space-y-2">
          <p className="text-xs text-foreground/55">
            Review the hypotheses the agents will test. Edit, remove or add, then approve.
          </p>
          {draft.map((text, i) => (
            <div key={i} className="flex items-start gap-2">
              <span className="mt-2.5 w-6 font-mono text-[11px] text-[color:var(--signal)]">
                H{i + 1}
              </span>
              <textarea
                value={text}
                rows={2}
                onChange={(e) => setDraft((d) => d.map((v, j) => (j === i ? e.target.value : v)))}
                className="min-h-[44px] flex-1 resize-y rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm focus:border-[color:var(--signal)]/50 focus:outline-none"
              />
              <button
                onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}
                className="mt-1.5 grid h-8 w-8 place-items-center rounded-md text-foreground/45 hover:bg-white/5 hover:text-[color:var(--thread-glow)]"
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
                className="btn-ghost !px-3.5 !py-2 !text-xs"
              >
                <Plus className="h-3.5 w-3.5" /> Add hypothesis
              </button>
            )}
            <button
              disabled={busy || !draft.some((d) => d.trim())}
              onClick={approve}
              className="btn-primary ml-auto !px-4 !py-2.5 !text-xs"
            >
              {busy && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Approve &amp; continue
            </button>
          </div>
        </div>
      ) : (
        <ol className="mt-4 space-y-2">
          {plan.hypotheses.map((h) => (
            <li key={h.id} className="flex gap-3 text-sm">
              <span className="w-6 shrink-0 font-mono text-[11px] leading-5 text-[color:var(--signal)]">
                {h.id}
              </span>
              <span className="text-foreground/80">{h.statement}</span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

// ── Run inspector ─────────────────────────────────────────────────────────────

function RunInspector({ caseRec }: { caseRec: CaseRecord }) {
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
        aria-expanded={open}
        className="flex w-full items-center gap-2 px-4 py-3.5 text-left"
      >
        <span className={panelTitle}>Run inspector</span>
        <span className="ml-auto font-mono text-[10.5px] text-foreground/40">
          {(totals.ms / 1000).toFixed(1)}s · {totals.calls} calls
        </span>
        <ChevronDown
          className={`h-4 w-4 text-foreground/40 transition ${open ? "rotate-180" : ""}`}
        />
      </button>
      {open && (
        <div className="space-y-4 border-t border-white/5 px-4 py-4">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-left text-xs">
              <thead className="text-foreground/40">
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
              <tbody className="divide-y divide-white/5 text-foreground/75">
                {rows.map(({ agent, d }) => (
                  <tr key={agent.id}>
                    <td className="py-1.5">{agent.name}</td>
                    <td>{d.status.replace(/_/g, " ")}</td>
                    <td className="font-mono">{(d.duration_ms / 1000).toFixed(1)}s</td>
                    <td className="font-mono">
                      {d.llm.calls}
                      {d.llm.failures ? (
                        <span className="text-orange-300"> ({d.llm.failures} failed)</span>
                      ) : null}
                    </td>
                    <td className="font-mono">
                      {(d.llm.prompt_tokens + d.llm.completion_tokens).toLocaleString()}
                    </td>
                    <td className="font-mono">{d.fallbacks}</td>
                    <td className="max-w-[220px] truncate text-foreground/45" title={d.reason}>
                      {d.reason}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="font-mono text-[10.5px] text-foreground/40">
            {totals.tokens.toLocaleString()} tokens in total
          </div>
          {notes.length > 0 && (
            <div>
              <div className={`${panelTitle} mb-1.5`}>Processing notes</div>
              <ul className="list-disc space-y-1 pl-4 text-xs text-foreground/60">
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

// ── Empty / ready states ──────────────────────────────────────────────────────

function Briefing({
  eyebrow,
  title,
  children,
}: {
  eyebrow: string;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="board relative overflow-hidden rounded-[26px] p-6 md:p-10">
      <div
        className="pointer-events-none absolute -right-20 -top-24 h-80 w-80 rounded-full animate-flicker"
        style={{
          background: "radial-gradient(closest-side, oklch(0.86 0.12 80 / 0.22), transparent)",
        }}
        aria-hidden
      />
      <div className="relative grid items-center gap-8 md:grid-cols-[1fr_auto]">
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h3 className="headline mt-3 text-[clamp(2rem,4vw,3rem)]">{title}</h3>
          {children}
        </div>
        <div className="hidden grid-cols-5 gap-2 md:grid" aria-hidden>
          {AGENTS.map((a, i) => (
            <div
              key={a.id}
              className="paper grid h-12 w-12 place-items-center rounded-[3px]"
              style={{ transform: `rotate(${((i * 37) % 9) - 4}deg)` }}
            >
              <Glyph name={a.id} className="h-6 w-6" />
            </div>
          ))}
        </div>
      </div>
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
      if (kind === "cancel") {
        await investigationsApi.cancelRun(caseRec.id);
        toast.info("Stopping the investigation…");
      }
      onRefresh();
    } catch (err) {
      toast.error(messageOf(err));
    } finally {
      setBusy("");
    }
  };

  const spinner = (kind: typeof busy) =>
    busy === kind ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null;

  if (!caseRec.evidence.length) {
    return (
      <Briefing eyebrow="No evidence on file" title="The board is empty.">
        <p className="mt-3 max-w-md text-sm text-foreground/60">
          The agents investigate the files you upload. Add them in the Overview tab first.
        </p>
        <button onClick={onOpenOverview} className="btn-ghost mt-6">
          Go to overview <ArrowRight className="h-4 w-4" />
        </button>
      </Briefing>
    );
  }

  return (
    <div className="space-y-5">
      {!started ? (
        <Briefing
          eyebrow="Ready to investigate"
          title={`${caseRec.evidence.length} file${caseRec.evidence.length === 1 ? "" : "s"} on the board.`}
        >
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-foreground/60">
            The orchestrator reads every file, plans hypotheses, dispatches {AGENTS.length}{" "}
            specialised agents, validates every finding against the evidence and writes a report you
            can act on.
          </p>
          <label className="mt-6 flex w-fit cursor-pointer items-center gap-3 text-sm">
            <span
              role="switch"
              aria-checked={reviewPlan}
              tabIndex={0}
              onKeyDown={(e) => (e.key === " " || e.key === "Enter") && setReviewPlan((v) => !v)}
              onClick={() => setReviewPlan((v) => !v)}
              className={`relative h-5 w-9 rounded-full transition ${reviewPlan ? "bg-[color:var(--signal)]" : "bg-white/15"}`}
            >
              <span
                className={`absolute top-0.5 h-4 w-4 rounded-full bg-white transition-all ${reviewPlan ? "left-[18px]" : "left-0.5"}`}
              />
            </span>
            <span className="text-foreground/75">
              Let me review the plan before the agents continue
            </span>
          </label>
          <button
            onClick={() => act("start")}
            disabled={busy !== "" || noRuns}
            className="btn-primary mt-6"
          >
            {spinner("start")} Start investigation <ArrowRight className="h-4 w-4" />
          </button>
          {runsNote && <p className="mt-2 text-xs text-foreground/45">{runsNote}</p>}
        </Briefing>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          {running && runStatus !== "stalled" && (
            <button
              onClick={() => act("cancel")}
              disabled={busy !== ""}
              className="btn-ghost !px-4 !py-2 !text-xs"
            >
              {spinner("cancel")} Stop
            </button>
          )}
          {(runStatus === "stalled" || runStatus === "failed" || runStatus === "cancelled") && (
            <button
              onClick={() => act("resume")}
              disabled={busy !== ""}
              className="btn-primary !px-4 !py-2 !text-xs"
            >
              {spinner("resume")} Resume
            </button>
          )}
          {!running && runStatus !== "awaiting_approval" && (
            <button
              onClick={() => act("start")}
              disabled={busy !== "" || noRuns}
              className="btn-ghost !px-4 !py-2 !text-xs"
              title={runsNote ?? "Run the agents again — files already read are reused"}
            >
              {spinner("start")} Re-run
            </button>
          )}
          {!running && runsNote && (
            <span className="text-[11px] text-foreground/45">{runsNote}</span>
          )}
          {caseRec.report && caseRec.status === "complete" && (
            <button onClick={onOpenReport} className="btn-primary ml-auto !px-4 !py-2 !text-xs">
              Open report <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      )}

      {runStatus === "stalled" && (
        <div className="rounded-xl border border-orange-400/30 bg-orange-400/10 p-3 text-sm text-orange-100">
          The server running this investigation stopped responding (free servers sleep when idle).
          Resume — files and AI answers already processed are reused, so it continues quickly.
        </div>
      )}

      {started && (
        <>
          <CaseBoard runs={caseRec.runs} />
          <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
            <div className="min-w-0 space-y-5">
              <PlanCard caseRec={caseRec} onChanged={onRefresh} />
              <div>
                <div className={`${panelTitle} mb-3 px-1`}>Field notes</div>
                <AgentStream runs={caseRec.runs} />
              </div>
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
