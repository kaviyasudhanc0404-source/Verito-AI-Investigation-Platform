import { useMemo } from "react";
import { motion } from "framer-motion";
import { Glyph, type GlyphName } from "@/components/brand/Glyph";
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
    "border-[color:var(--signal)]/50 bg-[color:var(--signal)]/10 text-[color:var(--signal)]",
  awaiting_approval:
    "border-[color:var(--paper)]/50 bg-[color:var(--paper)]/10 text-[color:var(--paper)]",
  complete: "border-[color:var(--uv)]/40 bg-[color:var(--uv)]/10 text-[color:var(--uv)]",
  failed: "border-orange-400/40 bg-orange-400/10 text-orange-300",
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
  const tabs: { id: Tab; label: string; glyph: GlyphName; hint?: string; disabled?: boolean }[] = [
    { id: "overview", label: "Overview", glyph: "dossier", hint: `${caseRec.evidence.length}` },
    {
      id: "investigation",
      label: "Investigation",
      glyph: "board",
      hint: live ? "live" : caseRec.status === "awaiting_approval" ? "review" : undefined,
    },
    {
      id: "report",
      label: "Report",
      glyph: "report",
      disabled: !caseRec.report,
      hint: caseRec.report ? "ready" : undefined,
    },
    {
      id: "ask",
      label: "Ask Verito",
      glyph: "quote",
      disabled: caseRec.status !== "complete",
    },
  ];

  return (
    <EvidenceViewerProvider
      investigationId={caseRec.id}
      evidence={caseRec.evidence}
      extraNames={reportNames}
    >
      <div className="mx-auto max-w-6xl px-4 pb-24 pt-6 md:px-6 md:pt-8">
        {/* Case header */}
        <div className="flex flex-wrap items-end gap-x-4 gap-y-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tracking-[0.24em] text-foreground/45">
              <span>CASE Nº {caseRec.id.replace("inv_", "").toUpperCase()}</span>
              {caseRec.sample && (
                <span
                  className="rounded-full border border-[color:var(--paper)]/40 px-2 py-px text-[color:var(--paper)]"
                  title="A fictional example case — explore it freely, delete it any time"
                >
                  SAMPLE
                </span>
              )}
            </div>
            <h1 className="headline mt-2 line-clamp-2 break-words text-[clamp(2rem,4.5vw,3.2rem)] leading-[1.05]">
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

        {/* Folder tabs */}
        <nav
          role="tablist"
          aria-label="Case sections"
          className="no-scrollbar mt-6 flex gap-1 overflow-x-auto overflow-y-hidden border-b border-white/10"
        >
          {tabs.map(({ id, label, glyph, hint, disabled }) => {
            const on = tab === id;
            return (
              <button
                key={id}
                role="tab"
                aria-selected={on}
                disabled={disabled}
                onClick={() => onTab(id)}
                className={`relative inline-flex shrink-0 items-center gap-2 rounded-t-xl px-4 py-2.5 text-sm transition disabled:cursor-not-allowed disabled:opacity-35 ${
                  on
                    ? "bg-white/[0.05] text-foreground"
                    : "text-foreground/50 hover:bg-white/[0.02] hover:text-foreground"
                }`}
              >
                <Glyph
                  name={glyph}
                  className={`h-4 w-4 ${on ? "text-[color:var(--signal)]" : ""}`}
                  accent={on ? undefined : "currentColor"}
                />
                {label}
                {hint && (
                  <span
                    className={`rounded-full px-1.5 py-px font-mono text-[9px] tracking-wider ${
                      hint === "live"
                        ? "bg-[color:var(--thread)]/20 text-[color:var(--thread-glow)]"
                        : hint === "review"
                          ? "bg-[color:var(--signal)]/15 text-[color:var(--signal)]"
                          : "bg-white/10 text-foreground/55"
                    }`}
                  >
                    {hint.toUpperCase()}
                  </span>
                )}
                {on && (
                  <motion.span
                    layoutId="case-tab"
                    className="absolute inset-x-3 bottom-0 h-0.5 rounded-full bg-[color:var(--signal)]"
                  />
                )}
              </button>
            );
          })}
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
