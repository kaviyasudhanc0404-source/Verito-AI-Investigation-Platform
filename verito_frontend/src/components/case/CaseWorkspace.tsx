import { useMemo } from "react";
import { FileText, FolderOpen, MessageSquareText, Radar } from "lucide-react";
import { ReportView } from "@/components/ReportView";
import {
  CASE_STATUS_LABEL,
  type CaseRecord,
  type ChatMessage,
  type FindingReview,
} from "@/lib/investigation";
import { AskTab } from "./AskTab";
import { EvidenceViewerProvider } from "./Evidence";
import { InvestigationTab } from "./InvestigationTab";
import { OverviewTab } from "./OverviewTab";

export type Tab = "overview" | "investigation" | "report" | "ask";
export const TABS: Tab[] = ["overview", "investigation", "report", "ask"];

const STATUS_TONE: Record<string, string> = {
  draft: "border-white/15 bg-white/5 text-foreground/60",
  processing:
    "border-[color:var(--crimson)]/50 bg-[color:var(--crimson)]/15 text-[color:var(--crimson-glow)]",
  awaiting_approval:
    "border-[color:var(--gold)]/50 bg-[color:var(--gold)]/10 text-[color:var(--gold)]",
  complete: "border-emerald-400/40 bg-emerald-400/10 text-emerald-300",
  failed: "border-amber-400/40 bg-amber-400/10 text-amber-300",
};

export function defaultTab(c: CaseRecord): Tab {
  if (c.status === "complete" && c.report) return "report";
  if (c.status === "processing" || c.status === "awaiting_approval") return "investigation";
  return "overview";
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
  const live = caseRec.status === "processing";
  const tabs: { id: Tab; label: string; icon: typeof Radar; hint?: string; disabled?: boolean }[] =
    [
      { id: "overview", label: "Overview", icon: FolderOpen, hint: `${caseRec.evidence.length}` },
      {
        id: "investigation",
        label: "Investigation",
        icon: Radar,
        hint: live ? "live" : caseRec.status === "awaiting_approval" ? "review" : undefined,
      },
      {
        id: "report",
        label: "Report",
        icon: FileText,
        disabled: !caseRec.report,
        hint: caseRec.report ? "ready" : undefined,
      },
      {
        id: "ask",
        label: "Ask Verito",
        icon: MessageSquareText,
        disabled: caseRec.status !== "complete",
      },
    ];

  return (
    <EvidenceViewerProvider
      investigationId={caseRec.id}
      evidence={caseRec.evidence}
      extraNames={reportNames}
    >
      <div className="mx-auto max-w-6xl px-4 pb-24 pt-5 md:px-6">
        {/* Case header */}
        <div className="flex flex-wrap items-start gap-3">
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[10px] tracking-[0.3em] text-[color:var(--crimson-glow)]">
              CASE · {caseRec.id.replace("inv_", "").toUpperCase()}
              {caseRec.sample && (
                <span
                  className="ml-2 rounded-full border border-[color:var(--gold)]/40 px-2 py-px tracking-widest text-[color:var(--gold)]"
                  title="A fictional example case — explore it freely, delete it any time"
                >
                  SAMPLE
                </span>
              )}
            </div>
            <h1 className="mt-1 truncate text-xl font-semibold md:text-2xl">
              {caseRec.title || "Untitled case"}
            </h1>
          </div>
          <span
            className={`mt-1 inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-semibold tracking-wider ${STATUS_TONE[caseRec.status] ?? STATUS_TONE.draft}`}
          >
            {live && (
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-[color:var(--crimson-glow)]" />
            )}
            {CASE_STATUS_LABEL[caseRec.status]?.toUpperCase() ?? caseRec.status}
          </span>
        </div>

        {/* Tabs */}
        <nav
          role="tablist"
          aria-label="Case sections"
          className="no-scrollbar mt-5 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-white/10"
        >
          {tabs.map(({ id, label, icon: Icon, hint, disabled }) => (
            <button
              key={id}
              role="tab"
              aria-selected={tab === id}
              disabled={disabled}
              onClick={() => onTab(id)}
              className={`relative inline-flex shrink-0 items-center gap-2 px-3 py-2.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-35 ${
                tab === id ? "text-foreground" : "text-foreground/55 hover:text-foreground"
              }`}
            >
              <Icon className="h-4 w-4" />
              {label}
              {hint && (
                <span
                  className={`rounded-full px-1.5 py-px font-mono text-[9px] tracking-wider ${
                    hint === "live"
                      ? "bg-[color:var(--crimson)]/20 text-[color:var(--crimson-glow)]"
                      : hint === "review"
                        ? "bg-[color:var(--gold)]/15 text-[color:var(--gold)]"
                        : "bg-white/10 text-foreground/60"
                  }`}
                >
                  {hint.toUpperCase()}
                </span>
              )}
              {tab === id && (
                <span className="absolute inset-x-2 bottom-0 h-0.5 rounded-full bg-[color:var(--crimson-glow)]" />
              )}
            </button>
          ))}
        </nav>

        <div className="mt-6">
          {tab === "overview" && (
            <OverviewTab
              caseRec={caseRec}
              onRefresh={onRefresh}
              onUpdatePrompt={onUpdatePrompt}
              onOpenInvestigation={() => onTab("investigation")}
            />
          )}
          {tab === "investigation" && (
            <InvestigationTab
              caseRec={caseRec}
              onRefresh={onRefresh}
              onOpenReport={() => onTab("report")}
              onOpenOverview={() => onTab("overview")}
            />
          )}
          {tab === "report" &&
            (caseRec.report ? (
              <ReportView
                report={caseRec.report}
                investigationId={caseRec.id}
                onReviewed={onReviewed}
              />
            ) : (
              <div className="glass rounded-2xl p-8 text-center text-sm text-muted-foreground">
                The report appears here when the investigation finishes.
              </div>
            ))}
          {tab === "ask" && <AskTab caseRec={caseRec} onChat={onChat} />}
        </div>
      </div>
    </EvidenceViewerProvider>
  );
}
