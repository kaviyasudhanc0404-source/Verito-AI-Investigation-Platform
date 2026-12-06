import { Trash2, MoreHorizontal, Pencil, Pin, PinOff, ChevronRight } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { CASE_STATUS_LABEL, type CaseRecord } from "@/lib/investigation";
import type { StoredUser } from "@/lib/auth-store";
import { HomeLogo } from "./VeritoWordmark";
import { Glyph } from "./brand/Glyph";
import { ProfileDialog } from "./ProfileDialog";
import { initialsOf } from "@/lib/utils";
import type { SampleCase } from "@/lib/sample";

// ── Types ─────────────────────────────────────────────────────────────────────

interface ContextMenuState {
  caseId: string;
  x: number;
  y: number;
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
}) {
  const [contextMenu, setContextMenu] = useState<ContextMenuState | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState("");
  // The profile menu lives in a portal anchored to the avatar, so it works the same when the
  // panel is minimised (nested in the 68px rail it was covered by the page and lost clicks).
  const [profileAt, setProfileAt] = useState<{ left: number; bottom: number } | null>(null);
  const [editModalOpen, setEditModalOpen] = useState(false);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const renameInputRef = useRef<HTMLInputElement>(null);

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
      left: Math.max(8, Math.min(r.left, window.innerWidth - 296)),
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

  // Split pinned vs normal
  const pinnedCases = cases.filter((c) => pinnedIds.has(c.id));
  const normalCases = cases.filter((c) => !pinnedIds.has(c.id));

  const initials = initialsOf(user?.name);

  return (
    <aside
      className={`float-panel relative flex h-full flex-col overflow-visible rounded-[24px] transition-[width] duration-300 ease-out ${
        open ? "w-72" : "w-[68px]"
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
          aria-label={open ? "Minimise sidebar" : "Expand sidebar"}
          title={open ? "Minimise" : "Expand"}
          className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-foreground/55 hover:bg-white/[0.06] hover:text-foreground"
        >
          <Glyph name="rail" className="h-[18px] w-[18px]" accent="currentColor" />
        </button>
      </div>

      {/* ── New Investigation ─────────────────────────────────── */}
      <div className={open ? "px-3" : "px-2"}>
        <button
          onClick={onNew}
          aria-label="New investigation"
          className={`btn-primary w-full !text-[13px] !tracking-normal ${
            open ? "!justify-start !rounded-xl !px-3 !py-2.5" : "!h-10 !rounded-xl !p-0"
          }`}
        >
          <Glyph name="plus" className="h-4 w-4 shrink-0" accent="currentColor" />
          {open && <span className="truncate">Open a new case</span>}
        </button>
      </div>

      {/* ── Collapsed rail: recent cases ─────────────────────── */}
      {!open && cases.length === 0 && sample?.ready && (
        <div className="mt-3 flex flex-1 flex-col items-center px-2">
          <button
            onClick={() => void sample.open()}
            disabled={sample.opening}
            title="Try the demo case"
            aria-label="Try the demo case"
            className="grid h-10 w-10 place-items-center rounded-xl border border-dashed border-[color:var(--uv)]/45 text-[color:var(--uv)] transition hover:bg-[color:var(--uv)]/10 disabled:opacity-60"
          >
            <Glyph name="dossier" className="h-[18px] w-[18px]" />
          </button>
        </div>
      )}
      {!open && cases.length > 0 && (
        <ul className="mt-3 flex flex-1 flex-col items-center gap-1.5 overflow-y-auto px-2 no-scrollbar">
          {[...pinnedCases, ...normalCases].slice(0, 8).map((c) => (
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
                {(c.title || "?").trim().charAt(0).toUpperCase()}
                <span
                  className={`absolute right-1 top-1 h-1.5 w-1.5 rounded-full ${STATUS_DOT[c.status] ?? STATUS_DOT.draft}`}
                />
              </button>
            </li>
          ))}
        </ul>
      )}

      {/* ── History list ──────────────────────────────────────── */}
      {open && (
        <div className="mt-4 flex-1 overflow-y-auto px-2 pb-2 sidebar-scrollbar">
          {/* Pinned section */}
          {pinnedCases.length > 0 && (
            <div className="mb-3">
              <div className="px-2 pb-1.5 font-mono text-[10px] tracking-[0.3em] text-foreground/40 flex items-center gap-1.5">
                <Pin className="h-2.5 w-2.5" />
                PINNED
              </div>
              <ul className="space-y-0.5">
                {pinnedCases.map((c) => (
                  <CaseItem
                    key={c.id}
                    c={c}
                    active={c.id === activeId}
                    pinned={true}
                    renamingId={renamingId}
                    renameValue={renameValue}
                    renameInputRef={renameInputRef}
                    onSelect={onSelect}
                    onRenameValueChange={setRenameValue}
                    onCommitRename={commitRename}
                    onCancelRename={() => setRenamingId(null)}
                    onContextMenu={openContextMenu}
                  />
                ))}
              </ul>
            </div>
          )}

          {/* Normal history */}
          <div>
            <div className="px-2 pb-1.5 font-mono text-[10px] tracking-[0.3em] text-foreground/40">
              CASE FILES
            </div>
            {cases.length === 0 &&
              (sample?.ready ? (
                <div className="mx-1 rounded-xl border border-dashed border-[color:var(--uv)]/35 bg-[color:var(--uv)]/[0.05] p-3">
                  <div className="flex items-center gap-2 text-[13px] font-semibold">
                    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[color:var(--uv)]/15 text-[color:var(--uv)]">
                      <Glyph name="dossier" className="h-4 w-4" />
                    </span>
                    Try the demo case
                  </div>
                  <p className="mt-1.5 text-[12px] leading-snug text-foreground/55">
                    No cases yet. Open a finished hospital investigation to see how Verito works —
                    it doesn’t use a run.
                  </p>
                  <button
                    onClick={() => void sample.open()}
                    disabled={sample.opening}
                    className="mt-2.5 w-full rounded-lg border border-[color:var(--uv)]/40 py-2 text-[12.5px] font-medium text-[color:var(--uv)] transition hover:bg-[color:var(--uv)]/10 disabled:opacity-60"
                  >
                    {sample.opening ? "Opening…" : "Open the demo case →"}
                  </button>
                </div>
              ) : (
                <div className="px-2 text-xs text-muted-foreground">
                  No cases on file yet. Open a new case to begin.
                </div>
              ))}
            <ul className="space-y-0.5">
              {normalCases.map((c) => (
                <CaseItem
                  key={c.id}
                  c={c}
                  active={c.id === activeId}
                  pinned={false}
                  renamingId={renamingId}
                  renameValue={renameValue}
                  renameInputRef={renameInputRef}
                  onSelect={onSelect}
                  onRenameValueChange={setRenameValue}
                  onCommitRename={commitRename}
                  onCancelRename={() => setRenamingId(null)}
                  onContextMenu={openContextMenu}
                />
              ))}
            </ul>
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
              <div className="truncate font-mono text-[10px] tracking-widest text-foreground/40">
                {user?.email ?? ""}
              </div>
            </div>
          )}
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
              className="float-panel fixed z-[9999] w-72 overflow-hidden rounded-2xl"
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
                  <div className="mt-1 truncate font-mono text-[10px] tracking-widest text-foreground/40">
                    {user?.email ?? ""}
                  </div>
                </div>
              </div>
              <div className="space-y-0.5 p-2">
                <MenuAction
                  glyph="fingerprint"
                  label="Identity file"
                  sub="Name, contact, role and password"
                  onClick={() => {
                    setProfileAt(null);
                    setEditModalOpen(true);
                  }}
                />
                <div className="my-1 h-px bg-white/5" />
                <MenuAction
                  glyph="logout"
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

function CaseItem({
  c,
  active,
  pinned,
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
  pinned: boolean;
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
            className={`relative flex w-full items-start gap-2.5 rounded-lg px-2.5 py-2 text-left text-sm transition ${
              active
                ? "bg-white/[0.07] text-foreground"
                : "text-foreground/75 hover:bg-white/[0.04]"
            }`}
          >
            {active && (
              <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-[color:var(--signal)]" />
            )}
            <span
              className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[c.status] ?? STATUS_DOT.draft}`}
            />
            <span className="min-w-0 flex-1 pr-6">
              <span className="flex items-center gap-1">
                {pinned && (
                  <Pin className="h-2.5 w-2.5 shrink-0 text-[color:var(--uv)] opacity-70" />
                )}
                <span className="block truncate">{c.title || "Untitled case"}</span>
              </span>
              <span className="mt-0.5 block truncate font-mono text-[10px] tracking-widest text-foreground/40">
                {new Date(c.createdAt).toLocaleDateString()} ·{" "}
                {(CASE_STATUS_LABEL[c.status] ?? c.status).toUpperCase()}
              </span>
            </span>
          </button>

          {/* Three-dot context button */}
          <button
            type="button"
            onClick={(e) => onContextMenu(e, c.id)}
            aria-label="Case options"
            className="absolute right-1 top-1/2 flex -translate-y-1/2 rounded-md p-2 text-foreground/55 md:right-1.5 md:p-1 transition hover:bg-white/10 hover:text-foreground focus-visible:bg-white/10 focus-visible:text-foreground focus-visible:outline-none md:pointer-events-none md:opacity-0 md:group-hover:pointer-events-auto md:group-hover:opacity-100 md:focus-visible:pointer-events-auto md:focus-visible:opacity-100"
          >
            <MoreHorizontal className="h-3.5 w-3.5" />
          </button>
        </>
      )}
    </li>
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
  glyph,
  label,
  sub,
  danger = false,
  onClick,
}: {
  glyph: "fingerprint" | "logout";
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
        <Glyph name={glyph} className="h-4 w-4" accent="currentColor" />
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
