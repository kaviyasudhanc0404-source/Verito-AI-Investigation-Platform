/**
 * The case's audit trail — who did what, and when: files added or removed, runs, plan
 * approvals, finding reviews, exports, shared links and their openings.
 */

import { useEffect, useState } from "react";
import {
  ClipboardCheck,
  Compass,
  Download,
  Eye,
  FolderPlus,
  History,
  Link2,
  Loader2,
  MessageSquare,
  Pencil,
  Play,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { investigationsApi } from "@/lib/api";
import type { ActivityEntry } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";

const ICON: Record<string, typeof History> = {
  create: FolderPlus,
  sample: Sparkles,
  evidence: UploadCloud,
  run: Play,
  plan: Compass,
  review: ClipboardCheck,
  export: Download,
  share: Link2,
  view: Eye,
  edit: Pencil,
  chat: MessageSquare,
};

function ago(iso: string): string {
  const minutes = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.round(minutes / 60)} h ago`;
  return new Date(iso).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

export function ActivityLog({
  caseId,
  refreshKey,
  only,
  title = "Activity",
  empty = "Nothing has happened in this case yet.",
}: {
  caseId: string;
  /** Changes when something happened, so the log reloads. */
  refreshKey?: string;
  /** Show only these actions (e.g. ["review"] for the review history). */
  only?: string[];
  title?: string;
  empty?: string;
}) {
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [all, setAll] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [clearing, setClearing] = useState(false);
  const filter = only?.join(",");
  // Only the full log can be cleared — a filtered view (e.g. review history) is read-only.
  const clearable = !only && (entries?.length ?? 0) > 0;

  const clear = async () => {
    setClearing(true);
    try {
      await investigationsApi.clearActivity(caseId);
      setEntries([]);
      setConfirming(false);
      toast.success("Activity cleared permanently.");
    } catch (err) {
      toast.error(messageOf(err, "The activity could not be cleared."));
    } finally {
      setClearing(false);
    }
  };

  useEffect(() => {
    let live = true;
    investigationsApi
      .activity(caseId)
      .then((rows) => live && setEntries(rows))
      .catch(() => live && setEntries([]));
    return () => {
      live = false;
    };
  }, [caseId, refreshKey]);

  const rows = (entries ?? []).filter((e) => !filter || filter.split(",").includes(e.action));
  const shown = all ? rows : rows.slice(0, 6);

  return (
    <div>
      <div className="flex min-h-7 items-center gap-2 text-xs font-semibold tracking-widest text-foreground/60">
        <History className="h-3.5 w-3.5" /> {title.toUpperCase()}
        {clearable &&
          (confirming ? (
            <span className="ml-auto flex items-center gap-1 text-[11px] font-medium normal-case tracking-normal">
              <span className="mr-1 text-foreground/55">Delete permanently?</span>
              <button
                onClick={() => void clear()}
                disabled={clearing}
                className="rounded-full bg-[color:var(--thread)]/15 px-2.5 py-1 text-[color:var(--thread-glow)] transition hover:bg-[color:var(--thread)]/25 disabled:opacity-50"
              >
                {clearing ? "Deleting…" : "Delete"}
              </button>
              <button
                onClick={() => setConfirming(false)}
                disabled={clearing}
                className="rounded-full px-2.5 py-1 text-foreground/55 transition hover:bg-white/5 hover:text-foreground"
              >
                Cancel
              </button>
            </span>
          ) : (
            <button
              onClick={() => setConfirming(true)}
              className="ml-auto rounded-full px-2.5 py-1 text-[11px] font-medium normal-case tracking-normal text-foreground/45 transition hover:bg-white/5 hover:text-foreground max-md:min-h-[34px] max-md:px-3"
              title="Permanently delete this case's activity log"
            >
              Clear
            </button>
          ))}
      </div>
      {entries === null ? (
        <div className="mt-3 flex items-center gap-2 text-xs text-foreground/45">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading…
        </div>
      ) : rows.length === 0 ? (
        <p className="mt-2 text-xs text-foreground/45">{empty}</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {shown.map((entry, i) => {
            const Icon = ICON[entry.action] ?? History;
            return (
              <li key={`${entry.at}-${i}`} className="flex gap-2.5 text-xs">
                <Icon className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--uv)]" />
                <div className="min-w-0">
                  <p className="leading-relaxed text-foreground/80">{entry.text}</p>
                  <p
                    className="mt-0.5 text-[11px] text-foreground/40"
                    title={new Date(entry.at).toLocaleString()}
                  >
                    {entry.actor} · {ago(entry.at)}
                  </p>
                </div>
              </li>
            );
          })}
        </ol>
      )}
      {rows.length > 6 && (
        <button
          onClick={() => setAll((v) => !v)}
          className="mt-3 text-[11px] font-medium text-[color:var(--uv)] hover:underline"
        >
          {all ? "Show less" : `Show all ${rows.length}`}
        </button>
      )}
    </div>
  );
}
