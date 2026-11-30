import { useEffect, useRef, useState } from "react";
import { motion } from "framer-motion";
import { ArrowRight, Loader2, X } from "lucide-react";
import { Glyph } from "@/components/brand/Glyph";
import { iconFor, kindOf } from "@/components/Composer";
import { evidenceApi, healthApi, investigationsApi } from "@/lib/api";
import { AGENTS } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { formatBytes } from "./OverviewTab";

const LEADS = [
  "Review purchases from one vendor for split orders, missing deliveries and unusual payments",
  "Check these access logs and emails for a possible data leak",
  "Reconstruct the timeline from these statements and find where they disagree",
];

const PHASE_LABEL = {
  creating: "Opening the file…",
  uploading: "Bagging evidence…",
  starting: "Dispatching agents…",
} as const;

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
    <div className="mx-auto max-w-5xl px-4 py-10 md:px-6 md:py-14">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="flex flex-wrap items-end justify-between gap-4"
      >
        <div>
          <div className="eyebrow">New investigation</div>
          <h1 className="headline mt-3 text-[clamp(2.6rem,6vw,4.4rem)]">
            Open a <em className="signal-text">case file.</em>
          </h1>
          <p className="mt-3 max-w-lg text-sm text-foreground/55">
            Say what needs establishing and bag the evidence. {AGENTS.length} agents take it from
            there.
          </p>
        </div>
        {sampleReady && (
          <button
            onClick={() => void openSample()}
            disabled={openingSample}
            className="btn-ghost"
            title="A finished hospital procurement case: 29 evidence files, the agents' work and the report"
          >
            {openingSample ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Glyph name="dossier" className="h-4 w-4 text-[color:var(--signal)]" />
            )}
            {openingSample ? "Preparing the sample…" : "No files handy? Open a sample case"}
          </button>
        )}
      </motion.div>

      {/* the folder */}
      <motion.div
        initial={{ opacity: 0, y: 20 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.1 }}
        className="mt-10"
      >
        <div className="ml-6 inline-block rounded-t-xl border border-b-0 border-white/10 bg-[oklch(0.2_0.014_258)] px-5 pb-1.5 pt-2.5 font-mono text-[10px] tracking-[0.24em] text-foreground/50">
          CASE FILE · DRAFT
        </div>
        <div className="glass grid gap-0 overflow-hidden rounded-3xl md:grid-cols-[1.15fr_1fr]">
          {/* brief */}
          <div className="border-b border-white/[0.06] p-5 md:border-b-0 md:border-r md:p-7">
            <label className="block">
              <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-foreground/40">
                Case title
              </span>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Untitled case"
                className="headline mt-1 w-full bg-transparent text-3xl placeholder:text-foreground/25 focus:outline-none"
                maxLength={120}
              />
            </label>
            <label className="mt-6 block">
              <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-foreground/40">
                What should the investigation establish?
              </span>
              <textarea
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                rows={6}
                placeholder="e.g. Were goods paid for but never delivered? Who approved the orders?"
                className="mt-2 w-full resize-y rounded-xl border border-white/10 bg-black/20 px-4 py-3 text-[15px] leading-[28px] placeholder:text-foreground/30 focus:border-[color:var(--signal)]/50 focus:outline-none"
                style={{
                  backgroundImage:
                    "repeating-linear-gradient(transparent 0 27px, oklch(1 0 0 / 0.05) 27px 28px)",
                  backgroundPositionY: "11px",
                }}
              />
            </label>
          </div>

          {/* evidence bag */}
          <div
            className="flex flex-col p-5 md:p-7"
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
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                add(e.target.files);
                e.target.value = "";
              }}
            />
            <div className="flex items-center justify-between">
              <span className="font-mono text-[10px] uppercase tracking-[0.24em] text-foreground/40">
                Evidence bag
              </span>
              {files.length > 0 && (
                <span className="font-mono text-[10.5px] text-foreground/45">
                  {files.length} · {formatBytes(files.reduce((s, f) => s + f.size, 0))}
                </span>
              )}
            </div>

            <button
              onClick={() => fileRef.current?.click()}
              className={`mt-3 flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed px-4 text-center transition ${
                files.length ? "py-4" : "flex-1 py-10"
              } ${
                drag
                  ? "border-[color:var(--signal)] bg-[color:var(--signal)]/[0.07]"
                  : "border-white/12 hover:border-[color:var(--signal)]/50 hover:bg-white/[0.02]"
              }`}
            >
              <Glyph
                name="collector"
                className={`h-8 w-8 transition ${drag ? "text-[color:var(--signal)]" : "text-foreground/55"}`}
              />
              <span className="text-sm text-foreground/75">
                {files.length ? "Add more evidence" : "Drop evidence here or choose files"}
              </span>
              {!files.length && (
                <span className="max-w-xs text-[11px] leading-relaxed text-foreground/40">
                  PDF · Word · Excel · CSV · JSON · XML · email · images · audio · ZIP — up to 25 MB
                  each
                </span>
              )}
            </button>

            {files.length > 0 && (
              <ul className="mt-3 max-h-56 space-y-1.5 overflow-y-auto pr-1 sidebar-scrollbar">
                {files.map((f, i) => {
                  const Icon = iconFor(kindOf(f.name));
                  return (
                    <motion.li
                      key={`${f.name}-${i}`}
                      initial={{ opacity: 0, x: 8 }}
                      animate={{ opacity: 1, x: 0 }}
                      className="flex items-center gap-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-2.5 py-2 text-sm"
                    >
                      <span className="font-mono text-[9.5px] text-[color:var(--signal)]">
                        E-{String(i + 1).padStart(3, "0")}
                      </span>
                      <Icon className="h-3.5 w-3.5 shrink-0 text-foreground/45" />
                      <span className="min-w-0 flex-1 truncate">{f.name}</span>
                      <span className="font-mono text-[10.5px] text-foreground/40">
                        {formatBytes(f.size)}
                      </span>
                      <button
                        onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}
                        className="text-foreground/40 hover:text-foreground"
                        aria-label={`Remove ${f.name}`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </motion.li>
                  );
                })}
              </ul>
            )}
          </div>

          {/* actions */}
          <div className="flex flex-wrap items-center gap-3 border-t border-white/[0.06] p-4 md:col-span-2 md:px-7">
            {phase === "uploading" ? (
              <div className="min-w-[180px] flex-1">
                <div className="h-1 overflow-hidden rounded-full bg-white/5">
                  <div
                    className="h-full rounded-full bg-[color:var(--signal)] transition-[width]"
                    style={{ width: `${Math.round(progress * 100)}%` }}
                  />
                </div>
                <div className="mt-1.5 font-mono text-[10.5px] text-foreground/50">
                  Uploading evidence… {Math.round(progress * 100)}%
                </div>
              </div>
            ) : (
              <span className="flex-1 text-xs text-foreground/40">
                Files are fingerprinted with SHA-256 on upload.
              </span>
            )}
            <button onClick={() => create(false)} disabled={busy} className="btn-ghost">
              Save as draft
            </button>
            <button
              onClick={() => create(true)}
              disabled={busy || files.length === 0}
              title={files.length === 0 ? "Add evidence to start the investigation" : undefined}
              className="btn-primary"
            >
              {busy && <Loader2 className="h-4 w-4 animate-spin" />}
              {phase ? PHASE_LABEL[phase] : "Create & investigate"}
              {!busy && <ArrowRight className="h-4 w-4" />}
            </button>
          </div>
        </div>
      </motion.div>

      {/* leads: sticky notes that fill the brief */}
      <div className="mt-10">
        <div className="font-mono text-[10px] uppercase tracking-[0.24em] text-foreground/40">
          Start from a lead
        </div>
        <div className="mt-4 grid gap-4 sm:grid-cols-3">
          {LEADS.map((lead, i) => (
            <motion.button
              key={lead}
              onClick={() => setPrompt(lead)}
              initial={{ opacity: 0, y: 10, rotate: 0 }}
              animate={{ opacity: 1, y: 0, rotate: [-1.5, 1.2, -0.8][i] }}
              whileHover={{ rotate: 0, y: -4 }}
              transition={{ delay: 0.2 + i * 0.08 }}
              className="relative p-4 pt-5 text-left font-hand text-[19px] leading-[1.15] text-[oklch(0.27_0.03_70)] shadow-xl"
              style={{
                background: "linear-gradient(170deg, oklch(0.93 0.11 96), oklch(0.86 0.12 90))",
              }}
            >
              <span className="pin absolute -top-[6px] left-1/2 -translate-x-1/2" />
              {lead}
            </motion.button>
          ))}
        </div>
      </div>
    </div>
  );
}
