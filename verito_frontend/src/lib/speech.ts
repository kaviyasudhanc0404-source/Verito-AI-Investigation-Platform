import { useCallback, useEffect, useState } from "react";
import { speakLinks } from "./links";

/**
 * Reads answers aloud with the browser's own voices (nothing leaves the device).
 * Text is spoken sentence by sentence: Chrome cuts a single long utterance off after ~15 s.
 */

const PREFERRED = /natural|neural|online|google|samantha|daniel|serena|aria|jenny|guy/i;

function pickVoice(): SpeechSynthesisVoice | null {
  const voices = window.speechSynthesis.getVoices().filter((v) => v.lang.startsWith("en"));
  return (
    voices.find((v) => PREFERRED.test(v.name) && v.lang === "en-US") ??
    voices.find((v) => PREFERRED.test(v.name)) ??
    voices.find((v) => v.default) ??
    voices[0] ??
    null
  );
}

/** Markdown → sentences worth hearing (no symbols, list markers or headings' hashes). */
export function spokenSentences(markdown: string): string[] {
  const text = speakLinks(markdown)
    .split("\n")
    .map((line) =>
      line
        .replace(/^\s*(#{1,6}\s+|[-*•]\s+|\d+[.)]\s+|>\s?)/, "")
        .replace(/\*\*|__|[*_`]/g, "")
        .replace(/\[(E-\d+[^\]]*)\]/g, "")
        .trim(),
    )
    .filter(Boolean)
    .map((line) => (/[.!?:;]$/.test(line) ? line : `${line}.`))
    .join(" ");
  return text.match(/[^.!?]+[.!?]+["')\]]*\s*/g)?.map((s) => s.trim()) ?? [text];
}

export function useSpeaker() {
  const [speaking, setSpeaking] = useState<string | null>(null);
  const [supported, setSupported] = useState(false);

  useEffect(() => {
    if (!("speechSynthesis" in window)) return;
    setSupported(true);
    window.speechSynthesis.getVoices(); // starts loading the voice list
    return () => window.speechSynthesis.cancel();
  }, []);

  const stop = useCallback(() => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
    setSpeaking(null);
  }, []);

  /** Read `markdown` aloud as message `id` (any reading in progress stops first). */
  const speak = useCallback((id: string, markdown: string) => {
    if (!("speechSynthesis" in window)) return;
    const synth = window.speechSynthesis;
    synth.cancel();
    const voice = pickVoice();
    const sentences = spokenSentences(markdown);
    sentences.forEach((sentence, i) => {
      const utterance = new SpeechSynthesisUtterance(sentence);
      if (voice) utterance.voice = voice;
      utterance.rate = 1.03;
      if (i === sentences.length - 1) {
        utterance.onend = () => setSpeaking((current) => (current === id ? null : current));
      }
      utterance.onerror = () => setSpeaking((current) => (current === id ? null : current));
      synth.speak(utterance);
    });
    setSpeaking(id);
  }, []);

  return { speaking, speak, stop, supported };
}

export type Speaker = ReturnType<typeof useSpeaker>;
