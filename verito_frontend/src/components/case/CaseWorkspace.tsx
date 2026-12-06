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

/** The case's progress, doubling as its navigation. */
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
    <nav aria-label="Case stages" className="mt-7">
      <ol className="flex items-stretch">
        {stages.map((s, i) => {
          const on = view === s.id;
          return (
            <li key={s.id} className={`flex min-w-0 items-center lg:flex-1 ${on ? "flex-1" : ""}`}>
              <button
                onClick={() => onTab(s.id)}
                disabled={s.disabled}
                aria-current={on ? "page" : undefined}
                className={`relative flex min-w-0 items-center gap-3 rounded-2xl lg:flex-1 ${on ? "flex-1" : ""} px-2.5 py-2.5 text-left transition disabled:cursor-not-allowed disabled:opacity-40 md:px-3.5 ${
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
                <span
                  className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-full border font-mono text-[11px] ${
                    s.state === "done"
                      ? "border-[color:var(--clear)]/50 bg-[color:var(--clear)]/10 text-[color:var(--clear)]"
                      : s.state === "live"
                        ? "border-[color:var(--signal)] text-[color:var(--signal)] animate-pulse-node"
                        : "border-white/15 text-foreground/45"
                  }`}
                >
                  {s.state === "done" ? <Check className="h-3.5 w-3.5" /> : i + 1}
                </span>
                <span className="relative min-w-0">
                  <span
                    className={`truncate text-sm font-medium ${on ? "block text-foreground" : "hidden text-foreground/70 lg:block"}`}
                  >
                    {s.label}
                  </span>
                  <span
                    className={`hidden truncate text-[11.5px] text-foreground/45 ${on ? "sm:block" : "lg:block"}`}
                  >
                    {s.detail}
                  </span>
                </span>
              </button>
              {i < stages.length - 1 && (
                <span className="relative mx-1 h-px w-4 shrink-0 bg-white/10 sm:w-10 md:mx-2 md:w-16">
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
      <div className="mx-auto max-w-6xl px-4 pb-36 pt-4 md:px-6 md:pt-6">
        {/* Case header */}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tracking-[0.24em] text-foreground/45">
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
            <h1 className="headline mt-2 line-clamp-2 break-words text-[clamp(1.9rem,4.2vw,3rem)] leading-[1.05]">
              {caseRec.title || "Untitled case"}
            </h1>
          </div>
          <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 font-mono text-[10px] tracking-[0.18em] ${STATUS_TONE[caseRec.status] ?? STATUS_TONE.draft}`}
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
          className="mt-7"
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
