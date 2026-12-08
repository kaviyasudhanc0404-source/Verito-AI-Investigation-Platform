import { AnimatePresence, motion } from "framer-motion";
import { AlertCircle, ArrowUp, Check, Loader2, Mic, ShieldCheck, Square, X } from "lucide-react";
import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { assistantApi } from "@/lib/api";
import { appendSpoken, useVoice, type Voice, type VoiceState } from "@/lib/voice";
import { AssistantGlyph } from "./AssistantGlyph";

const MAX_QUESTION = 1000;
const ROUND = "grid h-10 w-10 shrink-0 place-items-center rounded-2xl transition active:scale-95";

/**
 * The question box. Type (Enter sends, Shift+Enter adds a line) or tap the microphone:
 * a recording bar with a live waveform replaces the box, and the transcript is asked
 * straight away (or added to text already typed). Stop ends an answer early.
 */
export function GuideComposer({
  busy,
  focus,
  onSend,
  onStop,
  onMic,
}: {
  busy: boolean;
  focus: boolean;
  onSend: (text: string, spoken?: boolean) => void;
  onStop: () => void;
  onMic: (state: VoiceState) => void;
}) {
  const [text, setText] = useState("");
  const [notice, setNotice] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const voice = useVoice(
    (spoken) => (text.trim() ? setText(appendSpoken(text, spoken)) : onSend(spoken, true)),
    { transcribe: assistantApi.transcribe, report: setNotice },
  );

  useEffect(() => onMic(voice.state), [voice.state, onMic]);
  useEffect(() => () => onMic("idle"), [onMic]);

  useEffect(() => {
    if (!notice) return;
    const id = window.setTimeout(() => setNotice(""), 6000);
    return () => window.clearTimeout(id);
  }, [notice]);

  useEffect(() => {
    if (focus) field.current?.focus(); // on phones, wait for a tap rather than pop the keyboard
  }, [focus]);

  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 140)}px`;
  }, [text, voice.state]);

  const send = (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || voice.state !== "idle" || !text.trim()) return;
    onSend(text);
    setText("");
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      send();
    }
  };

  const recording = voice.state === "recording";
  return (
    <form onSubmit={send} className="relative px-3.5 pb-3.5 pt-2 md:px-5 md:pb-4">
      <AnimatePresence>
        {notice && (
          <motion.p
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            role="alert"
            className="mb-2 flex items-start gap-2 rounded-xl border border-[color:var(--thread)]/30 bg-[color:var(--thread)]/10 px-3 py-2 text-[12px] leading-snug text-foreground/80"
          >
            <AlertCircle className="mt-px h-3.5 w-3.5 shrink-0 text-[color:var(--thread-glow)]" />
            {notice}
          </motion.p>
        )}
      </AnimatePresence>

      <div
        className={`flex items-end gap-1.5 rounded-[22px] border p-1.5 transition duration-300 ${
          recording
            ? "border-[color:var(--signal)]/45 bg-[color:var(--signal)]/[0.07] shadow-[0_0_0_4px_color-mix(in_oklch,var(--signal)_10%,transparent)]"
            : "border-white/10 bg-white/[0.035] focus-within:border-[color:var(--signal)]/45 focus-within:bg-white/[0.05] focus-within:shadow-[0_0_0_4px_color-mix(in_oklch,var(--signal)_12%,transparent)]"
        }`}
      >
        {voice.state === "idle" ? (
          <>
            <button
              type="button"
              onClick={voice.toggle}
              disabled={busy}
              aria-label="Ask by voice"
              title="Ask by voice"
              className={`${ROUND} text-foreground/60 hover:bg-[color:var(--signal)]/10 hover:text-[color:var(--signal-glow)] disabled:opacity-35`}
            >
              <Mic className="h-[18px] w-[18px]" />
            </button>
            <textarea
              ref={field}
              rows={1}
              value={text}
              maxLength={MAX_QUESTION}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              placeholder="Ask about Verito…"
              aria-label="Your question"
              className="max-h-[140px] min-w-0 flex-1 resize-none bg-transparent py-2 text-[16px] leading-6 text-foreground outline-none placeholder:text-foreground/35 md:text-[14.5px]"
            />
          </>
        ) : recording ? (
          <Recorder voice={voice} />
        ) : (
          <div className="flex h-10 min-w-0 flex-1 items-center gap-2.5 pl-2">
            <AssistantGlyph state="thinking" className="h-6 w-6 shrink-0" />
            <span className="truncate text-[13px] text-foreground/65">Transcribing…</span>
            <span className="guide-skeleton h-1.5 min-w-6 flex-1 rounded-full" />
          </div>
        )}

        {recording ? (
          <button
            type="button"
            onClick={voice.toggle}
            aria-label="Done — ask this"
            title="Done"
            className={`${ROUND} bg-gradient-to-br from-[color:var(--signal-glow)] to-[color:var(--signal)] text-[color:var(--on-signal)] shadow-[0_6px_20px_-8px_var(--signal)]`}
          >
            <Check className="h-[18px] w-[18px]" strokeWidth={2.6} />
          </button>
        ) : voice.state === "transcribing" ? (
          <span className={`${ROUND} bg-white/[0.07] text-foreground/50`}>
            <Loader2 className="h-4 w-4 animate-spin" />
          </span>
        ) : busy ? (
          <button
            type="button"
            onClick={onStop}
            aria-label="Stop answering"
            title="Stop"
            className={`${ROUND} border border-white/15 bg-white/[0.08] text-foreground hover:bg-white/[0.12]`}
          >
            <Square className="h-3.5 w-3.5 fill-current" />
          </button>
        ) : (
          <button
            type="submit"
            disabled={!text.trim()}
            aria-label="Send"
            title="Send"
            className={`${ROUND} bg-gradient-to-br from-[color:var(--signal-glow)] to-[color:var(--signal)] text-[color:var(--on-signal)] shadow-[0_6px_20px_-8px_var(--signal)] hover:brightness-110 disabled:from-white/[0.07] disabled:to-white/[0.07] disabled:text-foreground/30 disabled:shadow-none`}
          >
            <ArrowUp className="h-[18px] w-[18px]" strokeWidth={2.4} />
          </button>
        )}
      </div>

      <p className="mt-2 flex items-center justify-between gap-3 px-1 text-[10.5px] leading-snug text-foreground/35">
        <span className="flex min-w-0 items-center gap-1.5">
          <ShieldCheck className="h-3 w-3 shrink-0" />
          <span className="truncate">
            Answers cover Verito only. Don't share case details here.
          </span>
        </span>
        {text.length > MAX_QUESTION * 0.8 && (
          <span className="shrink-0 font-mono">
            {text.length}/{MAX_QUESTION}
          </span>
        )}
      </p>
    </form>
  );
}

/** While recording: cancel, a blinking light with the time, and the live waveform. */
function Recorder({ voice }: { voice: Voice }) {
  return (
    <div className="flex h-10 min-w-0 flex-1 items-center gap-2">
      <button
        type="button"
        onClick={voice.cancel}
        aria-label="Cancel recording"
        title="Cancel"
        className="grid h-8 w-8 shrink-0 place-items-center rounded-xl text-foreground/55 transition hover:bg-white/[0.08] hover:text-foreground"
      >
        <X className="h-4 w-4" />
      </button>
      <span className="relative flex h-2 w-2 shrink-0">
        <span className="absolute inset-0 animate-ping rounded-full bg-[color:var(--signal)]" />
        <span className="relative h-2 w-2 rounded-full bg-[color:var(--signal)]" />
      </span>
      <Elapsed since={voice.startedAt} max={voice.maxMs} />
      <Waveform analyser={voice.meter} />
    </div>
  );
}

function Elapsed({ since, max }: { since: number; max: number }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, []);
  const seconds = Math.floor(Math.min(max, Math.max(0, now - since)) / 1000);
  return (
    <span
      className="w-9 shrink-0 font-mono text-[12px] tabular-nums text-foreground/75"
      aria-live="off"
    >
      {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
    </span>
  );
}

const WAVE_COLORS = ["#dca063", "#e8644a"]; // brass → signal (canvas cannot read CSS variables)

/** The microphone's level as bars scrolling in from the right, drawn on a canvas each frame. */
function Waveform({ analyser }: { analyser: AnalyserNode | null }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const samples = new Uint8Array(analyser?.fftSize ?? 0);
    const levels: number[] = [];
    let frame = 0;
    let last = 0;

    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      const ratio = window.devicePixelRatio || 1;
      const { clientWidth: w, clientHeight: h } = el;
      if (el.width !== Math.round(w * ratio)) {
        el.width = Math.round(w * ratio);
        el.height = Math.round(h * ratio);
      }
      if (now - last > 45) {
        last = now;
        let level = 0.12 + 0.06 * Math.sin(now / 160); // no analyser: a gentle idle wave
        if (analyser) {
          analyser.getByteTimeDomainData(samples);
          let sum = 0;
          for (const v of samples) sum += ((v - 128) / 128) ** 2;
          level = Math.min(1, Math.sqrt(sum / samples.length) * 5);
        }
        levels.push(level);
      }
      const bar = 3;
      const gap = 2.5;
      const count = Math.max(1, Math.floor(w / (bar + gap)));
      while (levels.length > count) levels.shift();

      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, w, h);
      const gradient = ctx.createLinearGradient(0, 0, w, 0);
      gradient.addColorStop(0, WAVE_COLORS[0]);
      gradient.addColorStop(1, WAVE_COLORS[1]);
      ctx.fillStyle = gradient;
      levels.forEach((level, i) => {
        const x = w - (levels.length - i) * (bar + gap);
        const height = Math.max(2.5, level * (h - 4));
        ctx.globalAlpha = 0.35 + 0.65 * (i / levels.length);
        ctx.beginPath();
        if (ctx.roundRect) ctx.roundRect(x, (h - height) / 2, bar, height, 1.5);
        else ctx.rect(x, (h - height) / 2, bar, height);
        ctx.fill();
      });
      ctx.globalAlpha = 1;
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [analyser]);

  return <canvas ref={canvas} className="h-7 min-w-0 flex-1" aria-hidden />;
}
