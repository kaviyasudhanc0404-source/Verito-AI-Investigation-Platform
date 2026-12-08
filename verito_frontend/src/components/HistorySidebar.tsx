import {
  ChevronRight,
  ChevronsUpDown,
  MoreHorizontal,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Pin,
  PinOff,
  Loader2,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useId, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CASE_STATUS_LABEL, type CaseRecord } from "@/lib/investigation";
import type { StoredUser } from "@/lib/auth-store";
import { HomeLogo } from "./VeritoWordmark";
import { Glyph } from "./brand/Glyph";
import { ProfileDialog } from "./ProfileDialog";
import { initialsOf } from "@/lib/utils";
import type { SampleCase } from "@/lib/sample";
import { toast } from "@/lib/toast";

// ── Types ─────────────────────────────────────────────────────────────────────

interface ContextMenuState {
  caseId: string;
  x: number;
  y: number;
}

/** The search box appears once the list is long enough to need it. */
const SEARCH_FROM = 5;
const DEMO_REMOVED_KEY = "verito.sidebarDemoRemoved";
const isDemoRemoved = () => {
  try {
    return localStorage.getItem(DEMO_REMOVED_KEY) === "1";
  } catch {
    return false;
  }
};
/** Removing the demo in one sidebar (laptop or phone drawer, or another tab) removes it in all. */
const onDemoRemoved = (notify: () => void) => {
  window.addEventListener(DEMO_REMOVED_KEY, notify);
  window.addEventListener("storage", notify);
  return () => {
    window.removeEventListener(DEMO_REMOVED_KEY, notify);
    window.removeEventListener("storage", notify);
  };
};
const DAY = 864e5;

/** Status filters over the list (shown with the search box); a filter with no cases is hidden. */
const FILTERS = [
  { id: "all", label: "All", statuses: [] },
  { id: "active", label: "Active", statuses: ["processing", "awaiting_approval", "failed"] },
  { id: "ready", label: "Ready", statuses: ["complete"] },
  { id: "draft", label: "Drafts", statuses: ["draft"] },
] as const;
type FilterId = (typeof FILTERS)[number]["id"];
const inFilter = (c: CaseRecord, id: FilterId) => {
  const f = FILTERS.find((x) => x.id === id);
  return !f?.statuses.length || (f.statuses as readonly string[]).includes(c.status);
};

/** A case's tile letter: its first letter or digit ("[Smoke test] …" → "S"). */
const monogram = (title: string) => title.match(/[\p{L}\p{N}]/u)?.[0]?.toUpperCase() ?? "#";

/** Pinned first, then by when the case was opened: Today, Yesterday, Previous 7 / 30 days, months. */
function groupCases(cases: CaseRecord[], pinnedIds: Set<string>) {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const month = new Intl.DateTimeFormat(undefined, { month: "long", year: "numeric" });
  const groups: { label: string; pinned: boolean; items: CaseRecord[] }[] = [];
  const put = (label: string, c: CaseRecord, pinned = false) => {
    const group = groups.find((g) => g.label === label);
    if (group) group.items.push(c);
    else groups.push({ label, pinned, items: [c] });
  };
  for (const c of cases.filter((c) => pinnedIds.has(c.id))) put("Pinned", c, true);
  for (const c of cases.filter((c) => !pinnedIds.has(c.id))) {
    const t = c.createdAt;
    put(
      t >= today
        ? "Today"
        : t >= today - DAY
          ? "Yesterday"
          : t >= today - 6 * DAY
            ? "Previous 7 days"
            : t >= today - 29 * DAY
              ? "Previous 30 days"
              : month.format(t),
      c,
    );
  }
  return groups;
}

// ── HistorySidebar ────────────────────────────────────────────────────────────

export function HistorySidebar({
  sample,
  cases,
  activeId,
  open,
  onToggle,
  onSelect,
  onNew,
  onDelete,
  onRename,
  onPin,
  pinnedIds,
  user,
  onLogout,
  onUserUpdate,
  drawer = false,
}: {
  /** The finished demo case, offered while the list is empty. */
  sample?: SampleCase;
  cases: CaseRecord[];
  activeId: string | null;
  open: boolean;
  onToggle: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onRename: (id: string, title: string) => void;
  onPin: (id: string) => void;
  pinnedIds: Set<string>;
  user: StoredUser | null;
  onLogout: () => void;
  onUserUpdate: (u: StoredUser) => void;
  /** Shown as the phone drawer: full height, and the toggle closes it. */
  drawer?: boolean;
}) {
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterId>("all");
  const searchRef = useRef<HTMLInputElement>(null);
  const [mac, setMac] = useState(false);
  useEffect(() => setMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);

  // Laptop shortcuts: Ctrl/⌘+K searches the case files, Ctrl/⌘+B folds the sidebar.
  useEffect(() => {
    if (drawer) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey) return;
      const key = e.key.toLowerCase();
      if (key === "b") {
        e.preventDefault();
        onToggle();
      } else if (key === "k" && searchRef.current) {
        e.preventDefault();
        if (!open) onToggle();
        window.setTimeout(() => searchRef.current?.focus(), open ? 0 : 320);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drawer, open, onToggle]);
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  // The profile menu lives in a portal anchored to the avatar, so it works the same when the
  // panel is minimised (nested in the 68px rail it was covered by the page and lost clicks).
  const [profileAt, setProfileAt] = useState<{ left: number; bottom: number } | null>(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

  // The demo case sits in the empty list until the user removes it; the New Case page keeps
  // offering it, so removing it here loses nothing.
  const demoRemoved = useSyncExternalStore(onDemoRemoved, isDemoRemoved, () => false);
  const removeDemo = () => {
    try {
      localStorage.setItem(DEMO_REMOVED_KEY, "1");
    } catch {
      /* storage unavailable: it comes back next visit */
    }
    window.dispatchEvent(new Event(DEMO_REMOVED_KEY)); // the drawer and the sidebar agree
    toast.info("Demo removed. You can still open it from the bottom of the new case page.");
  };
  const demo = cases.length === 0 && sample?.ready && !demoRemoved ? sample : null;

  useEffect(() => {
    if (!profileAt) return;
    const close = () => setProfileAt(null);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [profileAt]);

  const toggleProfile = (button: HTMLElement) => {
    if (profileAt) return setProfileAt(null);
    const r = button.getBoundingClientRect();
    setProfileAt({
      left: Math.max(
        8,
        Math.min(r.left, window.innerWidth - Math.min(288, window.innerWidth - 16) - 8),
      ),
      bottom: window.innerHeight - r.top + 8,
    });
  };

  // Focus rename input when it appears
  useEffect(() => {
    if (renamingId) {
      setTimeout(() => renameInputRef.current?.focus(), 50);
    }
  }, [renamingId]);

  const openContextMenu = (e: React.MouseEvent, caseId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const menuWidth = 208;
    const menuHeight = 160;
    const gap = 8;
    const preferredX = rect.right + 4;
    const fallbackX = rect.left - menuWidth - 4;
    const x =
      preferredX + menuWidth + gap <= window.innerWidth
        ? preferredX
        : Math.max(gap, Math.min(fallbackX, window.innerWidth - menuWidth - gap));
    const y = Math.max(gap, Math.min(rect.top, window.innerHeight - menuHeight - gap));
    setContextMenu({ caseId, x, y });
  };

  const startRename = (id: string, currentTitle: string) => {
    setContextMenu(null);
    setRenamingId(id);
    setRenameValue(currentTitle || "Untitled case");
  };

  const commitRename = () => {
    if (renamingId && renameValue.trim()) {
      onRename(renamingId, renameValue.trim());
    }
    setRenamingId(null);
  };

  // Split pinned vs normal (the collapsed rail), and the grouped, searchable list
  const pinnedCases = cases.filter((c) => pinnedIds.has(c.id));
  const normalCases = cases.filter((c) => !pinnedIds.has(c.id));
  const q = query.trim().toLowerCase();
  const searchable = cases.length >= SEARCH_FROM;
  const groups = groupCases(
    cases.filter(
      (c) =>
        (!q || (c.title || "Untitled case").toLowerCase().includes(q)) &&
        (!searchable || inFilter(c, filter)),
    ),
    pinnedIds,
  );
  const item = (c: CaseRecord) => (
    <CaseItem
      key={c.id}
      c={c}
      active={c.id === activeId}
      renamingId={renamingId}
      renameValue={renameValue}
      renameInputRef={renameInputRef}
      onSelect={onSelect}
      onRenameValueChange={setRenameValue}
      onCommitRename={commitRename}
      onCancelRename={() => setRenamingId(null)}
      onContextMenu={openContextMenu}
    />
  );

  const initials = initialsOf(user?.name);

  return (
    <aside
      className={`float-panel relative flex h-full flex-col overflow-visible rounded-[24px] transition-[width] duration-300 ease-out ${
        open ? (drawer ? "w-[min(20rem,calc(100vw-2.5rem))]" : "w-72") : "w-[68px]"
      }`}
    >
      {/* ── Edit Profile Modal ────────────────────────────────── */}
      {editModalOpen && (
        <ProfileDialog
          onClose={() => setEditModalOpen(false)}
          onSave={(updated) => {
            onUserUpdate(updated);
            setEditModalOpen(false);
          }}
        />
      )}

      {/* ── Header ─────────────────────────────────────────────── */}
      <div
        className={`flex gap-2 p-3 ${open ? "items-center justify-between" : "flex-col items-center"}`}
      >
        {open ? <HomeLogo className="min-w-0 truncate pl-1" /> : <HomeLogo showText={false} />}
        <button
          onClick={onToggle}
          aria-label={drawer ? "Close case files" : open ? "Minimise sidebar" : "Expand sidebar"}
          title={
            drawer ? "Close" : `${open ? "Minimise" : "Expand"} sidebar (${mac ? "⌘" : "Ctrl+"}B)`
          }
          className={`grid shrink-0 place-items-center rounded-lg text-foreground/55 transition hover:bg-white/[0.06] hover:text-foreground active:scale-95 ${
            drawer ? "h-10 w-10" : "h-8 w-8"
          }`}
        >
          {drawer ? (
            <X className="h-[18px] w-[18px]" />
          ) : open ? (
            <PanelLeftClose className="h-[18px] w-[18px]" />
          ) : (
            <PanelLeftOpen className="h-[18px] w-[18px]" />
          )}
        </button>
      </div>

      {/* ── New Investigation ─────────────────────────────────── */}
      <div className={open ? "px-3" : "px-2"}>
        <button
          onClick={onNew}
          aria-label="New investigation"
          className={`btn-primary w-full !text-[13px] !tracking-normal ${
            open
              ? `!justify-start !rounded-xl !px-3 ${drawer ? "!py-3" : "!py-2.5"}`
              : "!h-10 !rounded-xl !p-0"
          }`}
        >
          <Glyph name="plus" className="h-4 w-4 shrink-0" accent="currentColor" />
          {open && <span className="truncate">Open a new case</span>}
        </button>
      </div>

      {/* ── Collapsed rail: recent cases ─────────────────────── */}
      {!open && demo && (
        <div className="mt-3 flex flex-1 flex-col items-center px-2">
          <button
            onClick={() => void demo.open()}
            disabled={demo.opening}
            title="Demo case · Hospital investigation"
            aria-label="Open the demo case"
            className="relative grid h-10 w-10 place-items-center rounded-xl border border-white/[0.07] text-[color:var(--uv)] transition hover:border-[color:var(--uv)]/40 hover:bg-[color:var(--uv)]/10 disabled:opacity-60"
          >
            <Glyph name="dossier" className="h-[18px] w-[18px]" />
            <span className="absolute right-1 top-1 h-1.5 w-1.5 rounded-full bg-[color:var(--uv)]" />
          </button>
        </div>
      )}
      {!open && cases.length > 0 && (
        <ul className="mt-3 flex flex-1 flex-col items-center gap-1.5 overflow-y-auto px-2 no-scrollbar">
          {[...pinnedCases, ...normalCases].map((c) => (
            <li key={c.id}>
              <button
                onClick={() => onSelect(c.id)}
                title={c.title || "Untitled case"}
                aria-label={c.title || "Untitled case"}
                className={`relative grid h-10 w-10 place-items-center rounded-xl border font-[family-name:var(--font-heading)] text-sm font-semibold transition ${
                  c.id === activeId
                    ? "border-[color:var(--signal)]/50 bg-[color:var(--signal)]/10 text-foreground"
                    : "border-white/[0.07] text-foreground/60 hover:border-white/15 hover:text-foreground"
                }`}
              >
                {monogram(c.title)}
                <span
                  className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${STATUS_DOT[c.status] ?? STATUS_DOT.draft}`}
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* ── History list: grouped by date, searchable once it grows ── */}
      {open && (
        <div className="mt-4 flex min-h-0 flex-1 flex-col">
          <div className="flex items-center gap-2 px-5 pb-2">
            <span className="font-mono text-[10px] tracking-[0.3em] text-foreground/40">
              CASE FILES
            </span>
            {cases.length > 0 && (
              <span className="rounded-full bg-white/[0.06] px-1.5 py-px font-mono text-[10px] tabular-nums text-foreground/50">
                {cases.length}
              </span>
            )}
          </div>

          {searchable && (
            <label className="mx-3 mb-2 flex h-10 items-center gap-2 rounded-xl border border-white/[0.07] bg-white/[0.03] px-3 text-foreground/40 transition focus-within:border-[color:var(--signal)]/45 focus-within:bg-white/[0.05] md:h-9">
              <Search className="h-3.5 w-3.5 shrink-0" />
              <input
                ref={searchRef}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Escape" && setQuery("")}
                placeholder="Search case files"
                aria-label="Search case files"
                type="search"
                enterKeyHint="search"
                className="min-w-0 flex-1 bg-transparent text-[16px] text-foreground placeholder:text-foreground/35 focus:outline-none md:text-[13px] [&::-webkit-search-cancel-button]:hidden"
              />
              {query ? (
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  aria-label="Clear search"
                  className="-mr-1.5 grid h-7 w-7 place-items-center rounded-lg hover:bg-white/10 hover:text-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              ) : (
                !drawer && (
                  <kbd className="hidden shrink-0 rounded-md border border-white/10 px-1.5 py-px font-mono text-[10px] text-foreground/35 md:inline">
                    {mac ? "⌘" : "Ctrl"} K
                  </kbd>
                )
              )}
            </label>
          )}
          {searchable && (
            <div
              role="tablist"
              aria-label="Show cases"
              className="no-scrollbar mx-3 mb-2 flex gap-1 overflow-x-auto"
            >
              {FILTERS.map((f) => {
                const count = cases.filter((c) => inFilter(c, f.id)).length;
                if (f.id !== "all" && count === 0) return null;
                const on = filter === f.id;
                return (
                  <button
                    key={f.id}
                    role="tab"
                    aria-selected={on}
                    onClick={() => setFilter(f.id)}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] transition max-md:py-1.5 ${
                      on
                        ? "border-[color:var(--signal)]/45 bg-[color:var(--signal)]/10 text-foreground"
                        : "border-white/[0.07] text-foreground/50 hover:border-white/15 hover:text-foreground/80"
                    }`}
                  >
                    {f.label}
                    <span className="font-mono text-[10px] tabular-nums text-foreground/40">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div className="sidebar-scrollbar min-h-0 flex-1 overflow-y-auto px-2 pb-2">
            {demo && <DemoCaseItem sample={demo} onRemove={removeDemo} />}
            {cases.length === 0 && (
              <p className="px-3 pt-1 text-[11.5px] leading-snug text-foreground/40">
                No cases on file yet. Open a new case and it will be filed here.
              </p>
            )}
            {cases.length > 0 && groups.length === 0 && (
              <div className="px-3 py-6 text-center text-[12.5px] text-foreground/45">
                {q ? `No case files match “${query.trim()}”` : "No cases here yet"}
                {filter !== "all" && " in this filter"}.
                <button
                  onClick={() => {
                    setQuery("");
                    setFilter("all");
                  }}
                  className="mt-2 block w-full text-[12px] text-[color:var(--signal-glow)] hover:underline"
                >
                  Show all cases
                </button>
              </div>
            )}
            {groups.map((g) => (
              <section key={g.label} className="mb-3 last:mb-0">
                <h3 className="flex items-center gap-1.5 px-3 pb-1 pt-1 text-[11px] font-medium text-foreground/40">
                  {g.pinned && <Pin className="h-2.5 w-2.5 text-[color:var(--uv)]" />}
                  {g.label}
                </h3>
                <ul className="space-y-0.5">{g.items.map(item)}</ul>
              </section>
            ))}
          </div>
        </div>
      )}

      {/* ── Profile footer ───────────────────────────────────── */}
      <div className={`mt-auto border-t border-white/5 ${open ? "p-3" : "p-2"}`}>
        <button
          onClick={(e) => toggleProfile(e.currentTarget)}
          aria-label="Profile menu"
          aria-haspopup="menu"
          aria-expanded={Boolean(profileAt)}
          className={`flex w-full items-center gap-3 rounded-xl p-2 text-left transition hover:bg-white/5 ${
            profileAt ? "bg-white/5" : ""
          } ${open ? "" : "justify-center"}`}
        >
          <Avatar initials={initials} />
          {open && (
            <div className="min-w-0 flex-1">
              <div className="truncate text-sm font-medium text-foreground/90">
                {user?.name ?? "Agent"}
              </div>
              <div className="truncate text-[11.5px] text-foreground/40">{user?.email ?? ""}</div>
            </div>
          )}
          {open && <ChevronsUpDown className="h-4 w-4 shrink-0 text-foreground/35" />}
        </button>
      </div>

      {profileAt &&
        createPortal(
          <>
            <button
              type="button"
              aria-label="Close profile menu"
              className="fixed inset-0 z-[9998] cursor-default bg-transparent"
              onPointerDown={() => setProfileAt(null)}
            />
            <div
              role="menu"
              className="float-panel fixed z-[9999] w-[min(18rem,calc(100vw-1rem))] overflow-hidden rounded-2xl"
              style={{
                left: profileAt.left,
                bottom: profileAt.bottom,
                animation: "wordmark-reveal 0.2s ease-out both",
              }}
            >
              <div className="flex items-center gap-3 border-b border-white/5 p-4">
                <Avatar initials={initials} large />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-base font-semibold text-foreground">
                    {user?.name ?? "Agent"}
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] uppercase tracking-widest text-[color:var(--clear)]">
                    On duty
                  </div>
                  <div className="mt-1 truncate text-[11.5px] text-foreground/45">
                    {user?.email ?? ""}
                  </div>
                </div>
              </div>
              <div className="space-y-0.5 p-2">
                <MenuAction
                  icon={<Glyph name="fingerprint" className="h-4 w-4" accent="currentColor" />}
                  label="Identity file"
                  sub="Name, contact, password and emails"
                  onClick={() => {
                    setProfileAt(null);
                    setEditModalOpen(true);
                  }}
                />
                <div className="my-1 h-px bg-white/5" />
                <MenuAction
                  icon={<Glyph name="logout" className="h-4 w-4" accent="currentColor" />}
                  label="Log out"
                  sub="End this session"
                  danger
                  onClick={() => {
                    setProfileAt(null);
                    onLogout();
                  }}
                />
              </div>
            </div>
          </>,
          document.body,
        )}

      {/* ── Context Menu ────────────────────────────────────── */}
      {contextMenu &&
        createPortal(
          <>
            <button
              type="button"
              aria-label="Close case options"
              className="fixed inset-0 z-[9998] cursor-default bg-transparent"
              onPointerDown={() => setContextMenu(null)}
            />
            <div
              ref={contextMenuRef}
              className="fixed z-[9999] w-52 overflow-hidden rounded-xl border border-white/10 bg-[color:var(--popover)] shadow-2xl"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              onPointerDownCapture={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="p-1.5 space-y-0.5">
                <ContextAction
                  icon={<Pencil className="h-3.5 w-3.5" />}
                  label="Rename"
                  sub="Change case title"
                  onClick={() => {
                    const c = cases.find((x) => x.id === contextMenu.caseId);
                    startRename(contextMenu.caseId, c?.title ?? "");
                  }}
                />
                <ContextAction
                  icon={
                    pinnedIds.has(contextMenu.caseId) ? (
                      <PinOff className="h-3.5 w-3.5" />
                    ) : (
                      <Pin className="h-3.5 w-3.5" />
                    )
                  }
                  label={pinnedIds.has(contextMenu.caseId) ? "Unpin" : "Pin to top"}
                  sub={pinnedIds.has(contextMenu.caseId) ? "Remove from pinned" : "Keep at the top"}
                  onClick={() => {
                    onPin(contextMenu.caseId);
                    setContextMenu(null);
                  }}
                />
                <div className="my-1 h-px bg-white/5" />
                <ContextAction
                  icon={<Trash2 className="h-3.5 w-3.5" />}
                  label="Delete"
                  sub="Permanently remove"
                  danger
                  onClick={() => {
                    onDelete(contextMenu.caseId);
                    setContextMenu(null);
                  }}
                />
              </div>
            </div>
          </>,
          document.body,
        )}
    </aside>
  );
}

// ── CaseItem ──────────────────────────────────────────────────────────────────

const STATUS_DOT: Record<string, string> = {
  draft: "bg-white/25",
  processing: "bg-[color:var(--signal)] animate-pulse",
  awaiting_approval: "bg-[color:var(--uv)]",
  complete: "bg-[color:var(--clear)]",
  failed: "bg-orange-400",
};

const STATUS_TEXT: Record<string, string> = {
  draft: "text-foreground/45",
  processing: "text-[color:var(--signal-glow)]",
  awaiting_approval: "text-[color:var(--uv)]",
  complete: "text-[color:var(--clear)]",
  failed: "text-orange-300",
};

/** "14:05" today, otherwise "29 Nov" (with the year when it is not this year). */
function whenOpened(t: number) {
  const d = new Date(t);
  const now = new Date();
  if (d.toDateString() === now.toDateString())
    return d.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });
  return d.toLocaleDateString(undefined, {
    day: "numeric",
    month: "short",
    ...(d.getFullYear() === now.getFullYear() ? {} : { year: "numeric" }),
  });
}

function CaseItem({
  c,
  active,
  renamingId,
  renameValue,
  renameInputRef,
  onSelect,
  onRenameValueChange,
  onCommitRename,
  onCancelRename,
  onContextMenu,
}: {
  c: CaseRecord;
  active: boolean;
  renamingId: string | null;
  renameValue: string;
  renameInputRef: React.RefObject<HTMLInputElement | null>;
  onSelect: (id: string) => void;
  onRenameValueChange: (v: string) => void;
  onCommitRename: () => void;
  onCancelRename: () => void;
  onContextMenu: (e: React.MouseEvent, id: string) => void;
}) {
  const isRenaming = renamingId === c.id;

  return (
    <li className="group relative">
      {isRenaming ? (
        <div className="flex items-center gap-2 rounded-lg bg-white/10 px-2 py-1.5 ring-1 ring-[color:var(--signal)]/50">
          <Glyph name="dossier" className="h-3.5 w-3.5 shrink-0 text-[color:var(--signal)]" />
          <input
            ref={renameInputRef}
            value={renameValue}
            onChange={(e) => onRenameValueChange(e.target.value)}
            onBlur={onCommitRename}
            onKeyDown={(e) => {
              if (e.key === "Enter") onCommitRename();
              if (e.key === "Escape") onCancelRename();
            }}
            className="min-w-0 flex-1 bg-transparent text-sm text-foreground placeholder:text-foreground/35 focus:outline-none"
            placeholder="Case title…"
          />
        </div>
      ) : (
        <>
          <button
            onClick={() => onSelect(c.id)}
            aria-current={active ? "true" : undefined}
            className={`relative flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left transition max-md:min-h-[52px] ${
              active
                ? "bg-white/[0.07] text-foreground"
                : "text-foreground/80 hover:bg-white/[0.04] active:bg-white/[0.06]"
            }`}
          >
            {active && (
              <span className="absolute inset-y-2.5 left-0 w-0.5 rounded-full bg-[color:var(--signal)]" />
            )}
            {/* monogram tile with the status light, as in the collapsed rail */}
            <span
              className={`relative grid h-8 w-8 shrink-0 place-items-center rounded-lg border font-[family-name:var(--font-heading)] text-[13px] font-semibold ${
                active
                  ? "border-[color:var(--signal)]/45 bg-[color:var(--signal)]/10 text-foreground"
                  : "border-white/[0.07] bg-white/[0.03] text-foreground/60"
              }`}
              aria-hidden
            >
              {monogram(c.title)}
              <span
                className={`absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full ring-2 ring-[color:var(--popover)] ${STATUS_DOT[c.status] ?? STATUS_DOT.draft}`}
              />
            </span>
            <span className="min-w-0 flex-1 pr-7">
              <span className="line-clamp-2 break-words text-[13.5px] leading-snug">
                {c.title || "Untitled case"}
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-tight">
                <span className={STATUS_TEXT[c.status] ?? STATUS_TEXT.draft}>
                  {CASE_STATUS_LABEL[c.status] ?? c.status}
                </span>
                <span className="text-foreground/25" aria-hidden>
                  ·
                </span>
                <span className="font-mono text-[10.5px] tabular-nums text-foreground/40">
                  {whenOpened(c.createdAt)}
                </span>
              </span>
            </span>
          </button>

          {/* Three-dot context button */}
          <button
            type="button"
            onClick={(e) => onContextMenu(e, c.id)}
            aria-label="Case options"
            className="absolute right-0.5 top-1/2 flex -translate-y-1/2 rounded-lg p-2.5 text-foreground/55 md:right-1.5 md:p-1 transition hover:bg-white/10 hover:text-foreground focus-visible:bg-white/10 focus-visible:text-foreground focus-visible:outline-none md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:focus-visible:pointer-events-auto md:focus-visible:opacity-100"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </li>
  );
}

// ── DemoCaseItem ──────────────────────────────────────────────────────────────

/** The demo case, shown like a case file (with a Demo tag) until the user removes it. */
function DemoCaseItem({ sample, onRemove }: { sample: SampleCase; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false);
  const id = useId(); // the laptop sidebar and the phone drawer each render one
  useEffect(() => {
    if (!confirming) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setConfirming(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [confirming]);

  return (
    <section className="mb-3">
      <h3 className="px-3 pb-1 pt-1 text-[11px] font-medium text-foreground/40">Get started</h3>
      {confirming ? (
        <div
          role="alertdialog"
          aria-labelledby={`${id}-remove`}
          className="flex items-center gap-2 rounded-xl bg-white/[0.05] px-2.5 py-2 ring-1 ring-[color:var(--thread)]/35 max-md:min-h-[52px]"
        >
          <Trash2 className="h-3.5 w-3.5 shrink-0 text-[color:var(--thread-glow)]" />
          <span
            id={`${id}-remove`}
            className="min-w-0 flex-1 truncate text-[12.5px] text-foreground/80"
          >
            Remove the demo?
          </span>
          <button
            // the safe choice has focus, so Enter does not remove by accident
            autoFocus
            type="button"
            onClick={() => setConfirming(false)}
            className="shrink-0 rounded-lg px-2.5 py-1.5 text-[12px] text-foreground/65 transition hover:bg-white/10 hover:text-foreground"
          >
            Keep
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="shrink-0 rounded-lg bg-[color:var(--thread)]/15 px-2.5 py-1.5 text-[12px] font-medium text-[color:var(--thread-glow)] transition hover:bg-[color:var(--thread)]/25"
          >
            Remove
          </button>
        </div>
      ) : (
        <div className="group relative">
          <button
            onClick={() => void sample.open()}
            disabled={sample.opening}
            title="Open a finished investigation to see how Verito works. It doesn’t use a run."
            className="relative flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-foreground/80 transition hover:bg-white/[0.04] active:bg-white/[0.06] disabled:opacity-60 max-md:min-h-[52px]"
          >
            <span
              className="relative grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-[color:var(--uv)]/30 bg-[color:var(--uv)]/10 text-[color:var(--uv)]"
              aria-hidden
            >
              {sample.opening ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Glyph name="dossier" className="h-4 w-4" />
              )}
              <span className="absolute -right-0.5 -top-0.5 h-2 w-2 rounded-full bg-[color:var(--uv)] ring-2 ring-[color:var(--popover)]" />
            </span>
            <span className="min-w-0 flex-1 pr-7">
              <span className="line-clamp-1 text-[13.5px] leading-snug">
                Hospital investigation
              </span>
              <span className="mt-0.5 flex items-center gap-1.5 text-[11px] leading-tight">
                <span className="text-[color:var(--uv)]">
                  {sample.opening ? "Opening…" : "Demo"}
                </span>
                <span className="text-foreground/25" aria-hidden>
                  ·
                </span>
                <span className="text-foreground/40">Free, no run used</span>
              </span>
            </span>
          </button>
          <button
            type="button"
            onClick={() => setConfirming(true)}
            aria-label="Remove the demo case from the sidebar"
            title="Remove from the sidebar"
            className="absolute right-0.5 top-1/2 grid -translate-y-1/2 place-items-center rounded-lg p-2.5 text-[color:var(--thread-glow)]/70 transition hover:bg-[color:var(--thread)]/15 hover:text-[color:var(--thread-glow)] focus-visible:bg-[color:var(--thread)]/15 focus-visible:outline-none md:right-1.5 md:p-1.5 md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:focus-visible:pointer-events-auto md:focus-visible:opacity-100"
          >
            <Trash2 className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
    </section>
  );
}

// ── ContextAction ─────────────────────────────────────────────────────────────

function ContextAction({
  icon,
  label,
  sub,
  danger,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  sub: string;
  danger?: boolean;
  onClick: () => void;
}) {
  const handledPointerRef = useRef(false);

  return (
    <button
      type="button"
      onPointerDown={(e) => {
        if (e.pointerType === "mouse") return;
        e.preventDefault();
        e.stopPropagation();
        handledPointerRef.current = true;
        onClick();
      }}
      onClick={() => {
        if (handledPointerRef.current) {
          handledPointerRef.current = false;
          return;
        }
        onClick();
      }}
      className={`flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition ${
        danger
          ? "text-red-400/80 hover:bg-red-500/10 hover:text-red-400"
          : "text-foreground/80 hover:bg-white/5 hover:text-foreground"
      }`}
    >
      <span className={danger ? "text-red-400" : "text-[color:var(--signal-glow)]"}>{icon}</span>
      <div className="min-w-0 flex-1 text-left">
        <div className="font-medium leading-tight">{label}</div>
        <div className="text-[11px] text-foreground/40 leading-tight mt-0.5">{sub}</div>
      </div>
    </button>
  );
}

// ── Avatar / MenuAction ───────────────────────────────────────────────────────

function Avatar({ initials, large = false }: { initials: string; large?: boolean }) {
  return (
    <span className="relative shrink-0">
      <span
        className={`grid place-items-center bg-gradient-to-br from-[color:var(--signal)] to-[color:var(--brass)] font-bold text-[color:var(--on-signal)] ${
          large ? "h-14 w-14 rounded-2xl text-lg" : "h-8 w-8 rounded-full text-xs"
        }`}
      >
        {initials}
      </span>
      <span className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-[color:var(--popover)] bg-[color:var(--clear)]" />
    </span>
  );
}

function MenuAction({
  icon,
  label,
  sub,
  danger = false,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  sub: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition ${
        danger
          ? "text-foreground/80 hover:bg-[color:var(--thread)]/10 hover:text-[color:var(--thread-glow)]"
          : "text-foreground/80 hover:bg-white/5 hover:text-foreground"
      }`}
    >
      <span
        className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg ${
          danger
            ? "bg-[color:var(--thread)]/10 text-[color:var(--thread-glow)]"
            : "bg-[color:var(--signal)]/10 text-[color:var(--signal-glow)]"
        }`}
      >
        {icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{label}</span>
        <span className="block text-[11px] text-foreground/40">{sub}</span>
      </span>
      {!danger && (
        <ChevronRight className="h-3.5 w-3.5 text-foreground/30 transition-transform group-hover:translate-x-0.5" />
      )}
    </button>
  );
}
