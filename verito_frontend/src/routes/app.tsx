import { createFileRoute, redirect, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { AlignLeft } from "lucide-react";
import { CaseLoader } from "@/components/CaseLoader";
import { UsageMenu } from "@/components/UsagePanel";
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
import { investigationsApi } from "@/lib/api";
import { refreshUsage } from "@/lib/usage";
import { useSampleCase } from "@/lib/sample";
import { isAuthenticated, clearToken, getUser } from "@/lib/auth-store";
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
  // The demo case, offered on the New Case page and in an empty sidebar.
  const sample = useSampleCase((id) => {
    setMobileHist(false);
    void loadCase(id);
    go(id, "report");
  });
  const [pinnedIds, setPinnedIds] = useState<Set<string>>(new Set());
  const [currentUser, setCurrentUser] = useState<StoredUser | null>(getUser);
  const subscription = useRef<{ id: string; stop: () => void } | null>(null);
  const activeId = search.case ?? null;
  // the phone drawer closes with Escape (hardware keyboards, accessibility)
  useEffect(() => {
    if (!mobileHist) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMobileHist(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileHist]);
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
  const running = cases.some((c) => c.status === "processing");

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
        <CaseLoader label="Opening your case files" />
        <Toaster />
      </div>
    );
  }

  const sidebarProps = {
    sample,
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
      <div className="hidden py-3 pl-3 md:flex">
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
              className="fixed inset-0 z-40 bg-black/60 backdrop-blur-[2px] md:hidden"
              onClick={() => setMobileHist(false)}
            />
            <motion.div
              initial={{ x: "-100%" }}
              animate={{ x: 0 }}
              exit={{ x: "-100%" }}
              transition={{ type: "spring", damping: 26, stiffness: 240 }}
              // swipe left to close, as with any phone drawer
              drag="x"
              dragDirectionLock
              dragConstraints={{ left: 0, right: 0 }}
              dragElastic={{ left: 0.5, right: 0 }}
              onDragEnd={(_, info) => {
                if (info.offset.x < -80 || info.velocity.x < -400) setMobileHist(false);
              }}
              role="dialog"
              aria-label="Case files"
              className="fixed inset-y-0 left-0 z-50 p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-[max(0.5rem,env(safe-area-inset-top))] md:hidden"
            >
              <HistorySidebar
                {...sidebarProps}
                open={true}
                drawer
                onToggle={() => setMobileHist(false)}
              />
            </motion.div>
          </>
        )}
      </AnimatePresence>

      {/* Main */}
      <main className="relative flex min-w-0 flex-1 flex-col">
        <header className="relative flex items-center justify-between gap-2 px-3 pb-1 pt-3 md:px-6 md:pt-4">
          {/* phones: a labelled pill opens the case files drawer (matches the Usage pill) */}
          <button
            onClick={() => setMobileHist(true)}
            aria-label={`Open case files (${cases.length})`}
            aria-expanded={mobileHist}
            aria-haspopup="dialog"
            className="relative flex h-9 shrink-0 items-center gap-2 rounded-full border border-[color:var(--signal)]/35 bg-gradient-to-r from-[color:var(--signal)]/[0.14] to-white/[0.03] pl-2.5 pr-2 text-xs font-medium text-foreground shadow-[0_8px_22px_-14px_var(--signal)] transition hover:border-[color:var(--signal)]/60 active:scale-95 md:hidden"
          >
            <AlignLeft className="h-4 w-4 text-[color:var(--signal-glow)]" strokeWidth={2.4} />
            Cases
            <span className="min-w-[1.375rem] rounded-full bg-white/[0.08] px-1.5 py-0.5 text-center font-mono text-[10.5px] tabular-nums text-foreground/75">
              {cases.length}
            </span>
            {running && (
              <span
                className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 animate-pulse rounded-full bg-[color:var(--signal)] ring-2 ring-background"
                title="An investigation is running"
              />
            )}
          </button>
          <nav
            aria-label="Breadcrumb"
            className="flex min-w-0 flex-1 items-center gap-2 font-mono text-[10.5px] uppercase tracking-[0.2em] text-foreground/40"
          >
            <button
              onClick={handleNew}
              className="-my-2 shrink-0 py-2 uppercase hover:text-foreground max-md:hidden"
            >
              Case files
            </button>
            <span aria-hidden className="max-md:hidden">
              /
            </span>
            <span className="truncate text-foreground/75 max-md:font-sans max-md:text-[13px] max-md:font-medium max-md:normal-case max-md:tracking-normal">
              {active ? active.title || "Untitled case" : "New case"}
            </span>
          </nav>
          <UsageMenu />
        </header>

        <div className="relative flex-1 overflow-y-auto">
          {!activeId ? (
            <NewCase
              sample={sample}
              newUser={hydrated && cases.length === 0}
              onCreated={(id, nextTab) => {
                void loadCase(id);
                go(id, nextTab);
              }}
            />
          ) : !active?.loaded ? (
            <div className="grid h-full place-items-center">
              <CaseLoader label="Dusting for prints" />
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
