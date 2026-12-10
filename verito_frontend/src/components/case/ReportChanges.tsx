/**
 * What changed since the previous run of the case: findings that are new, no longer
 * reported or changed (priority or figures), hypotheses whose verdict flipped, and the
 * evidence files added or removed. Hidden on a case's first run.
 */

import { ArrowRight, FileMinus2, FilePlus2, GitCompareArrows } from "lucide-react";
import type { ChangedFinding, ReportChanges } from "@/lib/investigation";

const VERDICT_LABEL: Record<string, string> = {
  supported: "Supported",
  contradicted: "Contradicted",
  inconclusive: "Open",
};

function Group({
  title,
  tone,
  items,
  render,
}: {
  title: string;
  tone: string;
  items: ChangedFinding[] | undefined;
  render?: (f: ChangedFinding) => string;
}) {
  if (!items?.length) return null;
  return (
    <div>
      <div className={`text-[10px] font-semibold tracking-widest ${tone}`}>
        {title.toUpperCase()} ({items.length})
      </div>
      <ul className="mt-1 space-y-1 text-sm">
        {items.map((f) => (
          <li key={`${f.id}-${f.title}`} className="flex gap-2">
            <span className="w-11 shrink-0 font-mono text-[11px] text-foreground/45">{f.id}</span>
            <span className="text-foreground/85">
              {f.title}
              {render && <span className="text-foreground/50"> — {render(f)}</span>}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function ReportChangesPanel({ changes }: { changes?: ReportChanges }) {
  if (!changes?.since) return null;
  const { new: added = [], resolved = [], changed = [], verdicts = [] } = changes;
  const filesAdded = changes.files_added ?? [];
  const filesRemoved = changes.files_removed ?? [];
  const nothing =
    !added.length &&
    !resolved.length &&
    !changed.length &&
    !verdicts.length &&
    !filesAdded.length &&
    !filesRemoved.length;
  const since = new Date(changes.since).toLocaleString([], {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });

  return (
    <section className="rounded-xl border border-sky-400/20 bg-sky-400/[0.04] p-4">
      <div className="flex flex-wrap items-center gap-2">
        <GitCompareArrows className="h-4 w-4 text-sky-300" />
        <h3 className="text-xs font-semibold tracking-widest text-sky-200">
          WHAT CHANGED SINCE THE LAST RUN
        </h3>
        <span className="text-[11px] text-foreground/45">previous report: {since}</span>
      </div>
      {nothing ? (
        <p className="mt-2 text-sm text-foreground/70">
          Nothing changed — the same findings, priorities and hypothesis verdicts as the previous
          run.
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-1 gap-4 md:grid-cols-2">
          <Group title="New findings" tone="text-[color:var(--signal-glow)]" items={added} />
          <Group
            title="Changed"
            tone="text-orange-300"
            items={changed}
            render={(f) => f.note ?? ""}
          />
          <Group title="No longer reported" tone="text-foreground/50" items={resolved} />
          {verdicts.length > 0 && (
            <div>
              <div className="text-[10px] font-semibold tracking-widest text-sky-300">
                HYPOTHESIS VERDICTS ({verdicts.length})
              </div>
              <ul className="mt-1 space-y-1 text-sm">
                {verdicts.map((v) => (
                  <li key={v.statement} className="text-foreground/85">
                    <span className="font-mono text-[11px] text-foreground/45">{v.id} </span>
                    {v.statement}{" "}
                    <span className="inline-flex items-center gap-1 text-xs text-foreground/55">
                      {VERDICT_LABEL[v.was] ?? v.was} <ArrowRight className="h-3 w-3" />{" "}
                      <span className="text-foreground/85">{VERDICT_LABEL[v.now] ?? v.now}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {(filesAdded.length > 0 || filesRemoved.length > 0) && (
            <div className="space-y-1 text-xs text-foreground/65 md:col-span-2">
              {filesAdded.length > 0 && (
                <p className="flex gap-1.5">
                  <FilePlus2 className="h-3.5 w-3.5 shrink-0 text-[color:var(--clear)]" /> Added:{" "}
                  {filesAdded.join(", ")}
                </p>
              )}
              {filesRemoved.length > 0 && (
                <p className="flex gap-1.5">
                  <FileMinus2 className="h-3.5 w-3.5 shrink-0 text-foreground/45" /> Removed:{" "}
                  {filesRemoved.join(", ")}
                </p>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
