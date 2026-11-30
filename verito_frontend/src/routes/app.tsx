import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { X } from "lucide-react";
import { Glyph } from "@/components/brand/Glyph";
import { HistorySidebar } from "@/components/HistorySidebar";
import { NewCase } from "@/components/case/NewCase";
import { CaseWorkspace, TABS, defaultTab, type Tab } from "@/components/case/CaseWorkspace";
import {
  EMPTY_RUN,
  makeEmptyRuns,
  type AgentRun,
  type CaseRecord,
  type ChatMessage,
  type EvidenceItem,
  type FindingReview,
} from "@/lib/investigation";
import { healthApi, investigationsApi, type HealthResponse } from "@/lib/api";
import { refreshUsage } from "@/lib/usage";
import { isAuthenticated, clearToken, getToken, getUser } from "@/lib/auth-store";
import { subscribeToRun } from "@/lib/sse";
import { Toaster, messageOf, toast } from "@/lib/toast";
import type { StoredUser } from "@/lib/auth-store";

interface AppSearch {
  case?: string;
  tab?: Tab;
}

export const Route = createFileRoute("/app")({
  validateSearch: (search: Record<string, unknown>): AppSearch => ({
    case: typeof search.case === "string" && search.case ? search.case : undefined,
    tab: TABS.includes(search.tab as Tab) ? (search.tab as Tab) : undefined,
  }),
  beforeLoad: () => {
    // The session token lives in the browser (localStorage). The server cannot see it, so the check
    // runs in the browser only — otherwise a refresh of /app?case=…&tab=… would bounce through /auth
    // and lose the deep link.
    if (typeof window === "undefined") return;
    if (!isAuthenticated()) {
      throw redirect({ to: "/auth" });
    }
  },
  component: Workspace,
  head: () => ({
    meta: [
      { title: "VERITO — Workspace" },
      { name: "description", content: "Agentic AI investigation workspace." },
    ],
  }),
});

// ── Helpers ───────────────────────────────────────────────────────────────────

/** Convert backend InvestigationResponse into the frontend CaseRecord shape */
function backendToCase(inv: Awaited<ReturnType<typeof investigationsApi.get>>): CaseRecord {
  const runs = makeEmptyRuns().map((empty) => {
    const saved = inv.runs.find((r) => r.id === empty.id);
    return saved
      ? {
          id: empty.id,
          status: saved.status,
          lines: saved.lines as AgentRun["lines"],
          summary: saved.summary,
          reason: saved.reason,
        }
      : empty;
  });
  return {
    id: inv.id,
    title: inv.title,
    prompt: inv.prompt,
    createdAt: new Date(inv.created_at).getTime(),
    status: inv.status,
    evidence: inv.evidence.map((e) => ({ ...e, kind: e.kind as EvidenceItem["kind"] })),
    runs,
    report: inv.report,
    chat: inv.chat.map((m) => ({ id: m.id, role: m.role, text: m.text, refs: m.refs })),
    run: { ...EMPTY_RUN, ...(inv.run ?? {}) },
    sample: inv.sample,
    loaded: true,
  };
}

// ── Workspace ─────────────────────────────────────────────────────────────────

function Workspace() {
  const navigate = useNavigate({ from: "/app" });
  const search = Route.useSearch();
  const [cases, setCases] = useState<CaseRecord[]>([]);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mobileHist, setMobileHist] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(getUser);
  const [securityOpen, setSecurityOpen] = useState(false);
  const [sessionStart] = useState(() => Date.now());
  const subscription = useRef<{ id: string; stop: () => void } | null>(null);
  const activeId = search.case ?? null;
  const tabRef = useRef<Tab | undefined>(search.tab);
  tabRef.current = search.tab;

  const go = useCallback(
    (caseId: string | null, tab?: Tab) =>
      navigate({ search: caseId ? { case: caseId, ...(tab ? { tab } : {}) } : {}, replace: false }),
    [navigate],
  );

  const updateCase = useCallback((id: string, updater: (c: CaseRecord) => CaseRecord) => {
    setCases((prev) => prev.map((c) => (c.id === id ? updater(c) : c)));
  }, []);

  const loadCase = useCallback(async (id: string) => {
    try {
      const c = backendToCase(await investigationsApi.get(id));
      setCases((prev) =>
        prev.some((x) => x.id === id) ? prev.map((x) => (x.id === id ? c : x)) : [c, ...prev],
      );
      return c;
    } catch (err) {
      toast.error(messageOf(err, "The case could not be loaded."));
      return null;
    }
  }, []);

  // Load the case list on mount
  useEffect(() => {
    if (!isAuthenticated()) {
      navigate({ to: "/auth" });
      return;
    }
    investigationsApi
      .list()
      .then((list) => {
        setCases(
          list.map(
            (item) =>
              ({
                id: item.id,
                title: item.title,
                prompt: "",
                createdAt: new Date(item.created_at).getTime(),
                status: item.status,
                evidence: [],
                runs: makeEmptyRuns(),
                chat: [],
                run: EMPTY_RUN,
                sample: item.sample,
              }) satisfies CaseRecord,
          ),
        );
        setPinnedIds(new Set(list.filter((item) => item.pinned).map((item) => item.id)));
      })
      .catch((err) => toast.error(messageOf(err, "Your cases could not be loaded.")))
      .finally(() => setHydrated(true));
  }, []);

  // Load the full case when the active case changes
  useEffect(() => {
    if (activeId) void loadCase(activeId);
  }, [activeId, loadCase]);

  const active = useMemo(() => cases.find((c) => c.id === activeId) ?? null, [cases, activeId]);
  const tab: Tab = search.tab ?? (active ? defaultTab(active) : "overview");

  // Attach to the live run (also after a page refresh or when another tab started it)
  const live = Boolean(active?.loaded && active.run.status === "running");
  useEffect(() => {
    if (!active || !live) return;
    if (subscription.current?.id === active.id) return;
    subscription.current?.stop();
    const id = active.id;
    const stop = subscribeToRun(id, active.run.last_seq, (u) => updateCase(id, u), {
      onFinished: async (status) => {
        if (subscription.current?.id === id) subscription.current = null;
        const fresh = await loadCase(id);
        if (status === "completed" && fresh?.report) {
          toast.success("Investigation complete — the report is ready.");
          if (tabRef.current === "investigation" || !tabRef.current) go(id, "report");
        } else if (status === "awaiting_approval") {
          toast.info("The investigation plan is ready for your review.");
        } else if (status === "cancelled") {
          toast.info("The investigation was stopped.");
        } else if (status === "failed") {
          toast.error("The investigation could not finish. Check the agents for details.");
        }
      },
      onStalled: () =>
        toast.error(
          "The investigation server stopped responding. Use Resume to continue where it left off.",
        ),
    });
    subscription.current = { id, stop };
  }, [active?.id, live, active?.run.last_seq, updateCase, loadCase, go]); // eslint-disable-line react-hooks/exhaustive-deps

  // Stop listening when leaving a case
  useEffect(() => {
    if (subscription.current && subscription.current.id !== activeId) {
      subscription.current.stop();
      subscription.current = null;
    }
  }, [activeId]);
  useEffect(() => () => subscription.current?.stop(), []);

  const handleNew = () => {
    go(null);
    setMobileHist(false);
  };

  const handleSelect = (id: string) => {
    go(id);
    setMobileHist(false);
  };

  const handleDelete = async (id: string) => {
    try {
      await investigationsApi.delete(id);
    } catch (err) {
      toast.error(messageOf(err, "The case could not be deleted."));
      return;
    }
    void refreshUsage(); // the case's files no longer count towards the storage limit
    setCases((prev) => prev.filter((c) => c.id !== id));
    setPinnedIds((prev) => {
      const s = new Set(prev);
      s.delete(id);
      return s;
    });
    if (activeId === id) go(null);
    toast.success("Case deleted.");
  };

  const handleRename = async (id: string, title: string) => {
    const previousTitle = cases.find((c) => c.id === id)?.title ?? "Untitled case";
    setCases((prev) => prev.map((c) => (c.id === id ? { ...c, title } : c)));
    try {
      await investigationsApi.rename(id, title);
    } catch (err) {
      setCases((prev) => prev.map((c) => (c.id === id ? { ...c, title: previousTitle } : c)));
      toast.error(messageOf(err, "The case could not be renamed."));
    }
  };

  const handlePin = (id: string) => {
    const nextPinned = !pinnedIds.has(id);
    setPinnedIds((prev) => {
      const s = new Set(prev);
      if (s.has(id)) s.delete(id);
      else s.add(id);
      return s;
    });
    investigationsApi.update(id, { pinned: nextPinned }).catch(() => {
      setPinnedIds((prev) => {
        const s = new Set(prev);
        if (nextPinned) s.delete(id);
        else s.add(id);
        return s;
      });
      toast.error("The case could not be pinned.");
    });
  };

  const handleLogout = () => {
    clearToken();
    navigate({ to: "/" });
  };

  if (!hydrated) {
    return (
      <div className="grid h-[100svh] place-items-center">
        <Searching label="Opening your workspace" />
        <Toaster />
      </div>
    );
  }

  const sidebarProps = {
    cases,
    activeId,
    onSelect: handleSelect,
    onNew: handleNew,
    onDelete: handleDelete,
    onRename: handleRename,
    onPin: handlePin,
    pinnedIds,
    user: currentUser,
    onLogout: handleLogout,
    onUserUpdate: setCurrentUser,
  };

  return (
    <div className="flex h-[100svh] w-full overflow-hidden">
      {/* Desktop sidebar */}
      <div className="hidden md:flex">
        <HistorySidebar
          {...sidebarProps}
          open={sidebarOpen}
          onToggle={() => setSidebarOpen((v) => !v)}
        />
      </div>

      {/* Mobile drawer */}
      <AnimatePresence>
        {mobileHist && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="fixed inset-0 z-40 bg-black/60 md:hidden"
              onClick={() => setMobileHist(false)}
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", damping: 26, stiffness: 240 }}
              className="fixed inset-y-0 left-0 z-50 md:hidden"
            >
              <HistorySidebar {...sidebarProps} open={true} onToggle={() => setMobileHist(false)} />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Main */}
      <main className="relative flex min-w-0 flex-1 flex-col">
        <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />

        <header className="relative flex items-center justify-between gap-2 border-b border-white/[0.06] bg-[color:var(--background)]/60 px-3 py-2.5 backdrop-blur-md md:px-5">
          <button
            onClick={() => setMobileHist(true)}
            className="grid h-9 w-9 place-items-center rounded-full text-foreground/70 hover:bg-white/5 md:hidden"
            aria-label="Open case files"
          >
            <Glyph name="dossier" className="h-[18px] w-[18px]" />
          </button>
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 flex-1 items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.2em] text-foreground/40"
          >
            <button onClick={handleNew} className="shrink-0 uppercase hover:text-foreground">
              Case files
            </button>
            <span aria-hidden>/</span>
            <span className="truncate text-foreground/75">
              {active ? active.title || "Untitled case" : "New case"}
            </span>
          </nav>
          <button
            type="button"
            aria-label="Security and session"
            onClick={() => setSecurityOpen((v) => !v)}
            className={`group grid h-9 w-9 place-items-center rounded-full border transition ${
              securityOpen
                ? "border-[color:var(--signal)]/50 bg-[color:var(--signal)]/10 text-[color:var(--signal)]"
                : "border-white/10 text-foreground/60 hover:text-[color:var(--signal)]"
            }`}
          >
            <Glyph
              name="fingerprint"
              className="h-[18px] w-[18px] transition-transform group-hover:scale-110"
            />
          </button>
        </header>

        <AnimatePresence>
          {securityOpen && (
            <SecurityPanel
              user={currentUser}
              caseCount={cases.length}
              sessionStart={sessionStart}
              onClose={() => setSecurityOpen(false)}
            />
          )}
        </AnimatePresence>

        <div className="relative flex-1 overflow-y-auto">
          {!activeId ? (
            <NewCase
              onCreated={(id, nextTab) => {
                void loadCase(id);
                go(id, nextTab);
              }}
            />
          ) : !active?.loaded ? (
            <div className="grid h-full place-items-center">
              <Searching label="Pulling the case file" />
            </div>
          ) : (
            <CaseWorkspace
              caseRec={active}
              tab={tab}
              onTab={(next) => go(active.id, next)}
              onRefresh={() => void loadCase(active.id)}
              onUpdatePrompt={async (prompt) => {
                try {
                  await investigationsApi.update(active.id, { prompt });
                  updateCase(active.id, (c) => ({ ...c, prompt }));
                } catch (err) {
                  toast.error(messageOf(err, "The question could not be saved."));
                }
              }}
              onChat={(update: (chat: ChatMessage[]) => ChatMessage[]) =>
                updateCase(active.id, (c) => ({ ...c, chat: update(c.chat) }))
              }
              onReviewed={(findingId: string, review: FindingReview | null) =>
                updateCase(active.id, (c) => {
                  if (!c.report) return c;
                  const reviews = { ...(c.report.reviews ?? {}) };
                  if (review) reviews[findingId] = review;
                  else delete reviews[findingId];
                  return { ...c, report: { ...c.report, reviews } };
                })
              }
            />
          )}
        </div>
      </main>
      <Toaster />
    </div>
  );
}

// ── SecurityPanel (real values only) ─────────────────────────────────────────

function tokenExpiry(): Date | null {
  try {
    const payload = JSON.parse(
      atob((getToken() ?? "").split(".")[1].replace(/-/g, "+").replace(/_/g, "/")),
    );
    return typeof payload.exp === "number" ? new Date(payload.exp * 1000) : null;
  } catch {
    return null;
  }
}

function SecurityPanel({
  user,
  caseCount,
  sessionStart,
  onClose,
}: {
  user: StoredUser | null;
  caseCount: number;
  sessionStart: number;
  onClose: () => void;
}) {
  const [health, setHealth] = useState<HealthResponse | null | undefined>(undefined);
  useEffect(() => {
    healthApi.ping(15000).then(setHealth);
  }, []);
  const elapsed = Math.floor((Date.now() - sessionStart) / 60000);
  const sessionLabel =
    elapsed < 1
      ? "<1m"
      : elapsed < 60
        ? `${elapsed}m`
        : `${Math.floor(elapsed / 60)}h${elapsed % 60}m`;
  const expiry = tokenExpiry();
  const secure = typeof window !== "undefined" && window.location.protocol === "https:";
  const initials =
    user?.name
      ?.split(" ")
      .map((w) => w[0])
      .join("")
      .slice(0, 2)
      .toUpperCase() ?? "?";
  const rows = [
    { label: "Sign-in", value: "Signed token (JWT)", ok: true },
    {
      label: "Session expires",
      value: expiry ? expiry.toLocaleDateString() : "—",
      ok: Boolean(expiry),
    },
    { label: "Connection", value: secure ? "HTTPS" : "HTTP (local)", ok: secure },
    {
      label: "Evidence storage",
      value: health ? (health.storage === "s3" ? "Private bucket" : "Server disk") : "—",
      ok: health?.storage === "s3",
    },
    { label: "File integrity", value: "SHA-256 fingerprints", ok: true },
  ];

  return (
    <motion.div
      initial={{ opacity: 0, y: -6, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -6, scale: 0.97 }}
      transition={{ type: "spring", damping: 28, stiffness: 300 }}
      className="absolute right-3 top-[52px] z-50 w-72 overflow-hidden rounded-xl border border-white/10 bg-[color:var(--popover)] shadow-2xl"
    >
      <div className="flex items-center justify-between border-b border-white/5 px-3 py-2">
        <div className="flex items-center gap-1.5">
          <Glyph name="fingerprint" className="h-3.5 w-3.5 text-[color:var(--signal)]" />
          <div className="text-xs font-semibold leading-tight text-foreground">
            Security &amp; Session
          </div>
        </div>
        <button
          onClick={onClose}
          className="grid h-6 w-6 place-items-center rounded-full text-foreground/40 transition hover:bg-white/5 hover:text-foreground"
          aria-label="Close"
        >
          <X className="h-3 w-3" />
        </button>
      </div>

      <div className="flex items-center gap-2.5 border-b border-white/5 px-3 py-2.5">
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[color:var(--signal)] to-[color:var(--signal-glow)] text-xs font-bold text-[color:var(--on-signal)]">
          {initials}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-foreground">
            {user?.name ?? "Unknown"}
          </div>
          <div className="truncate font-mono text-[9px] text-foreground/40">
            {user?.email ?? "—"}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-3 divide-x divide-white/5 border-b border-white/5">
        <StatCell label="Session" value={sessionLabel} />
        <StatCell label="Cases" value={String(caseCount)} />
        <StatCell
          label="Server"
          value={health === undefined ? "…" : health ? "Online" : "Waking"}
          green={Boolean(health)}
        />
      </div>

      <div className="space-y-1 px-3 py-2.5">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between py-1">
            <span className="text-[11px] text-foreground/45">{row.label}</span>
            <span className="flex items-center gap-1">
              <span
                className={`h-1.5 w-1.5 rounded-full ${row.ok ? "bg-[color:var(--uv)]" : "bg-orange-400"}`}
              />
              <span className="font-mono text-[10px] text-foreground/65">{row.value}</span>
            </span>
          </div>
        ))}
        {health && (
          <div className="mt-1 border-t border-white/5 pt-2 font-mono text-[9px] leading-relaxed text-foreground/35">
            API v{health.version} · {health.model} · embeddings: {health.embeddings}
          </div>
        )}
      </div>
    </motion.div>
  );
}

function StatCell({ label, value, green }: { label: string; value: string; green?: boolean }) {
  return (
    <div className="flex flex-col items-center gap-0.5 px-2 py-2.5">
      <span className={`headline text-xl ${green ? "text-[color:var(--uv)]" : "text-foreground"}`}>
        {value}
      </span>
      <span className="font-mono text-[8.5px] tracking-[0.2em] text-foreground/35">
        {label.toUpperCase()}
      </span>
    </div>
  );
}

/** Loader: a lens sweeping the desk. */
function Searching({ label }: { label: string }) {
  return (
    <div className="flex flex-col items-center gap-4 text-foreground/55" role="status">
      <div className="relative h-16 w-16">
        <span className="absolute inset-0 rounded-full border border-white/10" />
        <span className="absolute inset-0 animate-spin rounded-full border-t border-[color:var(--signal)] [animation-duration:1.6s]" />
        <Glyph name="lens" className="absolute inset-0 m-auto h-7 w-7 text-[color:var(--signal)]" />
      </div>
      <span className="font-mono text-[10.5px] uppercase tracking-[0.24em]">{label}…</span>
    </div>
  );
}
