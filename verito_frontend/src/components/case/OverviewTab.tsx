import { useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Check, Loader2, Pencil, Trash2, X } from "lucide-react";
import { Glyph } from "@/components/brand/Glyph";
import { evidenceApi, investigationsApi } from "@/lib/api";
import type { CaseRecord, EvidenceItem } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { KindIcon } from "@/components/Composer";
import { refreshUsage, useUsage } from "@/lib/usage";
import { ActivityLog } from "./ActivityLog";
import { useCite } from "./Evidence";

export function formatBytes(bytes?: number): string {
  if (!bytes) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  return `${Number((bytes / 1024 / 1024).toFixed(1))} MB`;
}

const STATUS_CHIP: Record<string, string> = {
  uploaded: "border-white/10 bg-white/5 text-foreground/55",
  indexed: "border-[color:var(--clear)]/30 bg-[color:var(--clear)]/10 text-[color:var(--clear)]",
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
  return "bg-gradient-to-r from-[color:var(--signal)] to-[color:var(--brass)]";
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
  const evidence = caseRec.evidence;
  const records = evidence.reduce((sum, e) => sum + (e.records ?? 0), 0);
  const bytes = evidence.reduce((sum, e) => sum + (e.size ?? 0), 0);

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

  const next =
    caseRec.status === "complete"
      ? "The report is ready. Added files? Re-run — files already read are reused."
      : caseRec.status === "processing"
        ? "The agents are working on this case right now."
        : evidence.length
          ? "Evidence is bagged. Start the investigation and let the agents work."
          : "Add the evidence files to investigate.";

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      {/* The brief */}
      <section className="glass rounded-3xl p-6 md:p-7 lg:col-span-2">
        <div className="flex items-center justify-between">
          <div className="eyebrow">The brief</div>
          {!editing && !locked && (
            <button
              onClick={() => {
                setPrompt(caseRec.prompt);
                setEditing(true);
              }}
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs text-foreground/55 hover:bg-white/5 hover:text-foreground max-md:min-h-[34px] max-md:px-3"
            >
              <Pencil className="h-3 w-3" /> Edit
            </button>
          )}
        </div>
        {editing ? (
          <div className="mt-3 space-y-2">
            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              rows={4}
              autoFocus
              className="w-full resize-y rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-[15px] focus:border-[color:var(--signal)]/50 focus:outline-none"
              placeholder="What should the investigation establish?"
            />
            <div className="flex justify-end gap-2">
              <button
                onClick={() => setEditing(false)}
                className="btn-ghost !px-3.5 !py-2 !text-xs"
              >
                <X className="h-3 w-3" /> Cancel
              </button>
              <button
                onClick={async () => {
                  await onUpdatePrompt(prompt);
                  setEditing(false);
                }}
                className="btn-primary !px-3.5 !py-2 !text-xs"
              >
                <Check className="h-3 w-3" /> Save
              </button>
            </div>
          </div>
        ) : (
          <p className="mt-4 whitespace-pre-wrap font-[family-name:var(--font-heading)] text-xl leading-snug tracking-tight text-foreground/90 md:text-2xl">
            {caseRec.prompt || (
              <span className="text-foreground/40">
                No question yet — the agents will look for anything in the evidence that needs
                attention.
              </span>
            )}
          </p>
        )}
      </section>

      {/* Next move */}
      <section className="float-panel relative flex flex-col overflow-hidden rounded-3xl p-6">
        <span
          className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full blur-3xl"
          style={{ background: "oklch(0.55 0.14 35 / 0.3)" }}
          aria-hidden
        />
        <div className="eyebrow relative">Next move</div>
        <p className="relative mt-3 text-sm leading-relaxed text-foreground/75">{next}</p>
        <dl className="relative mt-5 grid grid-cols-3 gap-2 border-y border-white/[0.07] py-4">
          {[
            ["Files", String(evidence.length)],
            ["Records", records ? records.toLocaleString() : "—"],
            ["Size", formatBytes(bytes)],
          ].map(([label, value]) => (
            <div key={label}>
              <dd className="font-[family-name:var(--font-heading)] text-xl font-semibold tracking-tight">
                {value}
              </dd>
              <dt className="mt-0.5 font-mono text-[9.5px] uppercase tracking-[0.2em] text-foreground/40">
                {label}
              </dt>
            </div>
          ))}
        </dl>
        <button
          onClick={onOpenInvestigation}
          disabled={!evidence.length}
          className="btn-primary relative mt-auto w-full !mt-5"
        >
          {caseRec.status === "complete" || caseRec.status === "processing"
            ? "View investigation"
            : "Investigate"}
          <ArrowRight className="h-4 w-4" />
        </button>
      </section>

      {/* Evidence locker */}
      <section
        className={`glass rounded-3xl p-5 transition md:p-6 lg:col-span-3 ${drag ? "signal-glow" : ""}`}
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
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-[family-name:var(--font-heading)] text-lg font-semibold tracking-tight">
            Evidence locker
          </h2>
          <span className="rounded-full bg-white/[0.06] px-2 py-0.5 font-mono text-[10.5px] text-foreground/55">
            {evidence.length}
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
            className="btn-ghost ml-auto !px-3.5 !py-2 !text-xs"
            title={locked ? "Evidence cannot change while the agents are running" : "Add files"}
          >
            <Glyph name="attach" className="h-4 w-4" /> Add files
          </button>
        </div>
        <StorageMeter evidence={evidence} />

        {progress !== null && (
          <div className="mt-3">
            <div className="h-1 overflow-hidden rounded-full bg-white/5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[color:var(--signal)] to-[color:var(--brass)] transition-all"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-[11px] text-foreground/50">
              Uploading… {Math.round(progress * 100)}%
            </div>
          </div>
        )}

        {evidence.length === 0 ? (
          <button
            onClick={() => fileRef.current?.click()}
            className="mt-5 flex w-full flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-white/12 px-4 py-12 text-sm text-foreground/55 transition hover:border-[color:var(--signal)]/50 hover:text-foreground/80"
          >
            <Glyph name="collector" className="h-9 w-9" />
            Drop files here or click to add evidence
            <span className="text-[11px] text-foreground/35">
              PDF · Word · Excel · CSV · JSON · XML · email · images · audio · ZIP
            </span>
          </button>
        ) : (
          <ul className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {evidence.map((item, i) => {
              const status = item.status ?? "uploaded";
              return (
                <motion.li
                  key={item.id}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: Math.min(i * 0.03, 0.4) }}
                  className="group relative flex flex-col rounded-2xl border border-white/[0.07] bg-white/[0.025] p-4 transition hover:border-white/15 hover:bg-white/[0.04]"
                >
                  <div className="flex items-start gap-3">
                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-black/20 text-[color:var(--signal)]">
                      <KindIcon kind={item.kind} className="h-5 w-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10.5px] text-foreground/45">
                          {item.id}
                        </span>
                        <span
                          className={`rounded-full border px-1.5 py-px font-mono text-[9px] uppercase tracking-[0.14em] ${STATUS_CHIP[status] ?? STATUS_CHIP.uploaded}`}
                        >
                          {STATUS_LABEL[status] ?? status}
                        </span>
                      </div>
                      <div className="mt-1 line-clamp-2 break-all text-sm leading-snug text-foreground/90">
                        {item.name}
                      </div>
                    </div>
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-foreground/45">
                    <span>{formatBytes(item.size)}</span>
                    {item.records ? <span>{item.records} records</span> : null}
                    {item.sha256 && (
                      <span
                        className="inline-flex items-center gap-1 font-mono"
                        title={`SHA-256 ${item.sha256}`}
                      >
                        <Glyph name="fingerprint" className="h-3 w-3" accent="currentColor" />
                        {item.sha256.slice(0, 10)}…
                      </span>
                    )}
                  </div>
                  {item.notes && item.notes.length > 0 && (
                    <div
                      className="mt-1.5 truncate text-[11px] text-orange-300/75"
                      title={item.notes.join(" ")}
                    >
                      {item.notes[0]}
                    </div>
                  )}
                  <div className="absolute right-2 top-2 flex gap-1 transition md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100">
                    <button
                      onClick={() => open(item.id)}
                      className="grid h-8 w-8 place-items-center rounded-lg bg-[color:var(--popover)] text-foreground/60 hover:text-foreground"
                      aria-label={`View ${item.name}`}
                      title="View extracted text"
                    >
                      <Glyph name="lens" className="h-4 w-4" accent="currentColor" />
                    </button>
                    <button
                      onClick={() => remove(item)}
                      disabled={locked || removing === item.id}
                      className="grid h-8 w-8 place-items-center rounded-lg bg-[color:var(--popover)] text-foreground/50 hover:text-[color:var(--thread-glow)] disabled:opacity-30"
                      aria-label={`Remove ${item.name}`}
                      title="Remove from the case"
                    >
                      {removing === item.id ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </div>
                </motion.li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Activity + custody */}
      <section className="glass self-start rounded-3xl p-5 md:p-6 lg:col-span-2">
        <ActivityLog
          caseId={caseRec.id}
          refreshKey={`${caseRec.status}|${caseRec.run.status}|${caseRec.evidence.length}|${caseRec.prompt}|${caseRec.title}`}
        />
      </section>
      <section className="glass flex flex-col self-start rounded-3xl p-6">
        <Glyph name="chain" className="h-6 w-6 text-[color:var(--clear)]" />
        <div className="mt-3 font-[family-name:var(--font-heading)] text-base font-semibold">
          Chain of custody
        </div>
        <p className="mt-1.5 text-[13px] leading-relaxed text-foreground/50">
          Every file is fingerprinted (SHA-256) when it is uploaded, so you can later prove the file
          the agents analysed is the file you provided. Originals are stored privately.
        </p>
      </section>
    </div>
  );
}

export async function savePrompt(caseId: string, prompt: string) {
  await investigationsApi.update(caseId, { prompt });
}
