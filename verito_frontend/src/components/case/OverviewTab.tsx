import { useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  Eye,
  Fingerprint,
  Loader2,
  Pencil,
  Trash2,
  UploadCloud,
  X,
} from "lucide-react";
import { evidenceApi, investigationsApi } from "@/lib/api";
import type { CaseRecord, EvidenceItem } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { iconFor } from "@/components/Composer";
import { refreshUsage, useUsage } from "@/lib/usage";
import { ActivityLog } from "./ActivityLog";
import { useCite } from "./Evidence";

export function formatBytes(bytes?: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

const STATUS_CHIP: Record<string, string> = {
  uploaded: "border-white/10 bg-white/5 text-foreground/55",
  indexed: "border-emerald-400/30 bg-emerald-400/10 text-emerald-300",
  indexed_with_warnings: "border-orange-400/30 bg-orange-400/10 text-orange-300",
  empty: "border-orange-400/30 bg-orange-400/10 text-orange-300",
  failed: "border-red-500/30 bg-red-500/10 text-red-300",
};
const STATUS_LABEL: Record<string, string> = {
  uploaded: "Waiting",
  indexed: "Read",
  indexed_with_warnings: "Read · notes",
  empty: "No text",
  failed: "Unreadable",
};

export function useUploader(caseId: string, onDone: () => void) {
  const [progress, setProgress] = useState<number | null>(null);
  const upload = async (files: File[]) => {
    if (!files.length) return;
    setProgress(0);
    try {
      await evidenceApi.upload(caseId, files, setProgress);
      toast.success(`${files.length} file${files.length === 1 ? "" : "s"} added to the case.`);
      onDone();
      void refreshUsage();
    } catch (err) {
      toast.error(messageOf(err, "Upload failed."));
    } finally {
      setProgress(null);
    }
  };
  return { progress, upload };
}

function meterTone(fraction: number) {
  if (fraction >= 0.9) return "bg-[color:var(--thread-glow)]";
  if (fraction >= 0.7) return "bg-orange-400";
  return "bg-gradient-to-r from-[color:var(--signal)] to-[color:var(--paper)]";
}

/** "42 MB of 100 MB" for this case and for the account (sample files are not counted). */
function StorageMeter({ evidence }: { evidence: EvidenceItem[] }) {
  const usage = useUsage();
  if (!usage) return null;
  const caseBytes = evidence.reduce((sum, e) => sum + (e.shared ? 0 : (e.size ?? 0)), 0);
  const rows: [string, number, number][] = [
    ["This case", caseBytes, usage.storage.case_limit_bytes],
    ["Your account", usage.storage.used_bytes, usage.storage.limit_bytes],
  ];
  return (
    <div className="mt-3 grid gap-3 sm:grid-cols-2">
      {rows.map(([label, used, limit]) => {
        const fraction = limit ? Math.min(used / limit, 1) : 0;
        return (
          <div key={label}>
            <div className="flex justify-between text-[11px] text-foreground/50">
              <span>{label}</span>
              <span className="font-mono">
                {formatBytes(used)} of {formatBytes(limit)}
              </span>
            </div>
            <div
              className="mt-1 h-1.5 overflow-hidden rounded-full bg-white/5"
              role="meter"
              aria-label={`${label} storage`}
              aria-valuenow={Math.round(fraction * 100)}
              aria-valuemin={0}
              aria-valuemax={100}
            >
              <div
                className={`h-full rounded-full transition-all ${meterTone(fraction)}`}
                style={{ width: `${Math.max(fraction * 100, used ? 1 : 0)}%` }}
              />
            </div>
          </div>
        );
      })}
      {evidence.some((e) => e.shared) && (
        <p className="text-[11px] text-foreground/40 sm:col-span-2">
          Sample files are stored once for everyone and do not use your storage.
        </p>
      )}
    </div>
  );
}

export function OverviewTab({
  caseRec,
  onRefresh,
  onUpdatePrompt,
  onOpenInvestigation,
}: {
  caseRec: CaseRecord;
  onRefresh: () => void;
  onUpdatePrompt: (prompt: string) => Promise<void>;
  onOpenInvestigation: () => void;
}) {
  const { open } = useCite();
  const [editing, setEditing] = useState(false);
  const [prompt, setPrompt] = useState(caseRec.prompt);
  const [drag, setDrag] = useState(false);
  const [removing, setRemoving] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const locked = caseRec.status === "processing";
  const { progress, upload } = useUploader(caseRec.id, onRefresh);

  const remove = async (item: EvidenceItem) => {
    setRemoving(item.id);
    try {
      await evidenceApi.remove(caseRec.id, item.id);
      onRefresh();
      void refreshUsage();
    } catch (err) {
      toast.error(messageOf(err, "The file could not be removed."));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="min-w-0 space-y-5">
        {/* Question */}
        <section className="glass rounded-2xl p-5">
          <div className="flex items-center justify-between">
            <div className="text-xs font-semibold tracking-widest text-foreground/60">
              CASE QUESTION
            </div>
            {!editing && !locked && (
              <button
                onClick={() => {
                  setPrompt(caseRec.prompt);
                  setEditing(true);
                }}
                className="inline-flex items-center gap-1 text-xs text-foreground/55 hover:text-foreground"
              >
                <Pencil className="h-3 w-3" /> Edit
              </button>
            )}
          </div>
          {editing ? (
            <div className="mt-2 space-y-2">
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={4}
                className="w-full resize-y rounded-lg border border-white/10 bg-black/20 px-3 py-2 text-sm focus:border-[color:var(--paper)]/50 focus:outline-none"
                placeholder="What should the investigation establish?"
              />
              <div className="flex justify-end gap-2">
                <button
                  onClick={() => setEditing(false)}
                  className="rounded-lg px-3 py-1.5 text-xs hover:bg-white/5"
                >
                  <X className="mr-1 inline h-3 w-3" /> Cancel
                </button>
                <button
                  onClick={async () => {
                    await onUpdatePrompt(prompt);
                    setEditing(false);
                  }}
                  className="rounded-lg bg-white/10 px-3 py-1.5 text-xs hover:bg-white/15"
                >
                  <Check className="mr-1 inline h-3 w-3" /> Save
                </button>
              </div>
            </div>
          ) : (
            <p className="mt-2 whitespace-pre-wrap text-[15px] leading-relaxed text-foreground/85">
              {caseRec.prompt || (
                <span className="text-foreground/45">
                  No question yet — the agents will look for anything in the evidence that needs
                  attention.
                </span>
              )}
            </p>
          )}
        </section>

        {/* Evidence */}
        <section
          className={`glass rounded-2xl p-5 transition ${drag ? "signal-glow" : ""}`}
          onDragOver={(e) => {
            if (locked) return;
            e.preventDefault();
            setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (!locked) void upload(Array.from(e.dataTransfer.files));
          }}
        >
          <div className="flex flex-wrap items-center gap-2">
            <div className="text-xs font-semibold tracking-widest text-foreground/60">EVIDENCE</div>
            <span className="font-mono text-[11px] text-foreground/40">
              {caseRec.evidence.length} file{caseRec.evidence.length === 1 ? "" : "s"}
            </span>
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                void upload(Array.from(e.target.files ?? []));
                e.target.value = "";
              }}
            />
            <button
              onClick={() => fileRef.current?.click()}
              disabled={locked || progress !== null}
              className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs hover:bg-white/10 disabled:opacity-40"
              title={locked ? "Evidence cannot change while the agents are running" : "Add files"}
            >
              <UploadCloud className="h-3.5 w-3.5" /> Add files
            </button>
          </div>
          <StorageMeter evidence={caseRec.evidence} />

          {progress !== null && (
            <div className="mt-3">
              <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[color:var(--signal)] to-[color:var(--paper)] transition-all"
                  style={{ width: `${Math.round(progress * 100)}%` }}
                />
              </div>
              <div className="mt-1 text-[11px] text-foreground/50">
                Uploading… {Math.round(progress * 100)}%
              </div>
            </div>
          )}

          {caseRec.evidence.length === 0 ? (
            <button
              onClick={() => fileRef.current?.click()}
              className="mt-4 flex w-full flex-col items-center gap-2 rounded-xl border border-dashed border-white/15 px-4 py-10 text-sm text-foreground/55 hover:border-[color:var(--signal)]/40 hover:text-foreground/80"
            >
              <UploadCloud className="h-6 w-6" />
              Drop files here or click to add evidence
              <span className="text-[11px] text-foreground/40">
                PDF · Word · Excel · CSV · JSON · XML · email · images · audio · ZIP
              </span>
            </button>
          ) : (
            <ul className="mt-3 divide-y divide-white/5">
              {caseRec.evidence.map((item) => {
                const Icon = iconFor(item.kind);
                const status = item.status ?? "uploaded";
                return (
                  <li key={item.id} className="flex items-center gap-3 py-2.5">
                    <Icon className="h-4 w-4 shrink-0 text-[color:var(--paper)]" />
                    <span className="w-12 shrink-0 font-mono text-[11px] tracking-widest text-[color:var(--signal-glow)]">
                      {item.id}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm text-foreground/90">{item.name}</div>
                      <div className="flex flex-wrap items-center gap-x-3 text-[11px] text-foreground/40">
                        <span>{formatBytes(item.size)}</span>
                        {item.records ? <span>{item.records} records</span> : null}
                        {item.sha256 && (
                          <span
                            className="inline-flex items-center gap-1 font-mono"
                            title={`SHA-256 ${item.sha256}`}
                          >
                            <Fingerprint className="h-3 w-3" /> {item.sha256.slice(0, 12)}…
                          </span>
                        )}
                      </div>
                      {item.notes && item.notes.length > 0 && (
                        <div
                          className="mt-0.5 truncate text-[11px] text-orange-300/75"
                          title={item.notes.join(" ")}
                        >
                          {item.notes[0]}
                        </div>
                      )}
                    </div>
                    <span
                      className={`hidden shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-semibold tracking-wider sm:inline ${STATUS_CHIP[status] ?? STATUS_CHIP.uploaded}`}
                    >
                      {(STATUS_LABEL[status] ?? status).toUpperCase()}
                    </span>
                    <button
                      onClick={() => open(item.id)}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-foreground/50 hover:bg-white/5 hover:text-foreground"
                      aria-label={`View ${item.name}`}
                      title="View extracted text"
                    >
                      <Eye className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => remove(item)}
                      disabled={locked || removing === item.id}
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-md text-foreground/40 hover:bg-white/5 hover:text-red-300 disabled:opacity-30"
                      aria-label={`Remove ${item.name}`}
                      title="Remove from the case"
                    >
                      {removing === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>

      {/* Next step */}
      <aside className="space-y-4 lg:sticky lg:top-4 lg:self-start">
        <div className="glass rounded-2xl p-5">
          <div className="text-xs font-semibold tracking-widest text-foreground/60">NEXT STEP</div>
          {caseRec.status === "complete" ? (
            <p className="mt-2 text-sm text-foreground/80">
              The report is ready. Adding files? Re-run the investigation — files already read are
              reused.
            </p>
          ) : caseRec.status === "processing" ? (
            <p className="mt-2 text-sm text-foreground/80">The agents are working on this case.</p>
          ) : caseRec.evidence.length ? (
            <p className="mt-2 text-sm text-foreground/80">
              Evidence is ready. Start the investigation to let the agents analyse it.
            </p>
          ) : (
            <p className="mt-2 text-sm text-foreground/80">
              Add the evidence files to investigate.
            </p>
          )}
          <button
            onClick={onOpenInvestigation}
            disabled={!caseRec.evidence.length}
            className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-[color:var(--signal)] px-4 py-2.5 text-xs font-semibold tracking-[0.2em] text-[color:var(--on-signal)] transition hover:bg-[color:var(--signal-glow)] disabled:opacity-40"
          >
            {caseRec.status === "complete" || caseRec.status === "processing"
              ? "VIEW INVESTIGATION"
              : "INVESTIGATE"}
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
        <div className="glass rounded-2xl p-5">
          <ActivityLog
            caseId={caseRec.id}
            refreshKey={`${caseRec.status}|${caseRec.run.status}|${caseRec.evidence.length}|${caseRec.prompt}|${caseRec.title}`}
          />
        </div>
        <div className="rounded-2xl border border-white/5 p-4 text-[11px] leading-relaxed text-foreground/45">
          Every file is fingerprinted (SHA-256) when it is uploaded, so you can later prove the file
          the agents analysed is the file you provided. Originals are stored privately.
        </div>
      </aside>
    </div>
  );
}

export async function savePrompt(caseId: string, prompt: string) {
  await investigationsApi.update(caseId, { prompt });
}
