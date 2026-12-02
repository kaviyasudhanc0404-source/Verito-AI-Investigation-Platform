import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Loader2, X } from "lucide-react";
import { Glyph, type GlyphName } from "@/components/brand/Glyph";
import { KindIcon, kindOf } from "@/components/Composer";
import { HomeLogo } from "@/components/VeritoWordmark";
import { VoiceButton, VoiceStatus } from "@/components/VoiceButton";
import { appendSpoken, useVoice } from "@/lib/voice";
import { evidenceApi, healthApi, investigationsApi } from "@/lib/api";
import { AGENTS } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { useUsage } from "@/lib/usage";
import { formatBytes } from "./OverviewTab";

const LEADS: { glyph: GlyphName; label: string; text: string; tone: string }[] = [
  {
    glyph: "sheet",
    label: "Procurement",
    tone: "var(--brass)",
    text: "Review purchases from one vendor for split orders, missing deliveries and unusual payments",
  },
  {
    glyph: "fingerprint",
    label: "Data leak",
    tone: "var(--uv)",
    text: "Check these access logs and emails for a possible data leak",
  },
  {
    glyph: "timeline",
    label: "Statements",
    tone: "var(--signal)",
    text: "Reconstruct the timeline from these statements and find where they disagree",
  },
];

const PHASE_LABEL = {
  creating: "Opening the file…",
  uploading: "Bagging evidence…",
} as const;

/**
 * Case intake: one console for the brief and the evidence (files can be dropped anywhere).
 * "Open case file" creates the case and bags the evidence; the investigation itself is started
 * from the case page. Without a title, Verito names the case — provisionally from the brief,
 * then from the finished report.
 */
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
  const storage = useUsage()?.storage; // the limits come from the server, never hard-coded
  const [drag, setDrag] = useState(false);
  const [phase, setPhase] = useState<"" | keyof typeof PHASE_LABEL>("");
  const [progress, setProgress] = useState(0);
  const fileRef = useRef<HTMLInputElement>(null);
  const busy = phase !== "";
  const brief = useRef<HTMLTextAreaElement>(null);
  // An example fills the brief and puts the cursor at its end, ready to edit.
  const useLead = (text: string) => {
    setPrompt(text);
    requestAnimationFrame(() => {
      const el = brief.current;
      if (!el) return;
      el.focus({ preventScroll: true });
      el.setSelectionRange(text.length, text.length);
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    });
  };
  const voice = useVoice((spoken) => setPrompt((p) => appendSpoken(p, spoken)));

  // Copy the files now: the input's FileList is live and is emptied when the input is reset.
  const add = (list: FileList | null) => {
    const picked = Array.from(list ?? []);
    if (picked.length) setFiles((f) => [...f, ...picked]);
  };

  const create = async () => {
    if (!prompt.trim() && !files.length) {
      toast.info("Describe the case or add at least one evidence file.");
      return;
    }
    setPhase("creating");
    let caseId = "";
    try {
      const inv = await investigationsApi.create(title.trim(), prompt.trim());
      caseId = inv.id;
      if (files.length) {
        setPhase("uploading");
        await evidenceApi.upload(inv.id, files, setProgress);
      }
      onCreated(inv.id, "overview");
    } catch (err) {
      toast.error(messageOf(err, "The case could not be created."));
      if (caseId) onCreated(caseId, "overview"); // the case exists; let the analyst fix the evidence there
    } finally {
      setPhase("");
    }
  };

  return (
    <div
      className="mx-auto flex min-h-full max-w-3xl flex-col justify-center px-4 py-10 md:px-6 md:py-14"
      onDragOver={(e) => {
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDrag(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDrag(false);
        add(e.dataTransfer.files);
      }}
    >
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        className="text-center"
      >
        <HomeLogo showText={false} animate className="mx-auto [&_svg]:h-12 [&_svg]:w-12" />
        <h1 className="headline mt-6 text-[clamp(2.3rem,5.5vw,3.8rem)]">
          What are we <em className="signal-text">investigating?</em>
        </h1>
        <p className="mx-auto mt-3 max-w-md text-sm text-foreground/55">
          Brief the agents and bag the evidence. {AGENTS.length} specialists take it from there.
        </p>
      </motion.div>

      {/* the console */}
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08 }}
        className={`float-panel relative mt-9 rounded-[28px] transition ${drag ? "signal-glow" : ""}`}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="Case title (optional — Verito names it for you)"
          maxLength={120}
          className="w-full rounded-t-[28px] border-b border-white/[0.07] bg-transparent px-5 pb-3 pt-5 font-[family-name:var(--font-heading)] text-lg font-semibold tracking-tight placeholder:font-normal placeholder:text-foreground/30 focus:outline-none md:px-6"
        />
        {/* the brief — typed or spoken */}
        <div className="relative">
          <textarea
            ref={brief}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            rows={4}
            aria-label="What should the investigation establish?"
            placeholder={
              {
                idle: "What should the investigation establish? e.g. Were goods paid for but never delivered — and who approved the orders?",
                recording: "Listening… describe what the investigation should establish.",
                transcribing: "Turning your words into text…",
              }[voice.state]
            }
            className="block w-full resize-none bg-transparent py-4 pl-5 pr-16 text-[15.5px] leading-relaxed placeholder:text-foreground/30 focus:outline-none md:pl-6"
          />
          <div className="absolute bottom-3 right-3 md:right-4">
            <VoiceButton voice={voice} disabled={busy} label="Speak the brief instead of typing" />
          </div>
        </div>
        <VoiceStatus voice={voice} className="px-5 pb-3 md:px-6" />

        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2 px-5 pb-3 md:px-6">
            <AnimatePresence initial={false}>
              {files.map((f, i) => (
                <motion.li
                  key={`${f.name}-${i}`}
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="flex max-w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] py-1.5 pl-2 pr-1.5 text-[13px]"
                >
                  <KindIcon
                    kind={kindOf(f.name)}
                    className="h-4 w-4 shrink-0 text-[color:var(--signal)]"
                  />
                  <span className="font-mono text-[10px] text-foreground/40">
                    E-{String(i + 1).padStart(3, "0")}
                  </span>
                  <span className="max-w-[180px] truncate">{f.name}</span>
                  <span className="font-mono text-[10px] text-foreground/35">
                    {formatBytes(f.size)}
                  </span>
                  <button
                    onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}
                    className="grid h-5 w-5 place-items-center rounded-md text-foreground/40 hover:bg-white/10 hover:text-foreground"
                    aria-label={`Remove ${f.name}`}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </motion.li>
              ))}
            </AnimatePresence>
          </ul>
        )}

        {phase === "uploading" && (
          <div className="px-5 pb-3 md:px-6">
            <div className="h-1 overflow-hidden rounded-full bg-white/5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[color:var(--signal)] to-[color:var(--brass)] transition-[width]"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] p-3 md:px-4">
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
          <button
            onClick={() => fileRef.current?.click()}
            className="inline-flex items-center gap-2 rounded-full px-3 py-2 text-sm text-foreground/75 transition hover:bg-white/[0.06] hover:text-foreground"
          >
            <Glyph name="attach" className="h-[18px] w-[18px]" />
            Add evidence
          </button>
          <span className="hidden text-[11.5px] text-foreground/35 lg:inline">
            or drop files anywhere · PDF, Office, CSV, email, images, audio, ZIP
            {storage &&
              ` — up to ${formatBytes(storage.file_limit_bytes)} each, ${formatBytes(storage.case_limit_bytes)} per case`}
          </span>
          <button
            onClick={() => void create()}
            disabled={busy || (!prompt.trim() && files.length === 0)}
            title="Create the case with this brief and evidence — you start the investigation from its page"
            className="btn-primary ml-auto !px-4 !py-2.5"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Glyph name="dossier" className="h-4 w-4" accent="currentColor" />
            )}
            {phase ? PHASE_LABEL[phase] : "Open case file"}
            {!busy && <ArrowRight className="h-4 w-4" />}
          </button>
        </div>

        <AnimatePresence>
          {drag && (
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="pointer-events-none absolute inset-0 grid place-items-center rounded-[28px] border-2 border-dashed border-[color:var(--signal)] bg-[oklch(0.15_0.01_var(--hue)/0.88)]"
            >
              <div className="text-center">
                <Glyph name="collector" className="mx-auto h-10 w-10 text-[color:var(--signal)]" />
                <div className="mt-2 text-sm font-medium">Drop to bag the evidence</div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>

      {/* 1 · example briefs: one click fills the brief */}
      <section className="mt-8" aria-labelledby="examples-label">
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2
            id="examples-label"
            className="font-mono text-[10.5px] uppercase tracking-[0.22em] text-foreground/45"
          >
            Start from an example
          </h2>
          <span className="text-[12px] text-foreground/40">
            Click one to fill in the brief — then add your evidence
          </span>
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          {LEADS.map((lead, i) => {
            const chosen = prompt.trim() === lead.text;
            return (
              <motion.button
                key={lead.label}
                type="button"
                initial={{ opacity: 0, y: 10 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.15 + i * 0.06 }}
                onClick={() => useLead(lead.text)}
                aria-pressed={chosen}
                style={{ ["--lead" as string]: lead.tone }}
                className={`group flex flex-col rounded-2xl border p-4 text-left transition hover:-translate-y-0.5 ${
                  chosen
                    ? "border-[color:var(--lead)]/60 bg-[color:var(--lead)]/[0.08]"
                    : "border-white/[0.07] bg-white/[0.02] hover:border-[color:var(--lead)]/40 hover:bg-white/[0.04]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-[color:var(--lead)]/15 text-[color:var(--lead)]">
                    <Glyph name={lead.glyph} className="h-4 w-4" />
                  </span>
                  <span className="font-[family-name:var(--font-heading)] text-[14px] font-semibold tracking-tight">
                    {lead.label}
                  </span>
                </span>
                <span className="mt-2.5 flex-1 text-[13px] leading-snug text-foreground/65">
                  {lead.text}
                </span>
                <span
                  className={`mt-3 inline-flex items-center gap-1 text-[11.5px] font-medium transition ${
                    chosen
                      ? "text-[color:var(--lead)]"
                      : "text-foreground/35 group-hover:text-[color:var(--lead)]"
                  }`}
                >
                  {chosen ? (
                    "✓ In your brief"
                  ) : (
                    <>
                      Use this brief{" "}
                      <ArrowRight className="h-3 w-3 transition group-hover:translate-x-0.5" />
                    </>
                  )}
                </span>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* 2 · or explore a finished case */}
      <AnimatePresence>
        {sampleReady && (
          <motion.section
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            className="mt-6"
            aria-label="Sample case"
          >
            <div
              className="mb-4 flex items-center gap-3 font-mono text-[10px] uppercase tracking-[0.24em] text-foreground/35"
              aria-hidden
            >
              <span className="h-px flex-1 bg-white/[0.07]" /> or{" "}
              <span className="h-px flex-1 bg-white/[0.07]" />
            </div>
            <div className="flex flex-col gap-4 rounded-2xl border border-[color:var(--uv)]/30 bg-[color:var(--uv)]/[0.06] p-4 sm:flex-row sm:items-center md:p-5">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-[color:var(--uv)]/15 text-[color:var(--uv)]">
                <Glyph name="dossier" className="h-6 w-6" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="font-[family-name:var(--font-heading)] text-[15px] font-semibold tracking-tight">
                  No files handy? Explore a finished case
                </div>
                <p className="mt-0.5 text-[13px] leading-relaxed text-foreground/60">
                  A hospital procurement review with 29 evidence files, the agents’ work and the
                  full report. See what Verito delivers, then ask it questions.
                </p>
              </div>
              <button
                type="button"
                onClick={() => void openSample()}
                disabled={openingSample}
                className="btn-ghost shrink-0 !border-[color:var(--uv)]/40 !px-4 !py-2.5 hover:!border-[color:var(--uv)]/70 hover:!bg-[color:var(--uv)]/10"
              >
                {openingSample ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Preparing…
                  </>
                ) : (
                  <>
                    Open sample case <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </motion.section>
        )}
      </AnimatePresence>
    </div>
  );
}
