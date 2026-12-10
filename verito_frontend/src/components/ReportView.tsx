/**
 * The investigation report, written for a reader with no technical background.
 *
 * Executive view — what a decision-maker needs: bottom line, key figures, the main
 * findings (each with the other explanation to rule out), hypotheses tested, people of
 * interest, key events, actions.
 * Analyst view — adds every finding, the case map, the full timeline and an appendix
 * (evidence fingerprints, checks performed, method, grading criteria, items not reported).
 * Run internals (diagnostics, AI fallbacks) live in the Run Inspector, not here.
 *
 * Opened through a read-only link (shareToken), the same report renders without the
 * review controls, sharing and the case activity.
 */

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { motion } from "framer-motion";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  CircleHelp,
  Download,
  Eye,
  FileText,
  Flag,
  Fingerprint,
  Loader2,
  Scale,
  X,
  XCircle,
} from "lucide-react";
import { reportsApi, sharesApi, type ReportFormat } from "@/lib/api";
import {
  findingMarks,
  type FinalReport,
  type FindingMark,
  type FindingReview,
  type ReportEvent,
  type ReportFinding,
  type ReviewDecision,
  type Severity,
} from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { Glyph, type GlyphName } from "@/components/brand/Glyph";
import { CitedText, RefChip, RefList, useCite } from "@/components/case/Evidence";
import { ActivityStrip, CaseMap } from "@/components/case/Visuals";
import { ActivityLog } from "@/components/case/ActivityLog";
import { ReportChangesPanel } from "@/components/case/ReportChanges";
import { SharePanel } from "@/components/case/SharePanel";

const SEVERITY: Record<Severity, { label: string; dot: string; pill: string }> = {
  high: {
    label: "High",
    dot: "bg-[color:var(--thread-glow)]",
    pill: "border-[color:var(--thread)]/50 bg-[color:var(--thread)]/15 text-[color:var(--thread-glow)]",
  },
  medium: {
    label: "Medium",
    dot: "bg-orange-400",
    pill: "border-orange-400/40 bg-orange-400/10 text-orange-300",
  },
  low: { label: "Low", dot: "bg-white/40", pill: "border-white/15 bg-white/5 text-foreground/70" },
};

const RISK: Record<string, { label: string; tone: string }> = {
  high: {
    label: "HIGH RISK",
    tone: "border-[color:var(--thread)]/60 bg-[color:var(--thread)]/15 text-[color:var(--thread-glow)]",
  },
  medium: { label: "MEDIUM RISK", tone: "border-orange-400/50 bg-orange-400/10 text-orange-300" },
  low: {
    label: "LOW RISK",
    tone: "border-[color:var(--clear)]/40 bg-[color:var(--clear)]/10 text-[color:var(--clear)]",
  },
  none: {
    label: "NO ISSUES FOUND",
    tone: "border-[color:var(--clear)]/40 bg-[color:var(--clear)]/10 text-[color:var(--clear)]",
  },
};

const VERDICT: Record<string, { label: string; tone: string; icon: typeof Check }> = {
  supported: {
    label: "Supported",
    tone: "border-[color:var(--signal)]/40 bg-[color:var(--signal)]/10 text-[color:var(--signal-glow)]",
    icon: CheckCircle2,
  },
  contradicted: {
    label: "Contradicted",
    tone: "border-sky-400/40 bg-sky-400/10 text-sky-300",
    icon: XCircle,
  },
  inconclusive: {
    label: "Open",
    tone: "border-white/15 bg-white/5 text-foreground/60",
    icon: CircleHelp,
  },
};

const REVIEW: Record<ReviewDecision, { label: string; verb: string; tone: string }> = {
  confirmed: { label: "Confirmed", verb: "Confirm", tone: "text-[color:var(--clear)]" },
  needs_follow_up: { label: "Follow up", verb: "Follow up", tone: "text-orange-300" },
  dismissed: { label: "Dismissed", verb: "Dismiss", tone: "text-foreground/50" },
};

/** Export and share buttons: an even row of four on phones, pills on wider screens. */
const TOOL_BUTTON =
  "inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-xl border border-white/10 bg-white/[0.04] px-2 text-xs font-medium transition hover:bg-white/10 active:scale-95 disabled:opacity-50 sm:h-auto sm:w-auto sm:rounded-full sm:px-3 sm:py-1.5";

const slug = (t: string) => `r-${t.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;

function Section({
  glyph,
  title,
  children,
  aside,
}: {
  glyph: GlyphName;
  title: string;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section
      id={slug(title)}
      data-report-section={title}
      className="glass scroll-mt-20 space-y-4 rounded-3xl p-4 sm:p-5 md:p-7"
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-[color:var(--signal)]">
          <Glyph name={glyph} className="h-[18px] w-[18px]" />
        </span>
        <h3 className="font-[family-name:var(--font-heading)] text-lg font-semibold tracking-tight">
          {title}
        </h3>
        {aside && <div className="ml-auto">{aside}</div>}
      </div>
      {children}
    </section>
  );
}

/**
 * Sticky contents that follow the section in view: a side index on wide screens, a row of
 * chips under the cover on phones and tablets (the active chip scrolls into view).
 */
function ReportIndex({ watch }: { watch: unknown }) {
  const [items, setItems] = useState<{ id: string; title: string }[]>([]);
  const [active, setActive] = useState("");
  const chips = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-report-section]"));
    setItems(els.map((el) => ({ id: el.id, title: el.dataset.reportSection ?? "" })));
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => e.isIntersecting && setActive(e.target.id)),
      { rootMargin: "-25% 0px -65% 0px" },
    );
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [watch]);
  useEffect(() => {
    const row = chips.current;
    const chip = row?.querySelector<HTMLElement>(`[data-chip="${active}"]`);
    if (row && chip)
      row.scrollTo({
        left: chip.offsetLeft - (row.clientWidth - chip.offsetWidth) / 2,
        behavior: "smooth",
      });
  }, [active]);
  const go = (id: string) =>
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" });
  if (items.length < 2) return null;

  return (
    <>
      <nav
        aria-label="Report contents"
        className="sticky top-0 z-20 -mx-4 bg-gradient-to-b from-background via-background/95 to-background/0 px-4 pb-3 pt-2 md:-mx-6 md:px-6 xl:hidden"
      >
        <div
          ref={chips}
          className="no-scrollbar flex gap-1.5 overflow-x-auto rounded-full border border-white/[0.07] bg-[color:var(--popover)]/80 p-1 shadow-[0_10px_30px_-18px_black] backdrop-blur-md"
        >
          {items.map((item) => (
            <button
              key={item.id}
              data-chip={item.id}
              onClick={() => go(item.id)}
              aria-current={active === item.id ? "true" : undefined}
              className={`relative shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[12px] transition ${
                active === item.id
                  ? "text-[color:var(--on-signal)]"
                  : "text-foreground/55 hover:text-foreground"
              }`}
            >
              {active === item.id && (
                <motion.span
                  layoutId="report-chip"
                  className="absolute inset-0 rounded-full bg-[color:var(--signal)]"
                  transition={{ type: "spring", stiffness: 420, damping: 36 }}
                />
              )}
              <span className="relative">{item.title}</span>
            </button>
          ))}
        </div>
      </nav>
      <nav aria-label="Report contents" className="hidden xl:block">
        <div className="sticky top-4 space-y-0.5 border-l border-white/10">
          <div className="mb-3 pl-4 font-mono text-[10px] uppercase tracking-[0.24em] text-foreground/40">
            Contents
          </div>
          {items.map((item) => (
            <button
              key={item.id}
              onClick={() => go(item.id)}
              className={`relative block w-full truncate py-1.5 pl-4 text-left text-[13px] transition ${
                active === item.id
                  ? "text-foreground"
                  : "text-foreground/45 hover:text-foreground/80"
              }`}
            >
              {active === item.id && (
                <motion.span
                  layoutId="report-index"
                  className="absolute -left-px inset-y-1 w-0.5 rounded-full bg-[color:var(--signal)]"
                />
              )}
              {item.title}
            </button>
          ))}
        </div>
      </nav>
    </>
  );
}

const RISK_LEVEL: Record<string, { value: number; color: string }> = {
  high: { value: 1, color: "var(--thread-glow)" },
  medium: { value: 0.66, color: "rgb(251 146 60)" },
  low: { value: 0.33, color: "var(--clear)" },
  none: { value: 0.05, color: "var(--clear)" },
};

/** Half-dial showing the overall risk level. */
function RiskDial({ level, label }: { level: string; label: string }) {
  const r = RISK_LEVEL[level] ?? RISK_LEVEL.none;
  const arc = Math.PI * 52;
  return (
    <div className="relative w-[6.5rem] shrink-0 text-center sm:w-32 lg:w-40">
      <svg viewBox="0 0 120 68" className="w-full" aria-hidden>
        <path
          d="M8 62 A52 52 0 0 1 112 62"
          fill="none"
          stroke="oklch(1 0 0 / 0.08)"
          strokeWidth="9"
          strokeLinecap="round"
        />
        <motion.path
          d="M8 62 A52 52 0 0 1 112 62"
          fill="none"
          stroke={r.color}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={arc}
          initial={{ strokeDashoffset: arc }}
          animate={{ strokeDashoffset: arc * (1 - r.value) }}
          transition={{ duration: 1.2, ease: [0.2, 0.7, 0.2, 1] }}
          style={{ filter: `drop-shadow(0 0 8px ${r.color})` }}
        />
      </svg>
      <div className="-mt-6 font-mono text-[10px] tracking-[0.2em]" style={{ color: r.color }}>
        {label}
      </div>
    </div>
  );
}

function Fold({
  title,
  children,
  defaultOpen = false,
}: {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}) {
  return (
    <details open={defaultOpen} className="group rounded-xl border border-white/5 bg-white/[0.02]">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-4 py-3 text-xs font-semibold tracking-widest text-foreground/60">
        <ChevronDown className="h-3.5 w-3.5 transition group-open:rotate-180" />{" "}
        {title.toUpperCase()}
      </summary>
      <div className="px-4 pb-4">{children}</div>
    </details>
  );
}

function Bullets({ items, ordered = false }: { items: string[]; ordered?: boolean }) {
  const List = ordered ? "ol" : "ul";
  return (
    <List
      className={`space-y-1.5 pl-5 text-sm leading-relaxed text-foreground/85 ${ordered ? "list-decimal" : "list-disc"}`}
    >
      {items.map((item, i) => (
        <li key={i}>
          <CitedText text={item} />
        </li>
      ))}
    </List>
  );
}

function groupByDate(events: ReportEvent[]) {
  const groups: { date: string; events: ReportEvent[] }[] = [];
  for (const event of events) {
    const last = groups[groups.length - 1];
    if (last && last.date === event.date) last.events.push(event);
    else groups.push({ date: event.date, events: [event] });
  }
  return groups;
}

// ── Finding card ──────────────────────────────────────────────────────────────

const MARK: Record<FindingMark, { label: string; tone: string }> = {
  new: { label: "NEW", tone: "border-sky-400/40 bg-sky-400/10 text-sky-300" },
  changed: { label: "CHANGED", tone: "border-orange-400/40 bg-orange-400/10 text-orange-300" },
};

function FindingCard({
  finding,
  review,
  mark,
  onReview,
}: {
  finding: ReportFinding;
  review?: FindingReview;
  mark?: FindingMark;
  /** Absent on a read-only (shared) report. */
  onReview?: (decision: ReviewDecision | "", note?: string) => Promise<void>;
}) {
  const { open: openEvidence } = useCite();
  const [expanded, setExpanded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [noteFor, setNoteFor] = useState<ReviewDecision | null>(null);
  const [note, setNote] = useState("");
  const sev = SEVERITY[finding.severity] ?? SEVERITY.low;

  const decide = async (decision: ReviewDecision | "", text = "") => {
    if (!onReview) return;
    setBusy(true);
    try {
      await onReview(decision, text);
      setNoteFor(null);
      setNote("");
    } finally {
      setBusy(false);
    }
  };

  return (
    <li
      className={`rounded-xl border border-white/5 bg-white/[0.02] p-3.5 sm:p-4 ${review?.decision === "dismissed" ? "opacity-60" : ""}`}
    >
      <div className="flex items-start gap-2.5 sm:gap-3">
        <span
          className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${sev.dot}`}
          title={`${sev.label} priority`}
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="font-mono text-[11px] tracking-widest text-foreground/45">
              {finding.id}
            </span>
            <span
              className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wider ${sev.pill}`}
            >
              {sev.label.toUpperCase()}
            </span>
            {mark && (
              <span
                className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wider ${MARK[mark].tone}`}
                title="Compared with the previous run of this case"
              >
                {MARK[mark].label}
              </span>
            )}
            {finding.confidence && (
              <span className="text-[11px] text-foreground/50">
                {finding.confidence} confidence
              </span>
            )}
            {review && (
              <span className={`text-[11px] font-semibold ${REVIEW[review.decision].tone}`}>
                · {REVIEW[review.decision].label}
              </span>
            )}
          </div>
          <p className="mt-1 font-semibold leading-snug">{finding.title}</p>
          {finding.detail && (
            <p
              className={`mt-1 text-sm leading-relaxed text-foreground/80 ${expanded ? "" : "line-clamp-2"}`}
            >
              {finding.detail}
            </p>
          )}
          {finding.refs.length > 0 && (
            <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-foreground/45">
              Evidence: <RefList refs={finding.refs} withName />
            </div>
          )}

          {expanded && (
            <div className="mt-3 space-y-3 text-sm">
              {finding.why && (
                <div>
                  <div className="text-[10px] font-semibold tracking-widest text-foreground/45">
                    WHY IT MATTERS
                  </div>
                  <p className="mt-0.5 text-foreground/85">{finding.why}</p>
                </div>
              )}
              {finding.calculation?.text && (
                <div>
                  <div className="text-[10px] font-semibold tracking-widest text-foreground/45">
                    CALCULATION
                  </div>
                  <p className="mt-0.5 font-mono text-[12.5px] text-foreground/80">
                    {finding.calculation.text}
                  </p>
                </div>
              )}
              {finding.challenge?.alternative && (
                <div className="rounded-lg border border-sky-400/20 bg-sky-400/5 p-3">
                  <div className="flex items-center gap-1.5 text-[10px] font-semibold tracking-widest text-sky-300">
                    <Scale className="h-3 w-3" /> OTHER EXPLANATION TO RULE OUT
                  </div>
                  <p className="mt-1 text-foreground/85">{finding.challenge.alternative}</p>
                  {(finding.challenge.would_confirm || finding.challenge.would_refute) && (
                    <dl className="mt-2 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
                      {finding.challenge.would_confirm && (
                        <div>
                          <dt className="text-foreground/45">Confirms the concern</dt>
                          <dd className="text-foreground/75">{finding.challenge.would_confirm}</dd>
                        </div>
                      )}
                      {finding.challenge.would_refute && (
                        <div>
                          <dt className="text-foreground/45">Supports the innocent explanation</dt>
                          <dd className="text-foreground/75">{finding.challenge.would_refute}</dd>
                        </div>
                      )}
                    </dl>
                  )}
                </div>
              )}
              {finding.verify.length > 0 && (
                <div>
                  <div className="text-[10px] font-semibold tracking-widest text-foreground/45">
                    HOW TO VERIFY
                  </div>
                  <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-foreground/80">
                    {finding.verify.map((v, i) => (
                      <li key={i}>{v}</li>
                    ))}
                  </ul>
                </div>
              )}
              {finding.qualifiers.length > 0 && (
                <div>
                  <div className="text-[10px] font-semibold tracking-widest text-foreground/45">
                    CONTEXT
                  </div>
                  <ul className="mt-0.5 list-disc space-y-0.5 pl-5 text-foreground/70">
                    {finding.qualifiers.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </div>
              )}
              {finding.excerpts.length > 0 && (
                <div>
                  <div className="text-[10px] font-semibold tracking-widest text-foreground/45">
                    SOURCE RECORDS
                  </div>
                  <ul className="mt-1 space-y-1.5">
                    {finding.excerpts.map((x, i) => (
                      <li key={i}>
                        <button
                          onClick={() => openEvidence(x.ref, x.text)}
                          className="w-full rounded-lg bg-black/25 p-2 text-left font-mono text-[11px] transition hover:bg-black/40"
                          title="Open this record in the evidence"
                        >
                          <span className="text-[color:var(--uv)]">
                            {x.ref}
                            {x.location ? ` · ${x.location}` : ""}
                          </span>
                          <span className="mt-0.5 block break-words text-foreground/75">
                            {x.text}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {review?.note && (
                <p className="text-xs text-foreground/60">
                  <span className="font-semibold">Analyst note:</span> {review.note}
                </p>
              )}
            </div>
          )}

          {/* actions */}
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            <button
              onClick={() => setExpanded((v) => !v)}
              className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-[color:var(--uv)] hover:bg-white/5 max-md:-ml-2 max-md:min-h-[34px]"
            >
              <Eye className="h-3.5 w-3.5" /> {expanded ? "Less" : "Details"}
            </button>
            {busy && <Loader2 className="h-3.5 w-3.5 animate-spin text-foreground/50" />}
            {onReview && <span className="mx-1 h-4 w-px bg-white/10 max-sm:hidden" />}
            {/* the analyst's review: a full-width segmented control on phones */}
            {onReview && (
              <div
                role="group"
                aria-label="Your review"
                className="grid w-full grid-cols-3 gap-0.5 rounded-lg border border-white/[0.07] bg-black/15 p-0.5 sm:flex sm:w-auto sm:gap-1.5 sm:border-0 sm:bg-transparent sm:p-0"
              >
                {(["confirmed", "needs_follow_up", "dismissed"] as ReviewDecision[]).map(
                  (decision) => {
                    const active = review?.decision === decision;
                    const Icon =
                      decision === "confirmed" ? Check : decision === "dismissed" ? X : Flag;
                    return (
                      <button
                        key={decision}
                        disabled={busy}
                        onClick={() =>
                          active
                            ? decide("")
                            : decision === "confirmed"
                              ? decide(decision)
                              : setNoteFor(decision)
                        }
                        aria-pressed={active}
                        className={`inline-flex min-w-0 items-center justify-center gap-1 rounded-md border px-1 py-1 text-[11.5px] sm:px-2 sm:text-[11px] transition disabled:opacity-40 max-md:min-h-[36px] ${
                          active
                            ? `border-white/20 bg-white/10 ${REVIEW[decision].tone}`
                            : "border-transparent text-foreground/55 hover:bg-white/5 sm:border-white/5"
                        }`}
                        title={active ? "Undo" : `Mark as ${REVIEW[decision].label.toLowerCase()}`}
                      >
                        <Icon className="h-3 w-3 shrink-0 max-sm:hidden" />
                        <span className="truncate">
                          <span className="sm:hidden">
                            {active ? REVIEW[decision].label : REVIEW[decision].verb}
                          </span>
                          <span className="max-sm:hidden">{REVIEW[decision].label}</span>
                        </span>
                      </button>
                    );
                  },
                )}
              </div>
            )}
          </div>
          {noteFor && (
            <div className="mt-2 flex flex-col gap-2 sm:flex-row">
              <input
                autoFocus
                value={note}
                onChange={(e) => setNote(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && decide(noteFor, note)}
                placeholder={
                  noteFor === "dismissed"
                    ? "Why is this not an issue? (kept in the audit trail)"
                    : "What needs following up?"
                }
                className="flex-1 rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-[16px] focus:outline-none sm:py-1.5 sm:text-sm"
              />
              <div className="flex gap-2">
                <button
                  onClick={() => decide(noteFor, note)}
                  className="rounded-lg bg-white/10 px-3 py-1.5 text-xs hover:bg-white/15"
                >
                  Save
                </button>
                <button
                  onClick={() => setNoteFor(null)}
                  className="rounded-lg px-3 py-1.5 text-xs hover:bg-white/5"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </li>
  );
}

// ── Report ────────────────────────────────────────────────────────────────────

type Mode = "executive" | "analyst";

function readMode(): Mode {
  try {
    return (localStorage.getItem("verito.report.mode") as Mode) || "executive";
  } catch {
    return "executive";
  }
}

export function ReportView({
  report,
  investigationId,
  onReviewed,
  shareToken,
}: {
  report: FinalReport;
  investigationId: string;
  onReviewed?: (findingId: string, review: FindingReview | null) => void;
  /** Set when the report is opened through a read-only link. */
  shareToken?: string;
}) {
  const readOnly = !!shareToken;
  const [mode, setModeState] = useState<Mode>(readMode);
  const [showLower, setShowLower] = useState(false);
  const [fullTimeline, setFullTimeline] = useState(false);
  const [downloading, setDownloading] = useState<ReportFormat | null>(null);
  const analyst = mode === "analyst";
  const setMode = (next: Mode) => {
    setModeState(next);
    try {
      localStorage.setItem("verito.report.mode", next);
    } catch {
      /* private mode */
    }
  };

  const reviews = report.reviews ?? {};
  const { active, dismissed } = useMemo(() => {
    const active: ReportFinding[] = [];
    const dismissed: ReportFinding[] = [];
    report.findings.forEach((f) =>
      (reviews[f.id]?.decision === "dismissed" ? dismissed : active).push(f),
    );
    return { active, dismissed };
  }, [report.findings, reviews]);
  const primary = active.filter((f) => f.severity !== "low");
  const lower = active.filter((f) => f.severity === "low");
  const visibleFindings = analyst || showLower || primary.length === 0 ? active : primary;
  const people = report.people.filter(
    (p) => p.involvement === "High" || p.involvement === "Medium",
  );
  const others = report.people.filter((p) => !people.includes(p));
  const events = fullTimeline && report.all_events.length ? report.all_events : report.timeline;
  const shownEvents = analyst ? events : events.slice(0, 12);
  const actions = report.actions?.length ? report.actions : report.next_steps;
  const risk = RISK[report.risk_level || "none"] ?? RISK.none;
  const reviewedCount = Object.keys(reviews).length;
  const marks = useMemo(() => findingMarks(report.changes), [report.changes]);

  const download = async (format: ReportFormat) => {
    setDownloading(format);
    try {
      await (shareToken
        ? sharesApi.download(shareToken, format)
        : reportsApi.download(investigationId, format));
    } catch {
      toast.error("The report could not be downloaded. Please try again.");
    } finally {
      setDownloading(null);
    }
  };

  const review = async (finding: ReportFinding, decision: ReviewDecision | "", note = "") => {
    try {
      await reportsApi.review(investigationId, finding.id, decision, note);
      onReviewed?.(finding.id, decision ? { decision, note } : null);
      if (decision === "dismissed")
        toast.info(`${finding.id} dismissed — it is left out of the exported report.`);
    } catch (err) {
      toast.error(messageOf(err, "Your review could not be saved."));
    }
  };

  return (
    <motion.article
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4 }}
      className="space-y-5"
    >
      {/* Verdict cover */}
      <header className="float-panel relative overflow-hidden rounded-[28px]">
        <span
          className="pointer-events-none absolute -right-24 -top-28 h-72 w-72 rounded-full blur-3xl"
          style={{
            background: `color-mix(in oklab, ${(RISK_LEVEL[report.risk_level || "none"] ?? RISK_LEVEL.none).color} 35%, transparent)`,
          }}
          aria-hidden
        />
        <div className="relative grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-3 p-5 sm:gap-x-6 sm:p-6 md:p-8">
          <div className="col-span-2 min-w-0 lg:col-span-1">
            <div className="eyebrow">
              {report.status === "partial" ? "Partial report" : "Investigation report"}
            </div>
            <h2 className="headline mt-3 text-[clamp(1.55rem,6.6vw,2.7rem)] leading-[1.08] [overflow-wrap:anywhere] sm:text-[clamp(1.8rem,3.6vw,2.7rem)] sm:leading-[1.05]">
              {report.title || "Investigation report"}
            </h2>
          </div>
          <div className="col-start-1 self-end text-[12px] leading-relaxed text-foreground/50 sm:text-[12.5px] lg:-mt-1 lg:self-start">
            {report.plan?.case_type && `${report.plan.case_type} · `}
            {report.generated_at && `Prepared ${new Date(report.generated_at).toLocaleString()} · `}
            AI-assisted draft for human review
            {reviewedCount > 0 &&
              ` · ${reviewedCount} finding${reviewedCount === 1 ? "" : "s"} reviewed`}
          </div>
          <div className="col-start-2 row-start-2 lg:row-span-2 lg:row-start-1">
            <RiskDial level={report.risk_level || "none"} label={risk.label} />
          </div>
        </div>
        <div className="relative flex flex-wrap items-center gap-2 border-t border-white/[0.07] p-3 md:px-6">
          <div
            className="grid w-full grid-cols-2 rounded-full border border-white/10 bg-black/20 p-0.5 text-xs sm:flex sm:w-auto"
            role="tablist"
            aria-label="Report view"
          >
            {(["executive", "analyst"] as Mode[]).map((m) => (
              <button
                key={m}
                role="tab"
                aria-selected={mode === m}
                onClick={() => setMode(m)}
                className={`relative rounded-full px-3.5 py-2 capitalize transition sm:py-1.5 ${mode === m ? "text-[color:var(--on-signal)]" : "text-foreground/55 hover:text-foreground"}`}
              >
                {mode === m && (
                  <motion.span
                    layoutId="report-mode"
                    className="absolute inset-0 rounded-full bg-[color:var(--signal)]"
                  />
                )}
                <span className="relative">{m}</span>
              </button>
            ))}
          </div>
          <div
            className={`grid w-full gap-1.5 sm:ml-auto sm:flex sm:w-auto sm:gap-2 ${readOnly ? "grid-cols-3" : "grid-cols-4"}`}
          >
            {(["pdf", "docx", "json"] as const).map((format) => (
              <button
                key={format}
                onClick={() => download(format)}
                disabled={downloading !== null}
                className={TOOL_BUTTON}
              >
                {downloading === format ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Download className="h-3.5 w-3.5" />
                )}
                {format === "pdf" ? "PDF" : format === "docx" ? "Word" : "JSON"}
              </button>
            ))}
            {!readOnly && (
              <SharePanel investigationId={investigationId} buttonClassName={TOOL_BUTTON} />
            )}
          </div>
        </div>
      </header>

      <div className="grid grid-cols-[minmax(0,1fr)] gap-2 xl:grid-cols-[180px_minmax(0,1fr)] xl:gap-6">
        <ReportIndex watch={`${mode}|${report.generated_at}|${fullTimeline}`} />
        <div className="min-w-0 space-y-5">
          <ReportChangesPanel changes={report.changes} />

          {report.status === "partial" && (
            <div className="flex gap-2 rounded-xl border border-orange-400/30 bg-orange-400/10 p-3 text-sm text-orange-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <span className="font-semibold">Partial report. </span>
                {report.quality.reasons.join(" ")}
              </div>
            </div>
          )}

          {/* 1. Bottom line + key figures */}
          <Section glyph="report" title="Bottom line">
            <p className="font-[family-name:var(--font-heading)] text-lg leading-snug tracking-tight text-foreground/90 md:text-xl">
              {report.summary}
            </p>
            {report.key_figures && report.key_figures.length > 0 && (
              <dl className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                {report.key_figures.map((k) => (
                  <div
                    key={k.label}
                    className="rounded-2xl border border-white/[0.07] bg-black/20 p-4"
                  >
                    <dt className="text-[10px] font-semibold tracking-widest text-foreground/45">
                      {k.label.toUpperCase()}
                    </dt>
                    <dd className="mt-1.5 font-[family-name:var(--font-heading)] text-2xl font-semibold tracking-tight md:text-3xl">
                      {k.value}
                    </dd>
                    {k.hint && (
                      <dd className="mt-0.5 truncate text-[11px] text-foreground/50" title={k.hint}>
                        {k.hint}
                      </dd>
                    )}
                  </div>
                ))}
              </dl>
            )}
          </Section>

          {/* 2. Findings */}
          {report.findings.length > 0 && (
            <Section
              glyph="stamp"
              title="Key findings"
              aside={
                <span className="text-[11px] text-foreground/45">
                  {active.length} reported · review each one
                </span>
              }
            >
              <ol className="space-y-3">
                {visibleFindings.map((finding) => (
                  <FindingCard
                    key={finding.id || finding.title}
                    finding={finding}
                    review={reviews[finding.id]}
                    mark={marks[finding.id]}
                    onReview={
                      readOnly ? undefined : (decision, note) => review(finding, decision, note)
                    }
                  />
                ))}
              </ol>
              {!analyst && lower.length > 0 && primary.length > 0 && (
                <button
                  onClick={() => setShowLower((v) => !v)}
                  className="text-xs font-medium text-[color:var(--uv)] hover:underline"
                >
                  {showLower
                    ? "Hide lower-priority findings"
                    : `Show ${lower.length} lower-priority finding${lower.length === 1 ? "" : "s"}`}
                </button>
              )}
              {dismissed.length > 0 && (
                <Fold title={`Dismissed by you (${dismissed.length})`}>
                  <ol className="space-y-3">
                    {dismissed.map((finding) => (
                      <FindingCard
                        key={finding.id}
                        finding={finding}
                        review={reviews[finding.id]}
                        mark={marks[finding.id]}
                        onReview={(decision, note) => review(finding, decision, note)}
                      />
                    ))}
                  </ol>
                </Fold>
              )}
            </Section>
          )}

          {/* 3. Hypotheses */}
          {report.hypotheses && report.hypotheses.length > 0 && (
            <Section glyph="planner" title="Hypotheses tested">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {report.hypotheses.map((h) => {
                  const v = VERDICT[h.verdict] ?? VERDICT.inconclusive;
                  const Icon = v.icon;
                  return (
                    <div
                      key={h.id}
                      className="rounded-xl border border-white/5 bg-white/[0.02] p-4"
                    >
                      <div className="flex items-start gap-2">
                        <span className="font-mono text-[11px] text-[color:var(--uv)]">{h.id}</span>
                        <p className="flex-1 text-sm font-medium leading-snug">{h.statement}</p>
                      </div>
                      <div className="mt-2 flex items-center gap-2">
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wider ${v.tone}`}
                        >
                          <Icon className="h-3 w-3" /> {v.label.toUpperCase()}
                        </span>
                        {h.verdict !== "inconclusive" && (
                          <span className="text-[11px] text-foreground/50">
                            {h.confidence} confidence
                          </span>
                        )}
                      </div>
                      {(h.summary || h.note) && (
                        <p className="mt-2 text-sm text-foreground/75">{h.summary || h.note}</p>
                      )}
                      {h.citations.length > 0 && (
                        <ul className="mt-2 space-y-1">
                          {h.citations.slice(0, analyst ? 6 : 2).map((c, i) => (
                            <li key={i} className="flex gap-1.5 text-xs text-foreground/65">
                              <RefChip id={c.ref} quote={c.text} />
                              <span className="italic">“{c.text}”</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            </Section>
          )}

          {/* 4. People */}
          {report.people.length > 0 && (
            <Section glyph="subject" title="People of interest">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {(people.length ? people : report.people.slice(0, 4)).map((person) => (
                  <div
                    key={person.name}
                    className="rounded-xl border border-white/5 bg-white/[0.02] p-4"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">{person.name}</span>
                      {person.involvement && (
                        <span
                          className={`rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wider ${
                            person.involvement === "High"
                              ? SEVERITY.high.pill
                              : person.involvement === "Medium"
                                ? SEVERITY.medium.pill
                                : SEVERITY.low.pill
                          }`}
                        >
                          {person.involvement.toUpperCase()}
                        </span>
                      )}
                    </div>
                    {person.role && (
                      <div className="mt-0.5 text-xs text-muted-foreground">{person.role}</div>
                    )}
                    <p className="mt-2 text-sm leading-relaxed text-foreground/80">{person.note}</p>
                    {person.identity_note && (
                      <p className="mt-1 text-xs text-orange-300/80">{person.identity_note}</p>
                    )}
                    {analyst && person.involvement_basis && (
                      <p className="mt-1 text-xs text-foreground/50">{person.involvement_basis}</p>
                    )}
                    {person.refs.length > 0 && (
                      <div className="mt-2">
                        <RefList refs={person.refs.slice(0, 8)} />
                      </div>
                    )}
                  </div>
                ))}
              </div>
              {others.length > 0 && people.length > 0 && (
                <p className="text-xs text-foreground/50">
                  Also mentioned:{" "}
                  {others
                    .slice(0, 12)
                    .map((p) => p.name)
                    .join(", ")}
                  {others.length > 12 ? ` and ${others.length - 12} more` : ""}.
                </p>
              )}
            </Section>
          )}

          {/* 5. Timeline */}
          {report.timeline.length > 0 && (
            <Section glyph="timeline" title={fullTimeline ? "Full timeline" : "Key events"}>
              <ActivityStrip
                events={report.all_events.length ? report.all_events : report.timeline}
                keyEvents={report.timeline}
              />
              <div className="space-y-4">
                {groupByDate(shownEvents).map((group) => (
                  <div key={group.date} className="grid grid-cols-1 gap-2 sm:grid-cols-[120px_1fr]">
                    <div className="font-mono text-[11px] tracking-widest text-[color:var(--uv)] sm:pt-0.5">
                      {group.date}
                    </div>
                    <ul className="space-y-2 border-l border-[color:var(--signal)]/30 pl-4">
                      {group.events.map((event, i) => (
                        <li key={i} className="text-sm leading-relaxed">
                          {event.time && (
                            <span
                              className="mr-2 font-mono text-[11px] text-foreground/55"
                              title={event.original ? `Recorded as ${event.original}` : undefined}
                            >
                              {event.time}
                            </span>
                          )}
                          <span className="text-foreground/90">{event.event}</span>{" "}
                          <RefList refs={event.refs} />
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
              {analyst && report.all_events.length > report.timeline.length && (
                <button
                  onClick={() => setFullTimeline((v) => !v)}
                  className="text-xs font-medium text-[color:var(--uv)] hover:underline"
                >
                  {fullTimeline
                    ? "Show key events only"
                    : `Show all ${report.all_events.length} events`}
                </button>
              )}
              {!analyst && events.length > 12 && (
                <button
                  onClick={() => setMode("analyst")}
                  className="text-xs font-medium text-[color:var(--uv)] hover:underline"
                >
                  See all {events.length} key events in the analyst view
                </button>
              )}
            </Section>
          )}

          {/* 6. Case map (analyst) */}
          {analyst && report.people.length > 1 && (
            <Section glyph="linker" title="Case map">
              <CaseMap people={report.people} connections={report.connections} />
            </Section>
          )}

          {/* 7. Actions and questions */}
          {(actions.length > 0 || report.open_questions.length > 0) && (
            <div className="grid grid-cols-1 gap-5 md:grid-cols-2">
              {actions.length > 0 && (
                <Section glyph="validator" title="Recommended actions">
                  <Bullets items={actions} ordered />
                </Section>
              )}
              {report.open_questions.length > 0 && (
                <Section glyph="quote" title="Open questions">
                  <Bullets items={report.open_questions} />
                </Section>
              )}
            </div>
          )}

          {/* Appendix (analyst) */}
          {analyst ? (
            <Section glyph="dossier" title="Appendix">
              <div className="space-y-2">
                {Object.values(report.executive_summary).some((v) => v.length) && (
                  <Fold title="What the records establish, suggest and leave open">
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {(
                        [
                          ["establishes", "Established by the records"],
                          ["suggests", "Suggested — needs review"],
                          ["uncertain", "Uncertain"],
                          ["verify_next", "Verify next"],
                        ] as const
                      ).map(([key, label]) =>
                        report.executive_summary[key].length ? (
                          <div key={key}>
                            <div className="mb-1 text-[10px] font-semibold tracking-widest text-foreground/45">
                              {label.toUpperCase()}
                            </div>
                            <Bullets items={report.executive_summary[key]} />
                          </div>
                        ) : null,
                      )}
                    </div>
                  </Fold>
                )}
                {report.scope.length > 0 && (
                  <Fold title="Scope">
                    <Bullets items={report.scope} />
                  </Fold>
                )}
                {report.reconciliation.length > 0 && (
                  <Fold title="Checks performed">
                    <ul className="divide-y divide-white/5 text-sm">
                      {report.reconciliation.map((row, i) => (
                        <li
                          key={i}
                          className="grid grid-cols-1 gap-1 py-2 sm:grid-cols-[200px_1fr]"
                        >
                          <span className="text-xs font-medium text-foreground/55">
                            {row.check}
                          </span>
                          <span className="text-foreground/85">
                            {row.result} <RefList refs={row.refs} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Fold>
                )}
                {report.connections.length > 0 && (
                  <Fold title={`How the evidence connects (${report.connections.length})`}>
                    <ul className="space-y-2 text-sm">
                      {report.connections.map((link, i) => (
                        <li key={i} className="rounded-lg bg-black/20 p-2.5">
                          <div className="flex flex-wrap items-center gap-2 text-foreground/80">
                            <RefChip id={link.a} withName />{" "}
                            <span className="text-foreground/40">↔</span>{" "}
                            <RefChip id={link.b} withName />
                          </div>
                          <p className="mt-1 text-xs text-muted-foreground">{link.reason}</p>
                        </li>
                      ))}
                    </ul>
                  </Fold>
                )}
                {report.evidence.length > 0 && (
                  <Fold title={`Evidence analysed (${report.evidence.length})`}>
                    <ul className="divide-y divide-white/5 text-sm">
                      {report.evidence.map((item) => (
                        <li
                          key={item.id}
                          className="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2"
                        >
                          <RefChip id={item.id} />
                          <span className="text-foreground/90">{item.name}</span>
                          <span className="text-xs text-muted-foreground">{item.description}</span>
                          {item.sha256 && (
                            <span
                              className="inline-flex items-center gap-1 font-mono text-[10px] text-foreground/40"
                              title={item.sha256}
                            >
                              <Fingerprint className="h-3 w-3" /> {item.sha256.slice(0, 16)}…
                            </span>
                          )}
                          {item.notes.length > 0 && (
                            <span className="w-full text-xs text-orange-300/75">
                              {item.notes.join(" ")}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  </Fold>
                )}
                {(report.methodology.length > 0 || report.limitations.length > 0) && (
                  <Fold title="Method and limitations">
                    <Bullets items={[...report.methodology, ...report.limitations]} />
                  </Fold>
                )}
                {report.criteria && report.criteria.length > 0 && (
                  <Fold title="How findings are graded">
                    <Bullets items={report.criteria} />
                  </Fold>
                )}
                {!readOnly && (
                  <Fold title="Review history">
                    <ActivityLog
                      caseId={investigationId}
                      refreshKey={JSON.stringify(reviews)}
                      only={["review"]}
                      title="Who reviewed which finding"
                      empty="No finding has been reviewed yet."
                    />
                  </Fold>
                )}
                {report.withheld.length > 0 && (
                  <Fold title={`Reviewed but not reported (${report.withheld.length})`}>
                    <p className="mb-2 text-xs text-foreground/55">
                      Possible issues the validator checked and held back because the evidence did
                      not fully support them.
                    </p>
                    <Bullets
                      items={report.withheld.map(
                        (w) => `${w.id} ${w.title} — ${w.reasons.join("; ")}`,
                      )}
                    />
                  </Fold>
                )}
              </div>
            </Section>
          ) : (
            <div className="flex flex-wrap items-center gap-2 rounded-xl border border-white/5 bg-white/[0.02] px-4 py-3 text-xs text-foreground/55">
              <FileText className="h-3.5 w-3.5" />
              {report.limitations.length > 0
                ? `${report.limitations.length} limitation${report.limitations.length === 1 ? "" : "s"}, the evidence fingerprints and the method are in the analyst view.`
                : "The evidence fingerprints, checks performed and method are in the analyst view."}
              <button
                onClick={() => setMode("analyst")}
                className="-my-2 ml-auto py-2 font-medium text-[color:var(--uv)] hover:underline"
              >
                Open analyst view
              </button>
            </div>
          )}
        </div>
      </div>
    </motion.article>
  );
}
