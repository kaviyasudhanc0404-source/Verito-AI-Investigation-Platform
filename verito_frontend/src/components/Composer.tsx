import { useEffect, useRef, useState } from "react";
import {
  Paperclip,
  Mic,
  ArrowUp,
  X,
  FileText,
  Image as ImageIcon,
  Music,
  MapPin,
  MessageSquare,
  Table,
  Video,
  Loader2,
  Square,
} from "lucide-react";
import type { EvidenceItem } from "@/lib/investigation";
import { chatApi } from "@/lib/api";
import { messageOf, toast } from "@/lib/toast";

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

const ICONS: Record<EvidenceItem["kind"], typeof FileText> = {
  image: ImageIcon,
  audio: Music,
  video: Video,
  doc: FileText,
  text: Table,
  chat: MessageSquare,
  map: MapPin,
};
export const iconFor = (k: EvidenceItem["kind"]) => ICONS[k] ?? FileText;

/** Microphone → Whisper transcription, appended to the text. */
function useVoice(onText: (text: string) => void) {
  const [state, setState] = useState<"idle" | "recording" | "transcribing">("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast.error("Voice input is not supported in this browser.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      chunks.current = [];
      rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
        if (blob.size < 1200) {
          setState("idle");
          return;
        }
        setState("transcribing");
        try {
          const { text } = await chatApi.transcribe(blob);
          if (text) onText(text);
        } catch (err) {
          toast.error(messageOf(err, "Speech could not be transcribed."));
        } finally {
          setState("idle");
        }
      };
      recorder.current = rec;
      rec.start();
      setState("recording");
      setTimeout(() => rec.state === "recording" && rec.stop(), 60000); // 1-minute cap
    } catch {
      toast.error("Microphone access was denied.");
    }
  };
  const stop = () => recorder.current?.state === "recording" && recorder.current.stop();
  return { state, start, stop };
}

export function Composer({
  onSubmit,
  placeholder = "Describe the case, ask a question, or attach evidence…",
  autoFocus,
  compact,
  allowFiles = true,
  submitLabel = "INVESTIGATE",
  value,
  onValueChange,
  disabled,
}: {
  onSubmit: (text: string, evidence: EvidenceItem[], rawFiles?: File[]) => void;
  placeholder?: string;
  autoFocus?: boolean;
  compact?: boolean;
  allowFiles?: boolean;
  submitLabel?: string;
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
  const voice = useVoice((spoken) => setText(text ? `${text.trimEnd()} ${spoken}` : spoken));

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
      className={`glass relative rounded-2xl transition ${drag ? "signal-glow" : ""} ${compact ? "p-3" : "p-4"}`}
    >
      {items.length > 0 && (
        <div className="mb-3 flex flex-wrap gap-2">
          {items.map((it, index) => {
            const Icon = iconFor(it.kind);
            return (
              <div
                key={`${it.name}-${index}`}
                className="group inline-flex items-center gap-2 rounded-lg border border-white/10 bg-white/5 px-2.5 py-1.5 text-xs"
              >
                <Icon className="h-3.5 w-3.5 text-[color:var(--paper)]" />
                <span className="max-w-[180px] truncate text-foreground/90">{it.name}</span>
                <button
                  onClick={() => removeItem(index)}
                  className="opacity-60 transition hover:opacity-100"
                  aria-label={`Remove ${it.name}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </div>
            );
          })}
        </div>
      )}

      <textarea
        ref={areaRef}
        autoFocus={autoFocus}
        rows={compact ? 1 : 3}
        placeholder={placeholder}
        value={text}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (compact ? !e.shiftKey : e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            submit();
          }
        }}
        className="min-h-[44px] w-full resize-none bg-transparent px-1 text-[15px] placeholder:text-foreground/40 focus:outline-none disabled:opacity-50"
      />

      <div className="mt-2 flex items-center justify-between gap-2">
        <div className="flex items-center gap-1">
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
                className="grid h-9 w-9 place-items-center rounded-full text-foreground/70 transition hover:bg-white/5 hover:text-foreground"
                aria-label="Attach evidence"
                title="Attach evidence"
              >
                <Paperclip className="h-4 w-4" />
              </button>
            </>
          )}
          <button
            type="button"
            onClick={() => (voice.state === "recording" ? voice.stop() : voice.start())}
            disabled={voice.state === "transcribing"}
            className={`grid h-9 w-9 place-items-center rounded-full transition ${
              voice.state === "recording"
                ? "bg-[color:var(--signal)]/20 text-[color:var(--signal-glow)] animate-pulse-node"
                : "text-foreground/70 hover:bg-white/5 hover:text-foreground"
            }`}
            aria-label={voice.state === "recording" ? "Stop recording" : "Voice input"}
            title={voice.state === "recording" ? "Stop recording" : "Dictate (speech to text)"}
          >
            {voice.state === "transcribing" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : voice.state === "recording" ? (
              <Square className="h-3.5 w-3.5" />
            ) : (
              <Mic className="h-4 w-4" />
            )}
          </button>
          {voice.state === "recording" && (
            <div className="ml-2 flex items-end gap-[3px]" aria-hidden>
              {[6, 12, 8, 16, 10, 14, 7].map((h, i) => (
                <span
                  key={i}
                  className="w-[3px] rounded-full bg-[color:var(--signal-glow)]"
                  style={{ height: h, animation: `float-y 0.9s ease-in-out ${i * 80}ms infinite` }}
                />
              ))}
            </div>
          )}
          {voice.state === "transcribing" && (
            <span className="ml-1 text-[11px] text-foreground/50">Transcribing…</span>
          )}
        </div>

        <button
          onClick={submit}
          disabled={disabled || (!text.trim() && items.length === 0)}
          className="group relative inline-flex items-center gap-2 rounded-full bg-[color:var(--signal)] px-4 py-2 text-xs font-semibold tracking-[0.2em] text-[color:var(--on-signal)] transition hover:bg-[color:var(--signal-glow)] disabled:cursor-not-allowed disabled:opacity-40"
        >
          <span>{submitLabel}</span>
          <ArrowUp className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="pointer-events-none absolute inset-x-3 -bottom-px h-px bg-gradient-to-r from-transparent via-[color:var(--signal)]/60 to-transparent" />
    </div>
  );
}
