import { useEffect, useRef, useState } from "react";
import { FolderPlus, Loader2, Play, Sparkles, UploadCloud, X } from "lucide-react";
import { VeritoWordmark } from "@/components/VeritoWordmark";
import { iconFor, kindOf } from "@/components/Composer";
import { evidenceApi, healthApi, investigationsApi } from "@/lib/api";
import { messageOf, toast } from "@/lib/toast";
import { formatBytes } from "./OverviewTab";

const SUGGESTIONS = [
  "Review purchases from one vendor for split orders, missing deliveries and unusual payments",
  "Check these access logs and emails for a possible data leak",
  "Reconstruct the timeline from these statements and find where they disagree",
];

export function NewCase({
  onCreated,
}: {
  onCreated: (id: string, tab: "overview" | "investigation" | "report") => void;
}) {
  const [sampleReady, setSampleReady] = useState(false);
  const [openingSample, setOpeningSample] = useState(false);
  useEffect(() => {
    void healthApi.ping(20000).then((h) => setSampleReady(!!h?.sample_case));
  }, []);

  const openSample = async () => {
    setOpeningSample(true);
    try {
      const sample = await investigationsApi.openSample();
      onCreated(sample.id, "report");
    } catch (err) {
      toast.error(messageOf(err, "The sample case could not be opened."));
    } finally {
      setOpeningSample(false);
    }
  };
  const [title, setTitle] = useState("");
  const [prompt, setPrompt] = useState("");
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [phase, setPhase] = useState<"" | "creating" | "uploading" | "starting">("");
  const [progress, setProgress] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = phase !== "";

  const add = (list: FileList | null) => list && setFiles((f) => [...f, ...Array.from(list)]);

  const create = async (start: boolean) => {
    if (!prompt.trim() && !files.length) {
      toast.info("Describe the case or add at least one evidence file.");
      return;
    }
    setPhase("creating");
    let caseId = "";
    try {
      const name = title.trim() || prompt.trim().split(/[.\n]/)[0].slice(0, 70) || "Untitled case";
      const inv = await investigationsApi.create(name, prompt.trim());
      caseId = inv.id;
      if (files.length) {
        setPhase("uploading");
        await evidenceApi.upload(inv.id, files, setProgress);
      }
      if (start && files.length) {
        setPhase("starting");
        await investigationsApi.startRun(inv.id, false);
      }
      onCreated(inv.id, start && files.length ? "investigation" : "overview");
    } catch (err) {
      toast.error(messageOf(err, "The case could not be created."));
      if (caseId) onCreated(caseId, "overview"); // the case exists; let the analyst fix the evidence there
    } finally {
      setPhase("");
    }
  };

  return (
    <div className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-4 py-12">
      <div className="mb-8 text-center">
        <VeritoWordmark size="md" />
        <div className="mt-6 text-lg text-foreground/80 md:text-xl">Open a new case</div>
        <div className="mt-1 text-sm text-muted-foreground">
          Describe what needs investigating and add the evidence. Ten AI agents do the rest.
        </div>
        {sampleReady && (
          <button
            onClick={() => void openSample()}
            disabled={openingSample}
            className="mt-5 inline-flex items-center gap-2 rounded-full border border-[color:var(--gold)]/40 bg-[color:var(--gold)]/10 px-4 py-2 text-xs font-semibold tracking-widest text-[color:var(--gold)] transition hover:bg-[color:var(--gold)]/20 disabled:opacity-60"
            title="A finished hospital procurement case: 29 evidence files, the agents' work and the report"
          >
            {openingSample ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            {openingSample ? "PREPARING THE SAMPLE…" : "NO FILES HANDY? TRY A SAMPLE CASE"}
          </button>
        )}
      </div>

      <div
        className={`glass space-y-4 rounded-2xl p-5 transition ${drag ? "crimson-glow" : ""}`}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          add(e.dataTransfer.files);
        }}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Case title (optional)"
          className="w-full bg-transparent text-base font-semibold placeholder:text-foreground/35 focus:outline-none"
          maxLength={120}
        />
        <textarea
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={4}
          placeholder="What should the investigation establish? e.g. “Were goods paid for but never delivered? Who approved the orders?”"
          className="w-full resize-y rounded-xl border border-white/10 bg-black/20 px-3 py-2.5 text-[15px] placeholder:text-foreground/35 focus:border-[color:var(--crimson)]/40 focus:outline-none"
        />

        <input
          ref={fileRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            add(e.target.files);
            e.target.value = "";
          }}
        />
        {files.length === 0 ? (
          <button
            onClick={() => fileRef.current?.click()}
            className="flex w-full flex-col items-center gap-1.5 rounded-xl border border-dashed border-white/15 px-4 py-7 text-sm text-foreground/55 transition hover:border-[color:var(--crimson)]/40 hover:text-foreground/80"
          >
            <UploadCloud className="h-6 w-6" />
            Drop evidence here or click to choose files
            <span className="text-[11px] text-foreground/40">
              PDF · Word · Excel · CSV · JSON · XML · email · images · audio · ZIP — up to 25 MB
              each
            </span>
          </button>
        ) : (
          <div className="rounded-xl border border-white/10 p-3">
            <div className="mb-2 flex items-center text-xs text-foreground/55">
              {files.length} file{files.length === 1 ? "" : "s"} ·{" "}
              {formatBytes(files.reduce((s, f) => s + f.size, 0))}
              <button
                onClick={() => fileRef.current?.click()}
                className="ml-auto text-[color:var(--gold)] hover:underline"
              >
                Add more
              </button>
            </div>
            <ul className="max-h-48 space-y-1 overflow-y-auto">
              {files.map((f, i) => {
                const Icon = iconFor(kindOf(f.name));
                return (
                  <li key={`${f.name}-${i}`} className="flex items-center gap-2 text-sm">
                    <Icon className="h-3.5 w-3.5 shrink-0 text-[color:var(--gold)]" />
                    <span className="min-w-0 flex-1 truncate">{f.name}</span>
                    <span className="font-mono text-[11px] text-foreground/40">
                      {formatBytes(f.size)}
                    </span>
                    <button
                      onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}
                      className="text-foreground/40 hover:text-foreground"
                      aria-label={`Remove ${f.name}`}
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {phase === "uploading" && (
          <div>
            <div className="h-1.5 overflow-hidden rounded-full bg-white/5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[color:var(--crimson)] to-[color:var(--gold)]"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
            <div className="mt-1 text-[11px] text-foreground/50">
              Uploading evidence… {Math.round(progress * 100)}%
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2">
          <button
            onClick={() => create(false)}
            disabled={busy}
            className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 text-xs font-semibold tracking-widest hover:bg-white/5 disabled:opacity-40"
          >
            <FolderPlus className="h-3.5 w-3.5" /> CREATE CASE
          </button>
          <button
            onClick={() => create(true)}
            disabled={busy || files.length === 0}
            title={files.length === 0 ? "Add evidence to start the investigation" : undefined}
            className="crimson-glow inline-flex items-center gap-2 rounded-full bg-[color:var(--crimson)] px-5 py-2 text-xs font-semibold tracking-[0.2em] text-white hover:bg-[color:var(--crimson-glow)] disabled:opacity-40"
          >
            {busy ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Play className="h-3.5 w-3.5" />
            )}
            {phase === "creating"
              ? "CREATING…"
              : phase === "uploading"
                ? "UPLOADING…"
                : phase === "starting"
                  ? "STARTING…"
                  : "CREATE & INVESTIGATE"}
          </button>
        </div>
      </div>

      <div className="mt-6 flex flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            onClick={() => setPrompt(s)}
            className="rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs text-foreground/70 transition hover:border-[color:var(--crimson)]/40 hover:bg-[color:var(--crimson)]/10 hover:text-foreground"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}
