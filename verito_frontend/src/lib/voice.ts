import { useEffect, useRef, useState } from "react";
import { chatApi } from "@/lib/api";
import { messageOf, toast } from "@/lib/toast";

export type VoiceState = "idle" | "recording" | "transcribing";
const MAX_MS = 60_000; // one-minute cap per recording

/**
 * Microphone → speech-to-text (the backend's Whisper). `onText` receives each transcription;
 * the latest callback is always used, so text typed while recording is never lost.
 */
export function useVoice(onText: (text: string) => void) {
  const [state, setState] = useState<VoiceState>("idle");
  const recorder = useRef<MediaRecorder | null>(null);
  const chunks = useRef<Blob[]>([]);
  const latest = useRef(onText);
  latest.current = onText;

  // leaving the page mid-recording releases the microphone
  useEffect(() => () => recorder.current?.stream.getTracks().forEach((t) => t.stop()), []);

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
          setState("idle"); // too short to be speech
          return;
        }
        setState("transcribing");
        try {
          const { text } = await chatApi.transcribe(blob);
          if (text.trim()) latest.current(text.trim());
          else toast.info("No speech was heard — try again a little closer to the microphone.");
        } catch (err) {
          toast.error(messageOf(err, "Speech could not be transcribed."));
        } finally {
          setState("idle");
        }
      };
      recorder.current = rec;
      rec.start();
      setState("recording");
      setTimeout(() => rec.state === "recording" && rec.stop(), MAX_MS);
    } catch {
      toast.error("Microphone access was denied. Allow it in the browser's site settings.");
    }
  };
  const stop = () => recorder.current?.state === "recording" && recorder.current.stop();
  const toggle = () =>
    state === "recording" ? stop() : state === "idle" ? void start() : undefined;
  return { state, toggle };
}

export type Voice = ReturnType<typeof useVoice>;

/** Appends spoken text to existing text with a single space. */
export const appendSpoken = (text: string, spoken: string) =>
  text.trim() ? `${text.trimEnd()} ${spoken}` : spoken;
