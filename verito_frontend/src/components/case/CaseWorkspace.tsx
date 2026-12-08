import { useMemo } from "react";
import { motion } from "framer-motion";
import { Check } from "lucide-react";
import { ReportView } from "@/components/ReportView";
import {
  CASE_STATUS_LABEL,
  type CaseRecord,
  type ChatMessage,
  type FindingReview,
} from "@/lib/investigation";
import { CaseAssistant } from "./AskTab";
import { EvidenceViewerProvider } from "./Evidence";
import { InvestigationTab } from "./InvestigationTab";
import { OverviewTab } from "./OverviewTab";

/** "ask" stays a valid URL tab: old links open the report with the assistant. */
export type Tab = "overview" | "investigation" | "report" | "ask";
export const TABS: Tab[] = ["overview", "investigation", "report", "ask"];

const STATUS_TONE: Record<string, string> = {
  draft: "border-white/15 bg-white/5 text-foreground/60",
  processing:
    "border-[color:var(--signal)]/50 bg-[color:var(--signal)]/10 text-[color:var(--signal)]",
  awaiting_approval: "border-[color:var(--uv)]/50 bg-[color:var(--uv)]/10 text-[color:var(--uv)]",
  complete: "border-[color:var(--clear)]/40 bg-[color:var(--clear)]/10 text-[color:var(--clear)]",
  failed: "border-orange-400/40 bg-orange-400/10 text-orange-300",
};

export function defaultTab(c: CaseRecord): Tab {
  if (c.status === "complete" && c.report) return "report";
  if (c.status === "processing" || c.status === "awaiting_approval") return "investigation";
  return "overview";
}

type StageState = "done" | "live" | "todo";
interface Stage {
  id: Exclude<Tab, "ask">;
  label: string;
  detail: string;
  state: StageState;
  disabled?: boolean;
}

function stagesFor(c: CaseRecord): Stage[] {
  const files = c.evidence.length;
  const investigation: Pick<Stage, "detail" | "state"> =
    c.status === "processing"
      ? { detail: "Agents working", state: "live" }
      : c.status === "awaiting_approval"
        ? { detail: "Plan needs review", state: "live" }
        : c.status === "complete"
          ? { detail: "Complete", state: "done" }
          : c.status === "failed"
            ? { detail: "Needs attention", state: "live" }
            : { detail: files ? "Ready to start" : "Waiting for evidence", state: "todo" };
  return [
    {
      id: "overview",
      label: "Evidence",
      detail: `${files} file${files === 1 ? "" : "s"}`,
      state: files ? "done" : "live",
    },
    { id: "investigation", label: "Investigation", ...investigation },
    {
      id: "report",
      label: "Report",
      detail: c.report ? "Ready" : "Not yet",
      state: c.report ? "done" : "todo",
      disabled: !c.report,
    },
  ];
}

function StageDot({ stage, n, small = false }: { stage: Stage; n: number; small?: boolean }) {
  return (
    <span
      className={`relative grid shrink-0 place-items-center rounded-full border font-mono ${
        small ? "h-6 w-6 text-[10px]" : "h-8 w-8 text-[11px]"
      } ${
        stage.state === "done"
          ? "border-[color:var(--clear)]/50 bg-[color:var(--clear)]/10 text-[color:var(--clear)]"
          : stage.state === "live"
            ? "animate-pulse-node border-[color:var(--signal)] text-[color:var(--signal)]"
            : "border-white/15 text-foreground/45"
      }`}
    >
      {stage.state === "done" ? <Check className={small ? "h-3 w-3" : "h-3.5 w-3.5"} /> : n}
    </span>
  );
}

/** The case's progress, doubling as its navigation: a rail on laptops, segmented tabs below. */
function StageRail({
  stages,
  view,
  onTab,
}: {
  stages: Stage[];
  view: Tab;
  onTab: (t: Tab) => void;
}) {
  return (
    <nav aria-label="Case stages" className="mt-5 lg:mt-7">
      {/* phones and tablets: three equal tabs, every stage named */}
      <ol className="grid grid-cols-3 gap-1 rounded-[20px] border border-white/[0.07] bg-white/[0.025] p-1 lg:hidden">
        {stages.map((s, i) => {
          const on = view === s.id;
          return (
            <li key={s.id} className="min-w-0">
              <button
                onClick={() => onTab(s.id)}
                disabled={s.disabled}
                aria-current={on ? "page" : undefined}
                className="relative flex w-full min-w-0 flex-col items-center gap-1 rounded-2xl px-1 py-2 transition active:scale-[0.97] disabled:cursor-not-allowed disabled:opacity-40 sm:flex-row sm:justify-center sm:gap-2.5 sm:py-2.5"
              >
                {on && (
                  <motion.span
                    layoutId="stage-tab"
                    className="float-panel absolute inset-0 rounded-2xl"
                    transition={{ type: "spring", stiffness: 420, damping: 36 }}
                  />
                )}
                <StageDot stage={s} n={i + 1} small />
                <span className="relative min-w-0 text-center sm:text-left">
                  <span
                    className={`block truncate text-[12.5px] font-medium leading-tight ${on ? "text-foreground" : "text-foreground/60"}`}
                  >
                    {s.label}
                  </span>
                  <span className="block truncate text-[10.5px] leading-tight text-foreground/40">
                    {s.detail}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>

      {/* laptops: the progress rail */}
      <ol className="hidden items-stretch lg:flex">
        {stages.map((s, i) => {
          const on = view === s.id;
          return (
            <li key={s.id} className="flex min-w-0 flex-1 items-center">
              <button
                onClick={() => onTab(s.id)}
                disabled={s.disabled}
                aria-current={on ? "page" : undefined}
                className={`relative flex min-w-0 flex-1 items-center gap-3 rounded-2xl px-3.5 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40 ${
                  on ? "" : "hover:bg-white/[0.03]"
                }`}
              >
                {on && (
                  <motion.span
                    layoutId="stage-active"
                    className="float-panel absolute inset-0 rounded-2xl"
                    transition={{ type: "spring", stiffness: 420, damping: 36 }}
                  />
                )}
                <StageDot stage={s} n={i + 1} />
                <span className="relative min-w-0">
                  <span
                    className={`block truncate text-sm font-medium ${on ? "text-foreground" : "text-foreground/70"}`}
                  >
                    {s.label}
                  </span>
                  <span className="block truncate text-[11.5px] text-foreground/45">
                    {s.detail}
                  </span>
                </span>
              </button>
              {i < stages.length - 1 && (
                <span className="relative mx-2 h-px w-16 shrink-0 bg-white/10">
                  <span
                    className={`absolute inset-y-0 left-0 bg-gradient-to-r from-[color:var(--signal)] to-[color:var(--brass)] transition-all duration-700 ${
                      s.state === "done" ? "w-full" : "w-0"
                    }`}
                  />
                </span>
              )}
            </li>
          );
        })}
      </ol>
    </nav>
  );
}

export function CaseWorkspace({
  caseRec,
  tab,
  onTab,
  onRefresh,
  onUpdatePrompt,
  onChat,
  onReviewed,
}: {
  caseRec: CaseRecord;
  tab: Tab;
  onTab: (tab: Tab) => void;
  onRefresh: () => void;
  onUpdatePrompt: (prompt: string) => Promise<void>;
  onChat: (update: (chat: ChatMessage[]) => ChatMessage[]) => void;
  onReviewed: (findingId: string, review: FindingReview | null) => void;
}) {
  const reportNames = useMemo(
    () => Object.fromEntries((caseRec.report?.evidence ?? []).map((e) => [e.id, e.name])),
    [caseRec.report?.evidence],
  );
  const view: Tab = tab === "ask" ? "report" : tab;
  const live = caseRec.status === "processing";

  return (
    <EvidenceViewerProvider
      investigationId={caseRec.id}
      evidence={caseRec.evidence}
      extraNames={reportNames}
    >
      <div className="mx-auto max-w-6xl px-4 pb-32 pt-3 md:px-6 md:pb-36 md:pt-6">
        {/* Case header */}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3 max-sm:relative">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tracking-[0.24em] text-foreground/45 max-sm:min-h-[26px] max-sm:pr-32">
              <span>CASE Nº {caseRec.id.replace("inv_", "").toUpperCase()}</span>
              {caseRec.sample && (
                <span
                  className="rounded-full border border-[color:var(--uv)]/40 px-2 py-px text-[color:var(--uv)]"
                  title="A fictional example case — explore it freely, delete it any time"
                >
                  SAMPLE
                </span>
              )}
            </div>
            <h1 className="headline mt-2 line-clamp-2 text-[clamp(1.65rem,7.2vw,3rem)] leading-[1.08] [overflow-wrap:anywhere] sm:text-[clamp(1.9rem,4.2vw,3rem)] sm:leading-[1.05]">
              {caseRec.title || "Untitled case"}
            </h1>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] tracking-[0.18em] max-sm:absolute max-sm:right-0 max-sm:top-0 max-sm:px-2.5 max-sm:text-[9.5px] ${STATUS_TONE[caseRec.status] ?? STATUS_TONE.draft}`}
          >
            {live && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[color:var(--signal)]" />
            )}
            {CASE_STATUS_LABEL[caseRec.status]?.toUpperCase() ?? caseRec.status}
          </span>
        </div>

        <StageRail stages={stagesFor(caseRec)} view={view} onTab={onTab} />

        <motion.div
          key={view}
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35 }}
          className="mt-5 lg:mt-7"
        >
          {view === "overview" && (
            <OverviewTab
              caseRec={caseRec}
              onRefresh={onRefresh}
              onUpdatePrompt={onUpdatePrompt}
              onOpenInvestigation={() => onTab("investigation")}
            />
          )}
          {view === "investigation" && (
            <InvestigationTab
              caseRec={caseRec}
              onRefresh={onRefresh}
              onOpenReport={() => onTab("report")}
              onOpenOverview={() => onTab("overview")}
            />
          )}
          {view === "report" &&
            (caseRec.report ? (
              <ReportView
                report={caseRec.report}
                investigationId={caseRec.id}
                onReviewed={onReviewed}
              />
            ) : (
              <div className="glass rounded-3xl p-10 text-center text-sm text-muted-foreground">
                The report appears here when the investigation finishes.
              </div>
            ))}
        </motion.div>
      </div>

      {caseRec.status === "complete" && (
        <CaseAssistant
          key={caseRec.id}
          caseRec={caseRec}
          onChat={onChat}
          startOpen={tab === "ask"}
        />
      )}
    </EvidenceViewerProvider>
  );
}
