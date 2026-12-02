export type AgentId =
  | "collector"
  | "analyzer"
  | "planner"
  | "timeline"
  | "linker"
  | "validator"
  | "researcher"
  | "challenger"
  | "subject"
  | "report";

export interface AgentDef {
  id: AgentId;
  name: string;
  role: string;
  short: string;
  /** What it leaves on the case file for the next agent. */
  produces: string;
  /** Folder-tab colour — the case-file colour code used wherever the agent is shown. */
  tone: string;
}

/** Display order — the orchestrator decides what actually runs (see backend workflows/pipeline.py). */
export const AGENTS: AgentDef[] = [
  {
    id: "collector",
    name: "Evidence Collector",
    short: "Collect",
    role: "Reads, fingerprints and indexes every file",
    produces: "An indexed evidence locker with a SHA-256 print of every file",
    tone: "oklch(0.7 0.17 28)",
  },
  {
    id: "analyzer",
    name: "Evidence Analyzer",
    short: "Analyse",
    role: "Extracts records, people and statements",
    produces: "Records, people, amounts and statements pulled from each file",
    tone: "oklch(0.76 0.13 55)",
  },
  {
    id: "planner",
    name: "Case Planner",
    short: "Plan",
    role: "Sets the case type and testable hypotheses",
    produces: "The case type and a short list of hypotheses to test",
    tone: "oklch(0.85 0.13 88)",
  },
  {
    id: "timeline",
    name: "Timeline Builder",
    short: "Timeline",
    role: "Reconstructs the sequence of events",
    produces: "A dated sequence of events, gaps and overlaps",
    tone: "oklch(0.8 0.12 125)",
  },
  {
    id: "linker",
    name: "Evidence Linker",
    short: "Link",
    role: "Cross-checks records between sources",
    produces: "Matches and mismatches between ledgers, mail and statements",
    tone: "oklch(0.78 0.11 165)",
  },
  {
    id: "validator",
    name: "Finding Validator",
    short: "Validate",
    role: "Re-checks every finding against the evidence",
    produces: "Findings that survived a second check, with severity",
    tone: "oklch(0.8 0.1 205)",
  },
  {
    id: "researcher",
    name: "Evidence Researcher",
    short: "Research",
    role: "Tests each hypothesis with grounded quotes",
    produces: "A verdict on each hypothesis, backed by quotes",
    tone: "oklch(0.76 0.07 240)",
  },
  {
    id: "challenger",
    name: "Challenger",
    short: "Challenge",
    role: "Argues the innocent explanation of each finding",
    produces: "The strongest innocent explanation for each finding",
    tone: "oklch(0.74 0.13 8)",
  },
  {
    id: "subject",
    name: "Subject Analyzer",
    short: "Profile",
    role: "Profiles the people of interest",
    produces: "A profile of each person of interest and their part",
    tone: "oklch(0.76 0.06 75)",
  },
  {
    id: "report",
    name: "Report Generator",
    short: "Report",
    role: "Writes the final, readable report",
    produces: "The plain-English report you read, share and question",
    tone: "oklch(0.93 0.03 85)",
  },
];

/** Who hands work to whom — the orchestrator's normal order (timeline and linker run side by side). */
export const AGENT_FLOW: [AgentId, AgentId][] = [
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

export type LineKind = "info" | "ok" | "scan" | "warn" | "error";

export interface AgentLine {
  kind: LineKind;
  text: string;
}

export type AgentStatus =
  | "idle"
  | "running"
  | "done"
  | "completed_with_warnings"
  | "completed_with_fallback"
  | "skipped"
  | "failed"
  | "blocked";

export interface AgentRun {
  id: AgentId;
  status: AgentStatus;
  lines: AgentLine[];
  summary: string[];
  reason?: string;
}

/** Statuses that count as a completed agent (with or without caveats). */
export const FINISHED_STATUSES: AgentStatus[] = [
  "done",
  "completed_with_warnings",
  "completed_with_fallback",
];
/** Statuses after which an agent will not change again in this run. */
export const SETTLED_STATUSES: AgentStatus[] = [
  ...FINISHED_STATUSES,
  "skipped",
  "failed",
  "blocked",
];

export type CaseStatus = "draft" | "processing" | "awaiting_approval" | "complete" | "failed";
export type RunStatus =
  "none" | "running" | "stalled" | "awaiting_approval" | "completed" | "failed" | "cancelled";

export interface Decision {
  text: string;
  kind: string; // start | dispatch | parallel | budget | recover | quality | approval | stop | done | info
  agent_id?: string;
  at?: number;
}

export interface PlanHypothesis {
  id: string;
  statement: string;
  confirm?: string;
  refute?: string;
  queries?: string[];
}

export interface CasePlan {
  case_type?: string;
  objective?: string;
  hypotheses?: PlanHypothesis[];
  focus?: string[];
  source?: string;
  edited?: boolean;
}

export interface RunBudget {
  limit?: number;
  used?: number;
  left?: number;
  calls?: number;
  cached?: number;
}

export interface RunInfo {
  run_id: string;
  status: RunStatus;
  review_plan: boolean;
  started_at?: string | null;
  finished_at?: string | null;
  last_seq: number;
  decisions: Decision[];
  plan: CasePlan;
  budget: RunBudget;
}

export const EMPTY_RUN: RunInfo = {
  run_id: "",
  status: "none",
  review_plan: false,
  last_seq: 0,
  decisions: [],
  plan: {},
  budget: {},
};

export interface CaseRecord {
  id: string;
  title: string;
  prompt: string;
  createdAt: number;
  status: CaseStatus;
  evidence: EvidenceItem[];
  runs: AgentRun[];
  report?: FinalReport;
  chat: ChatMessage[];
  run: RunInfo;
  sample?: boolean;
  loaded?: boolean;
}

export interface EvidenceItem {
  id: string;
  name: string;
  kind: "doc" | "image" | "audio" | "text" | "chat" | "map" | "video";
  size?: number;
  sha256?: string;
  status?: string;
  records?: number;
  notes?: string[];
  /** A sample-case file stored once for everyone — it does not use the user's storage. */
  shared?: boolean;
}

export interface ChatMessage {
  id: string;
  role: "user" | "verito";
  text: string;
  refs?: string[];
  streaming?: boolean;
}

export type Severity = "high" | "medium" | "low";

export interface ReportExcerpt {
  ref: string;
  location: string;
  text: string;
}

export interface FindingChallenge {
  alternative: string;
  would_confirm?: string;
  would_refute?: string;
  source?: string;
}

export interface ReportFinding {
  id: string;
  title: string;
  detail: string;
  why: string;
  severity: Severity;
  severity_basis: string;
  category: string;
  claim: string;
  confidence: string;
  confidence_basis: string;
  refs: string[];
  records: string[];
  excerpts: ReportExcerpt[];
  calculation: { description: string; text: string } | null;
  qualifiers: string[];
  verify: string[];
  source: string;
  challenge?: FindingChallenge | null;
}

export interface ReportEvent {
  date: string;
  time: string;
  zone: string;
  approximate: boolean;
  original: string;
  date_type: string;
  event: string;
  category: string;
  refs: string[];
}

export interface ReportPerson {
  name: string;
  role: string;
  category: string;
  involvement: string;
  involvement_basis: string;
  note: string;
  context: string[];
  identity_note: string;
  refs: string[];
}

export interface ReportConnection {
  a: string;
  b: string;
  a_name: string;
  b_name: string;
  type: string;
  method: string;
  reason: string;
  strength: string;
  excerpts: { ref: string; text: string }[];
}

export interface ReportEvidence {
  id: string;
  name: string;
  description: string;
  status: string;
  records: number;
  chunks: number;
  notes: string[];
  sha256?: string;
}

export interface StageDiagnostics {
  name: string;
  status: AgentStatus;
  reason?: string;
  duration_ms: number;
  warnings: number;
  fallbacks: number;
  counts: Record<string, number>;
  llm: { calls: number; failures: number; prompt_tokens: number; completion_tokens: number };
}

export interface HypothesisResult {
  id: string;
  statement: string;
  verdict: "supported" | "contradicted" | "inconclusive";
  confidence: string;
  summary: string;
  citations: { ref: string; text: string }[];
  findings: string[];
  refs: string[];
  note: string;
}

export type ReviewDecision = "confirmed" | "dismissed" | "needs_follow_up";

export interface FindingReview {
  decision: ReviewDecision;
  note: string;
  by?: string;
  at?: string;
}

/** The final investigation report — mirrors backend schemas/report.py. */
export interface FinalReport {
  title: string;
  status: "final" | "partial";
  risk_level?: "high" | "medium" | "low" | "none" | "";
  summary: string;
  key_figures?: { label: string; value: string; hint: string }[];
  actions?: string[];
  plan?: CasePlan;
  hypotheses?: HypothesisResult[];
  executive_summary: {
    establishes: string[];
    suggests: string[];
    uncertain: string[];
    verify_next: string[];
  };
  at_a_glance: { label: string; value: string }[];
  scope: string[];
  findings: ReportFinding[];
  reconciliation: { check: string; result: string; refs: string[] }[];
  timeline: ReportEvent[];
  all_events: ReportEvent[];
  people: ReportPerson[];
  connections: ReportConnection[];
  open_questions: string[];
  next_steps: string[];
  evidence: ReportEvidence[];
  limitations: string[];
  processing_notes?: string[];
  methodology: string[];
  criteria?: string[];
  quality: {
    status: "passed" | "warning" | "partial" | "blocked";
    policy: string;
    reasons: string[];
  };
  withheld: { id: string; title: string; reasons: string[] }[];
  diagnostics: Partial<Record<AgentId, StageDiagnostics>>;
  run?: { budget?: RunBudget; decisions?: Decision[]; plan?: CasePlan };
  reviews?: Record<string, FindingReview>;
  changes?: ReportChanges;
  generated_by: string;
  generated_at: string;
}

export function makeEmptyRuns(): AgentRun[] {
  return AGENTS.map((a) => ({ id: a.id, status: "idle" as const, lines: [], summary: [] }));
}

export const CASE_STATUS_LABEL: Record<CaseStatus, string> = {
  draft: "Draft",
  processing: "Investigating",
  awaiting_approval: "Plan review",
  complete: "Report ready",
  failed: "Needs attention",
};

// ── Re-runs, activity and sharing ────────────────────────────────────────────

export interface ChangedFinding {
  id: string;
  title: string;
  severity: Severity;
  was?: string;
  note?: string;
}

/** What changed since the previous run of the case (empty on a first run). */
export interface ReportChanges {
  since?: string;
  new?: ChangedFinding[];
  resolved?: ChangedFinding[];
  changed?: ChangedFinding[];
  verdicts?: { id: string; statement: string; was: string; now: string }[];
  files_added?: string[];
  files_removed?: string[];
}

export interface ActivityEntry {
  actor: string;
  action: string;
  text: string;
  at: string;
}

export interface ShareLink {
  token: string;
  created_by: string;
  created_at: string;
  expires_at: string;
  views: number;
}

export interface Allowance {
  used: number;
  /** 0 = no limit */
  limit: number;
  left: number | null;
  resets_at: string | null;
}

export interface Usage {
  unlimited: boolean;
  runs: Allowance;
  questions: Allowance;
  /** AI tokens the user's investigations spent in the last 24 h, and one run's budget. */
  tokens?: { used_today: number; per_run: number };
  storage: {
    used_bytes: number;
    limit_bytes: number;
    case_limit_bytes: number;
    file_limit_bytes: number;
  };
}

export type FindingMark = "new" | "changed";

/** Finding ID → the badge its card shows after a re-run. */
export function findingMarks(changes?: ReportChanges): Record<string, FindingMark> {
  const marks: Record<string, FindingMark> = {};
  changes?.changed?.forEach((f) => (marks[f.id] = "changed"));
  changes?.new?.forEach((f) => (marks[f.id] = "new"));
  return marks;
}
