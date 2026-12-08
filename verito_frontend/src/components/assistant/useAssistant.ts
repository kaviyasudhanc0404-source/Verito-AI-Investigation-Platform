import { useCallback, useEffect, useRef, useState } from "react";
import type { AssistantTurn } from "@/lib/api";
import type { VoiceState } from "@/lib/voice";

/** Where an answer is: waiting for its first word, or arriving. */
export type AnswerState = "idle" | "thinking" | "speaking";
/** What the guide is doing: drives its glyph's animation everywhere it appears. */
export type GuideState = AnswerState | "listening";

export interface GuideMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
  spoken?: boolean; // a question asked by voice
  error?: string;
}

export type Assistant = ReturnType<typeof useAssistant>;

/** The chat panel's code, loaded on first open (it stays out of the home page's first download). */
export const loadPanel = () => import("./AssistantPanel");
/** Fetch it ahead of the first click (on hover, focus or touch). */
export const preloadPanel = () => void loadPanel();

const STORAGE_KEY = "verito-guide";
const CONTEXT_TURNS = 10; // recent messages sent with each question (the server accepts 12)
const KEEP = 40; // messages kept for the browser tab
const MAX_TURN_CHARS = 4000;
const OFFLINE = "Couldn't reach the guide. Check your connection and try again.";

let counter = 0;
const nextId = () => `g${Date.now().toString(36)}${counter++}`;

const errorText = (err: unknown) =>
  err instanceof Error && err.name === "ApiError" && err.message ? err.message : OFFLINE;

/**
 * The home-page assistant's conversation: open/closed, the messages, and the answer being
 * streamed. The conversation lasts for the browser tab and is never sent anywhere but the
 * assistant endpoint.
 */
export function useAssistant() {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState<GuideMessage[]>([]);
  const [state, setState] = useState<AnswerState>("idle");
  const [mic, setMic] = useState<VoiceState>("idle"); // reported by the panel's microphone
  const [reading, setReading] = useState(false); // an answer is being read aloud
  const controller = useRef<AbortController | null>(null);

  // restored after the first render, so the server-rendered page matches
  useEffect(() => {
    try {
      const saved: unknown = JSON.parse(sessionStorage.getItem(STORAGE_KEY) ?? "[]");
      if (Array.isArray(saved)) setMessages(saved as GuideMessage[]);
    } catch {
      // storage unavailable or corrupt: start fresh
    }
  }, []);

  useEffect(() => {
    if (state !== "idle") return;
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(messages.slice(-KEEP)));
    } catch {
      // private mode or full storage: the conversation just won't survive a reload
    }
  }, [messages, state]);

  /** Answer the last question of `conversation`, streaming the reply into a new message. */
  const run = useCallback(async (conversation: GuideMessage[]) => {
    const reply: GuideMessage = { id: nextId(), role: "assistant", content: "" };
    const update = (change: (m: GuideMessage) => GuideMessage) =>
      setMessages((all) => all.map((m) => (m.id === reply.id ? change(m) : m)));
    const abort = new AbortController();
    controller.current = abort;
    setMessages([...conversation, reply]);
    setState("thinking");

    const turns: AssistantTurn[] = conversation
      .filter((m) => m.content && !m.error)
      .slice(-CONTEXT_TURNS)
      .map(({ role, content }) => ({ role, content: content.slice(0, MAX_TURN_CHARS) }));
    try {
      const { assistantApi } = await import("@/lib/api");
      await assistantApi.stream(
        turns,
        (piece) => {
          setState("speaking");
          update((m) => ({ ...m, content: m.content + piece }));
        },
        abort.signal,
      );
    } catch (err) {
      if (!abort.signal.aborted) update((m) => ({ ...m, error: errorText(err) }));
    } finally {
      controller.current = null;
      setState("idle");
      // a reply stopped before its first word leaves nothing behind
      setMessages((all) => all.filter((m) => m.id !== reply.id || m.content || m.error));
    }
  }, []);

  const busy = state !== "idle";

  const ask = useCallback(
    (text: string, spoken = false) => {
      const question = text.trim();
      if (!question || busy) return;
      void run([...messages, { id: nextId(), role: "user", content: question, spoken }]);
    },
    [busy, messages, run],
  );

  /** Ask the last question again after a failed answer. */
  const retry = useCallback(() => {
    if (!busy && messages.at(-1)?.error) void run(messages.slice(0, -1));
  }, [busy, messages, run]);

  const stop = useCallback(() => controller.current?.abort(), []);

  const reset = useCallback(() => {
    controller.current?.abort();
    setMessages([]);
  }, []);

  const glyph: GuideState =
    state !== "idle"
      ? state
      : mic === "recording"
        ? "listening"
        : mic === "transcribing"
          ? "thinking"
          : reading
            ? "speaking"
            : "idle";

  return {
    open,
    setOpen,
    messages,
    state,
    glyph,
    mic,
    reading,
    setMic,
    setReading,
    ask,
    retry,
    stop,
    reset,
  };
}
