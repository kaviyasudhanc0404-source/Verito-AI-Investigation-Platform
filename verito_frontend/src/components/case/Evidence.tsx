/**
 * Evidence viewer — every citation in the workspace opens the file it cites, scrolled to
 * the quoted passage, with its SHA-256 fingerprint and a download of the original.
 */

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Copy, Download, FileSearch, Fingerprint, Loader2, X } from "lucide-react";
import { evidenceApi, type EvidenceText } from "@/lib/api";
import type { EvidenceItem } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";

interface Target {
  ref: string;
  quote?: string;
}

interface CiteApi {
  open: (ref: string, quote?: string) => void;
  nameOf: (ref: string) => string | undefined;
}

const CiteContext = createContext<CiteApi>({ open: () => undefined, nameOf: () => undefined });

export const useCite = () => useContext(CiteContext);

export function EvidenceViewerProvider({
  investigationId,
  evidence,
  extraNames,
  readOnly,
  children,
}: {
  investigationId: string;
  evidence: EvidenceItem[];
  extraNames?: Record<string, string>;
  /** Shared (read-only) reports show file names but never open the evidence. */
  readOnly?: boolean;
  children: ReactNode;
}) {
  const [target, setTarget] = useState<Target | null>(null);
  const names = useMemo(() => {
    const map = new Map<string, string>(Object.entries(extraNames ?? {}));
    evidence.forEach((e) => map.set(e.id, e.name));
    return map;
  }, [evidence, extraNames]);
  const api = useMemo<CiteApi>(
    () => ({
      open: readOnly
        ? (ref) =>
            toast.info(
              `${ref} · ${names.get(ref) ?? "evidence file"} — files are visible to the case owner only.`,
            )
        : (ref, quote) => setTarget({ ref, quote }),
      nameOf: (ref) => names.get(ref),
    }),
    [names, readOnly],
  );
  return (
    <CiteContext.Provider value={api}>
      {children}
      <AnimatePresence>
        {target && (
          <EvidenceDrawer
            key={target.ref + (target.quote ?? "")}
            investigationId={investigationId}
            target={target}
            onClose={() => setTarget(null)}
          />
        )}
      </AnimatePresence>
    </CiteContext.Provider>
  );
}

/** A citation chip: shows the evidence ID, the file name on hover, opens the viewer on click. */
export function RefChip({
  id,
  quote,
  withName,
}: {
  id: string;
  quote?: string;
  withName?: boolean;
}) {
  const { open, nameOf } = useCite();
  const name = nameOf(id);
  return (
    <button
      type="button"
      onClick={() => open(id, quote)}
      title={name ? `${id} · ${name} — open the evidence` : `Open ${id}`}
      className="inline-flex max-w-full items-center gap-1 whitespace-nowrap rounded-md border border-[color:var(--signal)]/30 bg-[color:var(--signal)]/10 px-1.5 py-0.5 font-mono text-[10px] tracking-widest text-[color:var(--signal-glow)] transition hover:border-[color:var(--signal)]/60 hover:bg-[color:var(--signal)]/20"
    >
      {id}
      {withName && name && (
        <span className="max-w-[160px] truncate font-sans text-[11px] tracking-normal text-foreground/70">
          {name}
        </span>
      )}
    </button>
  );
}

export function RefList({ refs, withName }: { refs: string[]; withName?: boolean }) {
  if (!refs.length) return null;
  return (
    <span className="inline-flex flex-wrap gap-1">
      {refs.map((r) => (
        <RefChip key={r} id={r} withName={withName} />
      ))}
    </span>
  );
}

/** Text with [E-003] or (E-003, E-007) citations rendered as clickable chips. */
export function CitedText({ text }: { text: string }) {
  const parts = text.split(/([[(]E-\d{3,}(?:,\s*E-\d{3,})*[\])])/g);
  return (
    <>
      {parts.map((part, i) => {
        const ids = /^[[(]E-/.test(part) ? part.slice(1, -1).split(/,\s*/) : null;
        return ids ? (
          <span key={i} className="mx-0.5 inline-flex gap-1 align-baseline">
            {ids.map((id) => (
              <RefChip key={id} id={id} />
            ))}
          </span>
        ) : (
          <span key={i}>{part}</span>
        );
      })}
    </>
  );
}

function locate(text: string, quote?: string): [number, number] | null {
  if (!quote) return null;
  const lower = text.toLowerCase();
  const clean = quote.replace(/…$/, "").trim().toLowerCase();
  for (const probe of [clean, clean.slice(0, 80), clean.slice(0, 40)]) {
    if (probe.length < 6) continue;
    const at = lower.indexOf(probe);
    if (at >= 0) return [at, at + probe.length];
  }
  // tolerate collapsed whitespace: match word by word
  const words = clean.split(/\s+/).filter(Boolean).slice(0, 8);
  if (words.length >= 3) {
    const pattern = new RegExp(
      words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+"),
      "i",
    );
    const m = pattern.exec(text);
    if (m) return [m.index, m.index + m[0].length];
  }
  return null;
}

function EvidenceDrawer({
  investigationId,
  target,
  onClose,
}: {
  investigationId: string;
  target: Target;
  onClose: () => void;
}) {
  const [doc, setDoc] = useState<EvidenceText | null>(null);
  const [error, setError] = useState("");
  const markRef = useRef<HTMLElement>(null);

  useEffect(() => {
    evidenceApi
      .view(investigationId, target.ref)
      .then(setDoc)
      .catch((err) => setError(messageOf(err, "The evidence could not be loaded.")));
  }, [investigationId, target.ref]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const span = doc ? locate(doc.text, target.quote) : null;
  useEffect(() => {
    markRef.current?.scrollIntoView({ block: "center" });
  }, [doc]);

  return (
    <>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[60] bg-black/50"
        onClick={onClose}
      />
      <motion.aside
        role="dialog"
        aria-label={`Evidence ${target.ref}`}
        initial={{ x: "100%" }}
        animate={{ x: 0 }}
        exit={{ x: "100%" }}
        transition={{ type: "spring", damping: 30, stiffness: 260 }}
        className="fixed inset-y-0 right-0 z-[61] flex w-full max-w-2xl flex-col border-l border-white/10 bg-[color:var(--popover)] shadow-2xl"
      >
        <header className="flex items-start gap-3 border-b border-white/10 px-5 py-4">
          <FileSearch className="mt-0.5 h-5 w-5 shrink-0 text-[color:var(--signal-glow)]" />
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[10px] tracking-[0.3em] text-[color:var(--uv)]">
              EVIDENCE · {target.ref}
            </div>
            <div className="mt-0.5 truncate text-sm font-semibold">{doc?.name ?? "Loading…"}</div>
            {doc?.sha256 && (
              <button
                onClick={() => {
                  void navigator.clipboard?.writeText(doc.sha256);
                  toast.success("SHA-256 fingerprint copied.");
                }}
                className="mt-1 inline-flex max-w-full items-center gap-1 font-mono text-[10px] text-foreground/45 hover:text-foreground/80"
                title="SHA-256 fingerprint of the uploaded file — copy"
              >
                <Fingerprint className="h-3 w-3 shrink-0" />
                <span className="truncate">{doc.sha256}</span>
                <Copy className="h-3 w-3 shrink-0" />
              </button>
            )}
          </div>
          {doc && (
            <button
              onClick={() =>
                evidenceApi
                  .download(investigationId, doc.id, doc.name, doc.download_url)
                  .catch((err) => toast.error(messageOf(err)))
              }
              className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-2.5 py-1.5 text-xs hover:bg-white/10"
            >
              <Download className="h-3.5 w-3.5" /> Original
            </button>
          )}
          <button
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-full text-foreground/60 hover:bg-white/5 hover:text-foreground"
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </header>
        {target.quote && (
          <div className="border-b border-white/5 bg-[color:var(--uv)]/5 px-5 py-2.5 text-xs text-foreground/75">
            <span className="font-semibold text-[color:var(--uv)]">Cited passage: </span>“
            {target.quote}”
            {doc && !span && (
              <span className="ml-1 text-orange-300/80">
                (not located exactly — showing the file)
              </span>
            )}
          </div>
        )}
        <div className="flex-1 overflow-y-auto px-5 py-4">
          {error ? (
            <p className="text-sm text-red-300">{error}</p>
          ) : !doc ? (
            <div className="flex items-center gap-2 text-sm text-foreground/50">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading the extracted text…
            </div>
          ) : !doc.text ? (
            <p className="text-sm text-foreground/60">
              No text has been extracted from this file yet. Start the investigation to read it.
            </p>
          ) : (
            <pre className="whitespace-pre-wrap break-words font-mono text-[12px] leading-relaxed text-foreground/80">
              {span ? (
                <>
                  {doc.text.slice(0, span[0])}
                  <mark
                    ref={markRef}
                    className="rounded bg-[color:var(--uv)]/30 px-0.5 text-foreground"
                  >
                    {doc.text.slice(span[0], span[1])}
                  </mark>
                  {doc.text.slice(span[1])}
                </>
              ) : (
                doc.text
              )}
              {doc.truncated && "\n\n[… text truncated for display …]"}
            </pre>
          )}
        </div>
      </motion.aside>
    </>
  );
}
