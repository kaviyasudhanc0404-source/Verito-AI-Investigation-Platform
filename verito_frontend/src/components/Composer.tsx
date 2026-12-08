import { useEffect, useRef, useState } from "react";
import { ArrowUp, X } from "lucide-react";
import { Glyph, KIND_GLYPH } from "@/components/brand/Glyph";
import type { EvidenceItem } from "@/lib/investigation";
import { appendSpoken, useVoice } from "@/lib/voice";
import { VoiceButton, VoiceStatus } from "./VoiceButton";

/** Same categories as the backend (utils/file_detector.py); the server's value replaces this after upload. */
export function kindOf(name: string): EvidenceItem["kind"] {
  const n = name.toLowerCase();
  if (/\.(png|jpe?g|webp|gif|heic|bmp|tiff?)$/.test(n)) return "image";
  if (/\.(mp3|wav|m4a|ogg|flac)$/.test(n)) return "audio";
  if (/\.(mp4|mov|avi|mkv)$/.test(n)) return "video";
  if (/\.(eml|msg)$/.test(n)) return "chat";
  if (/\.(txt|csv|xlsx?|json|xml)$/.test(n)) return "text";
  return "doc";
}

/** The evidence-kind glyph (document, sheet, image, audio, video, email, location). */
export function KindIcon({ kind, className }: { kind: EvidenceItem["kind"]; className?: string }) {
  return <Glyph name={KIND_GLYPH[kind] ?? "doc"} className={className} />;
}

export function Composer({
  onSubmit,
  placeholder = "Describe the case, ask a question, or attach evidence…",
  autoFocus,
  compact,
  allowFiles = true,
  sendLabel = "Send",
  value,
  onValueChange,
  disabled,
}: {
  onSubmit: (text: string, evidence: EvidenceItem[], rawFiles?: File[]) => void;
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
  allowFiles?: boolean;
  /** Accessible name of the round send button. */
  sendLabel?: string;
  value?: string;
  onValueChange?: (text: string) => void;
  disabled?: boolean;
}) {
  const [ownText, setOwnText] = useState("");
  const text = value ?? ownText;
  const setText = (next: string) => (onValueChange ? onValueChange(next) : setOwnText(next));
  const [items, setItems] = useState<EvidenceItem[]>([]);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  // Raw File objects so the caller can upload them
  const rawFilesRef = useRef<File[]>([]);
  const voice = useVoice((spoken) => setText(appendSpoken(text, spoken)));

  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 220)}px`;
  }, [text]);

  const addFiles = (files: FileList | null) => {
    if (!files || !allowFiles) return;
    const fileArray = Array.from(files);
    const next: EvidenceItem[] = fileArray.map((f, i) => ({
      id: `E-${String(items.length + i + 1).padStart(3, "0")}`,
      name: f.name,
      kind: kindOf(f.name),
      size: f.size,
    }));
    rawFilesRef.current = [...rawFilesRef.current, ...fileArray];
    setItems((s) => [...s, ...next]);
  };

  const removeItem = (index: number) => {
    rawFilesRef.current = rawFilesRef.current.filter((_, i) => i !== index);
    setItems((s) => s.filter((_, i) => i !== index));
  };

  const submit = () => {
    if (disabled || (!text.trim() && items.length === 0)) return;
    onSubmit(text.trim(), items, rawFilesRef.current);
    setText("");
    setItems([]);
    rawFilesRef.current = [];
  };

  const round = "grid h-10 w-10 shrink-0 place-items-center rounded-full transition";

  return (
    <div
      onDragOver={(e) => {
        if (!allowFiles) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        if (!allowFiles) return;
        e.preventDefault();
        setDrag(false);
        addFiles(e.dataTransfer.files);
      }}
      className={`glass relative rounded-[22px] p-2 transition focus-within:border-[color:var(--signal)]/40 ${drag ? "signal-glow" : ""}`}
    >
      {items.length > 0 && (
        <div className="mb-2 flex flex-wrap gap-2 px-1 pt-1">
          {items.map((it, index) => (
            <div
              key={`${it.name}-${index}`}
              className="group inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs"
            >
              <KindIcon kind={it.kind} className="h-3.5 w-3.5 text-[color:var(--signal)]" />
              <span className="max-w-[180px] truncate text-foreground/90">{it.name}</span>
              <button
                onClick={() => removeItem(index)}
                className="opacity-60 transition hover:opacity-100"
                aria-label={`Remove ${it.name}`}
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          ))}
        </div>
      )}

      {/* one row, like a chat box: [attach] [mic] text [send] */}
      <div className="flex items-end gap-2">
        {allowFiles && (
          <>
            <input
              ref={fileRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onClick={() => fileRef.current?.click()}
              className={`${round} border border-white/12 bg-white/[0.05] text-foreground/75 hover:bg-white/[0.1] hover:text-foreground`}
              aria-label="Attach evidence"
              title="Attach evidence"
            >
              <Glyph name="attach" className="h-[18px] w-[18px]" />
            </button>
          </>
        )}
        <VoiceButton voice={voice} disabled={disabled} label="Speak your question" />

        <textarea
          ref={areaRef}
          autoFocus={autoFocus}
          rows={compact ? 1 : 3}
          placeholder={
            { idle: placeholder, recording: "Listening…", transcribing: "Transcribing…" }[
              voice.state
            ]
          }
          value={text}
          disabled={disabled}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && (compact ? !e.shiftKey : e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              submit();
            }
          }}
          className="min-h-[40px] min-w-0 flex-1 resize-none self-center bg-transparent px-1 py-2 text-[16px] leading-6 md:text-[15px] placeholder:text-foreground/40 focus:outline-none disabled:opacity-50"
        />

        <button
          type="button"
          onClick={submit}
          disabled={disabled || (!text.trim() && items.length === 0)}
          aria-label={sendLabel}
          title={sendLabel}
          className={`${round} bg-[color:var(--signal)] text-[color:var(--on-signal)] shadow-[0_6px_18px_-6px_color-mix(in_oklch,var(--signal)_70%,transparent)] hover:bg-[color:var(--signal-glow)] disabled:cursor-not-allowed disabled:bg-white/[0.08] disabled:text-foreground/35 disabled:shadow-none`}
        >
          <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.4} />
        </button>
      </div>

      <VoiceStatus voice={voice} className="px-3 pb-1 pt-2" />
    </div>
  );
}
