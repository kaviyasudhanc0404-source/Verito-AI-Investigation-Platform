import { useEffect, useRef, useState } from "react";
import { chatApi } from "@/lib/api";
import { messageOf, toast } from "@/lib/toast";

export type VoiceState = "idle" | "recording" | "transcribing";
const MAX_MS = 60_000; // one-minute cap per recording

interface VoiceOptions {
  /** Speech → text. Ask Verito's signed-in endpoint unless given. */
  transcribe?: (audio: Blob) => Promise<{ text: string }>;
  /** Where problems are reported. Toasts unless given. */
  report?: (message: string, kind: "error" | "info") => void;
}

const toastReport = (message: string, kind: "error" | "info") => toast[kind](message);

/**
 * Microphone → speech-to-text (the backend's Whisper). `onText` receives each transcription;
 * the latest callbacks are always used, so text typed while recording is never lost.
 * While recording, `meter` is a live analyser of the microphone (for a waveform) and
 * `startedAt` the start time; `cancel` throws the recording away.
 */
export function useVoice(onText: (text: string) => void, options: VoiceOptions = {}) {
  const [state, setState] = useState<VoiceState>("idle");
  const [meter, setMeter] = useState<AnalyserNode | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const recorder = useRef<MediaRecorder | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const chunks = useRef<Blob[]>([]);
  const discard = useRef(false);
  const latest = useRef({ onText, ...options });
  latest.current = { onText, ...options };

  const report = (message: string, kind: "error" | "info") =>
    (latest.current.report ?? toastReport)(message, kind);

  const release = () => {
    recorder.current?.stream.getTracks().forEach((t) => t.stop());
    void audio.current?.close().catch(() => undefined);
    audio.current = null;
    setMeter(null);
  };

  // leaving the page mid-recording releases the microphone and sends nothing
  useEffect(
    () => () => {
      discard.current = true;
      if (recorder.current?.state === "recording") recorder.current.stop();
      release();
    },
    [],
  );

  const start = async () => {
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      report("Voice input is not supported in this browser.", "error");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      report("Microphone access was denied. Allow it in the browser's site settings.", "error");
      return;
    }
    const rec = new MediaRecorder(stream);
    chunks.current = [];
    discard.current = false;
    rec.ondataavailable = (e) => e.data.size && chunks.current.push(e.data);
    rec.onstop = async () => {
      release();
      const blob = new Blob(chunks.current, { type: rec.mimeType || "audio/webm" });
      if (discard.current || blob.size < 1200) {
        setState("idle"); // cancelled, or too short to be speech
        return;
      }
      setState("transcribing");
      try {
        const { text } = await (latest.current.transcribe ?? chatApi.transcribe)(blob);
        if (text.trim()) latest.current.onText(text.trim());
        else report("No speech was heard — try again a little closer to the microphone.", "info");
      } catch (err) {
        report(messageOf(err, "Speech could not be transcribed."), "error");
      } finally {
        setState("idle");
      }
    };
    try {
      const context = new AudioContext();
      const analyser = context.createAnalyser();
      analyser.fftSize = 512;
      context.createMediaStreamSource(stream).connect(analyser);
      audio.current = context;
      setMeter(analyser);
    } catch {
      // no Web Audio: recording still works, just without a live level
    }
    recorder.current = rec;
    rec.start();
    setStartedAt(Date.now());
    setState("recording");
    setTimeout(() => rec.state === "recording" && rec.stop(), MAX_MS);
  };

  const stop = () => recorder.current?.state === "recording" && recorder.current.stop();
  const cancel = () => {
    discard.current = true;
    stop();
  };
  const toggle = () =>
    state === "recording" ? stop() : state === "idle" ? void start() : undefined;
  return { state, toggle, cancel, meter, startedAt, maxMs: MAX_MS };
}

export type Voice = ReturnType<typeof useVoice>;

/** Appends spoken text to existing text with a single space. */
export const appendSpoken = (text: string, spoken: string) =>
  text.trim() ? `${text.trimEnd()} ${spoken}` : spoken;
