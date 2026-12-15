import { useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, Loader2, X } from "lucide-react";
import { Glyph, type GlyphName } from "@/components/brand/Glyph";
import { KindIcon, kindOf } from "@/components/Composer";
import { HomeLogo } from "@/components/VeritoWordmark";
import { CoachDismiss, CoachMark } from "@/components/CoachMark";
import { useFirstTime } from "@/lib/first-time";
import { VoiceButton, VoiceStatus } from "@/components/VoiceButton";
import { appendSpoken, useVoice } from "@/lib/voice";
import { evidenceApi, investigationsApi } from "@/lib/api";
import type { SampleCase } from "@/lib/sample";
import { AGENTS } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { useUsage } from "@/lib/usage";
import { useMediaQuery } from "@/lib/media";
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
  sample,
  newUser = false,
}: {
  onCreated: (id: string, tab: "overview" | "investigation" | "report") => void;
  /** The finished demo case (from the app, shared with the sidebar). */
  sample: SampleCase;
  /** No cases yet: point out the demo case once. */
  newUser?: boolean;
}) {
  const [sampleTip, dismissSampleTip] = useFirstTime(
    "verito.sampleHint",
    sample.ready && newUser,
    900,
  );
  const openDemo = () => {
    dismissSampleTip();
    void sample.open();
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
  const narrow = useMediaQuery("(max-width: 479px)"); // shorter placeholders on phones
  const brief = useRef<HTMLTextAreaElement>(null);
  // An example fills the brief and puts the cursor at its end, ready to edit.
  const chooseLead = (text: string) => {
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
      className="mx-auto flex min-h-full max-w-3xl flex-col px-4 pb-10 pt-4 sm:justify-center sm:py-10 md:px-6 md:py-14"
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
        <HomeLogo
          showText={false}
          animate
          className="mx-auto [&_svg]:h-10 [&_svg]:w-10 sm:[&_svg]:h-12 sm:[&_svg]:w-12"
        />
        <h1 className="headline mt-4 text-[clamp(2.05rem,9.4vw,3.8rem)] sm:mt-6">
          What are we <em className="signal-text">investigating?</em>
        </h1>
        <p className="mx-auto mt-2.5 max-w-[22rem] text-[13.5px] leading-relaxed text-foreground/55 sm:mt-3 sm:max-w-md sm:text-sm">
          Brief the agents and bag the evidence. {AGENTS.length} specialists take it from there.
        </p>
      </motion.div>

      {/* the console */}
      <motion.div
        initial={{ opacity: 0, y: 18 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ delay: 0.08 }}
        className={`float-panel relative mt-6 rounded-[24px] transition sm:mt-9 sm:rounded-[28px] ${drag ? "signal-glow" : ""}`}
      >
        <input
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder={
            narrow ? "Case title (optional)" : "Case title (optional — Verito names it for you)"
          }
          aria-label="Case title (optional — Verito names it for you)"
          maxLength={120}
          enterKeyHint="next"
          className="w-full rounded-t-[inherit] border-b border-white/[0.07] bg-transparent px-4 pb-3 pt-4 font-[family-name:var(--font-heading)] text-[16px] font-semibold tracking-tight placeholder:font-normal placeholder:text-foreground/30 focus:outline-none sm:px-5 sm:pt-5 md:px-6 md:text-lg"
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
                idle: narrow
                  ? "What should the investigation establish? e.g. Were goods paid for but never delivered?"
                  : "What should the investigation establish? e.g. Were goods paid for but never delivered — and who approved the orders?",
                recording: "Listening… describe what the investigation should establish.",
                transcribing: "Turning your words into text…",
              }[voice.state]
            }
            className="block w-full resize-none bg-transparent py-3.5 pl-4 pr-14 text-[16px] leading-relaxed placeholder:text-foreground/30 focus:outline-none sm:py-4 sm:pl-5 sm:pr-16 md:pl-6 md:text-[15.5px]"
          />
          <div className="absolute bottom-2.5 right-2.5 sm:bottom-3 sm:right-3 md:right-4">
            <VoiceButton voice={voice} disabled={busy} label="Speak the brief instead of typing" />
          </div>
        </div>
        <VoiceStatus voice={voice} className="px-4 pb-3 sm:px-5 md:px-6" />

        {files.length > 0 && (
          <ul className="flex flex-wrap gap-2 px-4 pb-3 sm:px-5 md:px-6">
            <AnimatePresence initial={false}>
              {files.map((f, i) => (
                <motion.li
                  key={`${f.name}-${i}`}
                  layout
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  exit={{ opacity: 0, scale: 0.9 }}
                  className="flex min-w-0 max-w-full items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] py-1.5 pl-2 pr-1.5 text-[13px]"
                >
                  <KindIcon
                    kind={kindOf(f.name)}
                    className="h-4 w-4 shrink-0 text-[color:var(--signal)]"
                  />
                  <span className="font-mono text-[10px] text-foreground/40">
                    E-{String(i + 1).padStart(3, "0")}
                  </span>
                  <span className="min-w-0 max-w-[180px] truncate">{f.name}</span>
                  <span className="font-mono text-[10px] text-foreground/35">
                    {formatBytes(f.size)}
                  </span>
                  <button
                    onClick={() => setFiles((list) => list.filter((_, j) => j !== i))}
                    className="grid h-6 w-6 shrink-0 place-items-center rounded-md text-foreground/40 hover:bg-white/10 hover:text-foreground"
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
          <div className="px-4 pb-3 sm:px-5 md:px-6">
            <div className="h-1 overflow-hidden rounded-full bg-white/5">
              <div
                className="h-full rounded-full bg-gradient-to-r from-[color:var(--signal)] to-[color:var(--brass)] transition-[width]"
                style={{ width: `${Math.round(progress * 100)}%` }}
              />
            </div>
          </div>
        )}

        <div className="grid grid-cols-2 items-center gap-2 border-t border-white/[0.07] p-2.5 sm:flex sm:p-3 md:px-4">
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
            className="inline-flex h-11 min-w-0 items-center justify-center gap-1.5 rounded-full sm:shrink-0 border border-white/10 bg-white/[0.03] px-3 text-[13.5px] text-foreground/80 transition hover:bg-white/[0.06] hover:text-foreground active:scale-[0.98] sm:h-auto sm:justify-start sm:gap-2 sm:border-transparent sm:bg-transparent sm:py-2 sm:text-sm"
          >
            <Glyph name="attach" className="h-[18px] w-[18px] shrink-0" />
            <span className="truncate">
              Add <span className="max-[359px]:hidden">evidence</span>
              <span className="min-[360px]:hidden">files</span>
            </span>
            {files.length > 0 && (
              <span className="grid h-5 min-w-5 place-items-center rounded-full bg-[color:var(--signal)]/15 px-1 font-mono text-[10px] text-[color:var(--signal-glow)]">
                {files.length}
              </span>
            )}
          </button>
          <span className="hidden min-w-0 flex-1 text-[11.5px] leading-snug text-foreground/35 lg:inline">
            or drop files anywhere · PDF, Office, CSV, email, images, audio, ZIP
            {storage &&
              ` — up to ${formatBytes(storage.file_limit_bytes)} each, ${formatBytes(storage.case_limit_bytes)} per case`}
          </span>
          <button
            onClick={() => void create()}
            disabled={busy || (!prompt.trim() && files.length === 0)}
            title="Create the case with this brief and evidence — you start the investigation from its page"
            className="btn-primary h-11 min-w-0 !px-3.5 !py-0 sm:ml-auto sm:shrink-0 sm:h-auto sm:!px-4 sm:!py-2.5"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Glyph
                name="dossier"
                className="h-4 w-4 shrink-0 max-sm:hidden"
                accent="currentColor"
              />
            )}
            <span className="truncate">
              {phase ? (
                PHASE_LABEL[phase]
              ) : (
                <>
                  Open case<span className="max-sm:hidden"> file</span>
                </>
              )}
            </span>
            {!busy && <ArrowRight className="h-4 w-4 shrink-0" />}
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
      <p className="mt-2.5 text-balance px-2 text-center text-[11px] leading-relaxed text-foreground/35 lg:hidden">
        PDF, Office, CSV, email, images, audio, ZIP
        {storage && (
          <span className="whitespace-nowrap">
            {" "}
            · up to {formatBytes(storage.file_limit_bytes)} each
          </span>
        )}
      </p>

      {/* 1 · example briefs: one tap fills the brief (a swipeable rail on phones) */}
      <section className="mt-6 sm:mt-7" aria-labelledby="examples-label">
        <div className="mb-2.5 flex items-baseline justify-between gap-x-4 px-1">
          <h2
            id="examples-label"
            className="whitespace-nowrap font-mono text-[10px] uppercase tracking-[0.22em] text-foreground/40"
          >
            Start from an example
          </h2>
          <span className="whitespace-nowrap text-[11.5px] text-foreground/35 max-[359px]:hidden">
            <span className="lg:hidden">Swipe · tap to use</span>
            <span className="max-lg:hidden">Click one to fill in the brief</span>
          </span>
        </div>
        <div className="no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-2.5 overflow-x-auto px-4 pb-1 md:-mx-6 md:scroll-px-6 md:px-6 lg:mx-0 lg:grid lg:grid-cols-3 lg:overflow-visible lg:px-0 lg:pb-0">
          {LEADS.map((lead, i) => {
            const chosen = prompt.trim() === lead.text;
            return (
              <motion.button
                key={lead.label}
                type="button"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.12 + i * 0.05 }}
                onClick={() => chooseLead(lead.text)}
                aria-pressed={chosen}
                title={lead.text}
                style={{ ["--lead" as string]: lead.tone }}
                className={`group relative flex w-[min(14.5rem,68vw)] shrink-0 snap-start flex-col justify-start rounded-xl border px-3 py-2.5 text-left transition active:scale-[0.98] lg:w-auto lg:px-3.5 lg:py-3 ${
                  chosen
                    ? "border-[color:var(--lead)]/55 bg-[color:var(--lead)]/[0.07]"
                    : "border-white/[0.07] bg-white/[0.02] hover:border-[color:var(--lead)]/35 hover:bg-white/[0.04]"
                }`}
              >
                <span className="flex items-center gap-2 pr-5">
                  <span className="grid h-6 w-6 shrink-0 place-items-center rounded-md bg-[color:var(--lead)]/15 text-[color:var(--lead)]">
                    <Glyph name={lead.glyph} className="h-3.5 w-3.5" />
                  </span>
                  <span className="text-[13px] font-semibold tracking-tight">{lead.label}</span>
                </span>
                <span className="mt-1.5 line-clamp-2 text-[12px] leading-snug text-foreground/55 lg:text-[12.5px]">
                  {lead.text}
                </span>
                <span
                  className={`absolute right-3 top-3 text-[11px] transition ${
                    chosen
                      ? "text-[color:var(--lead)]"
                      : "text-foreground/25 group-hover:translate-x-0.5 group-hover:text-[color:var(--lead)]"
                  }`}
                  aria-hidden
                >
                  {chosen ? "✓" : <ArrowRight className="h-3.5 w-3.5" />}
                </span>
              </motion.button>
            );
          })}
        </div>
      </section>

      {/* 2 · the demo case: a finished investigation to explore (pointed out once to new users) */}
      <AnimatePresence>
        {sample.ready && (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative mx-auto mt-6 w-full max-w-xl"
          >
            <CoachMark
              show={sampleTip}
              side="bottom"
              anchored
              className="bottom-full left-1/2 mb-3 w-[min(300px,calc(100vw-32px))] -translate-x-1/2 !bg-[color:var(--popover)]"
              icon={
                <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[color:var(--uv)]/15 text-[color:var(--uv)]">
                  <Glyph name="dossier" className="h-5 w-5" />
                </span>
              }
              title="New to Verito? Start here"
              label="Try the demo case"
              actions={
                <>
                  <CoachDismiss onClick={dismissSampleTip} />
                  <button
                    type="button"
                    onClick={openDemo}
                    className="btn-primary !px-4 !py-2 !text-xs"
                  >
                    Open the demo
                  </button>
                </>
              }
            >
              See a finished vendor payment-fraud investigation — its evidence, the agents’ work and
              the full report. It’s free and doesn’t use any of your daily runs.
            </CoachMark>

            <div
              className={`flex items-center gap-3 rounded-2xl border border-[color:var(--uv)]/25 bg-gradient-to-r from-[color:var(--uv)]/[0.09] via-[color:var(--uv)]/[0.03] to-transparent p-2.5 sm:gap-3.5 sm:rounded-full sm:p-2.5 ${
                sampleTip ? "animate-pulse-node" : ""
              }`}
            >
              <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-[color:var(--uv)]/15 text-[color:var(--uv)] sm:h-10 sm:w-10">
                <Glyph name="dossier" className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-2 text-[13.5px] font-semibold text-foreground">
                  No files handy?
                  <span className="rounded-full bg-[color:var(--uv)]/15 px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.18em] text-[color:var(--uv)]">
                    Demo
                  </span>
                </div>
                <p className="mt-0.5 line-clamp-2 text-[12px] leading-snug text-foreground/55 sm:text-[12.5px]">
                  Explore a finished payment-fraud investigation
                  <span className="max-sm:hidden"> with its full report</span>.
                </p>
              </div>
              <button
                type="button"
                onClick={openDemo}
                disabled={sample.opening}
                aria-label="Open the demo case"
                className="group inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full border border-[color:var(--uv)]/45 px-3.5 text-[12.5px] font-semibold text-[color:var(--uv)] transition hover:border-[color:var(--uv)] hover:bg-[color:var(--uv)]/10 active:scale-95 disabled:opacity-60 sm:h-auto sm:px-4 sm:py-2"
              >
                {sample.opening ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span className="max-sm:hidden">Opening…</span>
                  </>
                ) : (
                  <>
                    <span className="max-sm:hidden">Open the demo</span>
                    <span className="sm:hidden">Open</span>
                    <ArrowRight className="h-3.5 w-3.5 transition group-hover:translate-x-0.5" />
                  </>
                )}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
