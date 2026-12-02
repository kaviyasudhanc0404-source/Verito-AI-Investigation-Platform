import { Loader2, Mic, Square } from "lucide-react";
import type { Voice } from "@/lib/voice";

/** The round microphone button: record → stop → transcribing. */
export function VoiceButton({
  voice,
  disabled = false,
  label = "Speak instead of typing",
}: {
  voice: Voice;
  disabled?: boolean;
  label?: string;
}) {
  const recording = voice.state === "recording";
  return (
    <button
      type="button"
      onClick={voice.toggle}
      disabled={disabled || voice.state === "transcribing"}
      aria-label={recording ? "Stop recording" : label}
      aria-pressed={recording}
      title={recording ? "Stop recording" : label}
      className={`grid h-10 w-10 shrink-0 place-items-center rounded-full border transition disabled:opacity-40 ${
        recording
          ? "animate-pulse-node border-[color:var(--signal)]/60 bg-[color:var(--signal)]/20 text-[color:var(--signal-glow)]"
          : "border-white/12 bg-white/[0.05] text-foreground/75 hover:border-[color:var(--signal)]/40 hover:bg-white/[0.1] hover:text-foreground"
      }`}
    >
      {voice.state === "transcribing" ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : recording ? (
        <Square className="h-3.5 w-3.5 fill-current" />
      ) : (
        <Mic className="h-[18px] w-[18px]" />
      )}
    </button>
  );
}

/** "Listening" with a live sound bar, or "Transcribing…"; nothing when idle. */
export function VoiceStatus({ voice, className = "" }: { voice: Voice; className?: string }) {
  if (voice.state === "idle") return null;
  return (
    <div
      className={`flex items-center gap-2 text-[11.5px] text-foreground/60 ${className}`}
      aria-live="polite"
    >
      {voice.state === "recording" ? (
        <>
          <span className="flex h-4 items-end gap-[3px]" aria-hidden>
            {[6, 12, 8, 16, 10, 14, 7].map((h, i) => (
              <span
                key={i}
                className="w-[3px] rounded-full bg-[color:var(--signal-glow)]"
                style={{ height: h, animation: `float-y 0.9s ease-in-out ${i * 80}ms infinite` }}
              />
            ))}
          </span>
          Listening — tap the square when you’re done (1 minute max)
        </>
      ) : (
        <>
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Turning your words into text…
        </>
      )}
    </div>
  );
}
