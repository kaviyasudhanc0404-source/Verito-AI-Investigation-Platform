import { AnimatePresence, motion } from "framer-motion";
import { Maximize2, Minimize2, SquarePen, X } from "lucide-react";
import { useCallback, useEffect, useState, type ReactNode } from "react";
import { useMediaQuery } from "@/lib/media";
import { useSpeaker } from "@/lib/speech";
import { AssistantGlyph } from "./AssistantGlyph";
import { GuideComposer } from "./GuideComposer";
import { Conversation } from "./GuideMessages";
import type { Assistant } from "./useAssistant";

/**
 * The Verito Guide, styled as a case dossier: forensic graph paper under an aurora,
 * viewfinder corners, a red thread that runs while the guide works.
 * Desktop: a panel that drops from the top right, under the launcher. Phones: a sheet
 * between the top capsule and the dock, lifted above the keyboard, which can expand to
 * full screen: the same rounded card, edge to edge with a small margin (the choice is kept
 * until the page is reloaded).
 * Voice: ask by microphone (Whisper); Listen on an answer reads it aloud (the browser's own voices).
 * Loaded on first open (see Assistant.tsx), so it is not part of the home page's first download.
 */

const spring = { type: "spring", stiffness: 380, damping: 32 } as const;

// Where the panel sits. On phones the sheet (between the top capsule and the dock) and full
// screen (over both, inside the safe area) differ only in their top and bottom edges, which
// ease between the two; the keyboard inset replaces the bottom edge while it is open.
const FRAME = {
  full: "top-[calc(env(safe-area-inset-top)+0.5rem)] bottom-[calc(env(safe-area-inset-bottom)+0.5rem)] z-[60]",
  sheet:
    "top-[4.4rem] bottom-[calc(env(safe-area-inset-bottom)+4.35rem)] z-50 md:inset-x-auto md:bottom-auto md:right-5 md:top-[5.6rem] md:h-[min(44rem,calc(100dvh-7.5rem))] md:w-[27rem] md:origin-top-right",
};

export default function AssistantPanel({ assistant }: { assistant: Assistant }) {
  const { open, setOpen, messages, state, glyph, mic, reading, ask, retry, stop, reset } =
    assistant;
  const { setMic, setReading } = assistant;
  const phone = useMediaQuery("(max-width: 767px)");
  const [full, setFull] = useState(false);
  const expanded = phone && full; // full screen is a phone layout; wider screens keep the panel
  const keyboard = useKeyboardInset(open && phone);
  const speaker = useSpeaker();
  const { stop: silence } = speaker;

  useEffect(() => setReading(speaker.speaking !== null), [speaker.speaking, setReading]);
  useEffect(() => {
    if (!open) silence();
  }, [open, silence]);

  // Escape closes; on phones the page behind the sheet stays still
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    const root = document.documentElement;
    const overflow = root.style.overflow;
    if (phone) root.style.overflow = "hidden";
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      root.style.overflow = overflow;
    };
  }, [open, phone, setOpen]);

  // a new question stops any answer being read aloud
  const send = useCallback(
    (text: string, spoken = false) => {
      silence();
      ask(text, spoken);
    },
    [ask, silence],
  );

  const status =
    mic === "recording"
      ? "Listening…"
      : mic === "transcribing"
        ? "Transcribing your question…"
        : state === "thinking"
          ? "Examining the question…"
          : state === "speaking"
            ? "Writing the answer…"
            : reading
              ? "Reading aloud…"
              : "On duty · answers about Verito";

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.div
            key="scrim"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={() => setOpen(false)}
            className="fixed inset-0 z-40 bg-background/60 backdrop-blur-[3px] md:hidden"
            aria-hidden
          />
          <motion.section
            key="panel"
            role="dialog"
            aria-label="Verito Guide"
            initial={{ opacity: 0, y: phone ? 32 : -16, scale: 0.96, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={{ opacity: 0, y: phone ? 32 : -16, scale: 0.96, filter: "blur(6px)" }}
            transition={spring}
            style={keyboard ? { bottom: keyboard + 8 } : undefined}
            className={`float-panel fixed inset-x-2 flex origin-bottom flex-col overflow-hidden rounded-[28px] transition-[top,bottom] duration-300 ease-out ${
              expanded ? FRAME.full : FRAME.sheet
            }`}
          >
            <span className="guide-paper pointer-events-none absolute inset-x-0 top-0 h-72" />
            <Corners />

            <header className="relative flex items-center gap-2.5 py-3.5 pl-4 pr-3 sm:gap-3 sm:pl-5">
              <span className="relative grid h-11 w-11 shrink-0 place-items-center rounded-2xl border border-white/10 bg-gradient-to-br from-white/[0.08] to-white/[0.01] shadow-[inset_0_1px_0_oklch(1_0_0/0.12)]">
                <AssistantGlyph state={glyph} className="h-8 w-8" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate font-mono text-[9.5px] uppercase tracking-[0.24em] text-[color:var(--brass)]/75">
                  Case assistant
                </p>
                <h2 className="truncate font-[family-name:var(--font-heading)] text-[16px] font-semibold leading-tight tracking-tight">
                  Verito Guide
                </h2>
                <p className="mt-0.5 flex items-center gap-1.5 truncate text-[11px] text-foreground/50">
                  <span
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${
                      glyph === "idle"
                        ? "bg-[color:var(--clear)]"
                        : glyph === "listening"
                          ? "animate-pulse bg-[color:var(--uv)]"
                          : "animate-pulse bg-[color:var(--signal)]"
                    }`}
                  />
                  {/* a new line rises in; nothing waits for the old one to leave */}
                  <motion.span
                    key={status}
                    initial={{ opacity: 0, y: 4 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.2 }}
                    className="truncate"
                  >
                    {status}
                  </motion.span>
                </p>
              </div>
              <div className="flex shrink-0 items-center">
                {messages.length > 0 && (
                  <IconButton
                    label="New conversation"
                    onClick={() => {
                      silence();
                      reset();
                    }}
                  >
                    <SquarePen className="h-[17px] w-[17px]" />
                  </IconButton>
                )}
                {phone && (
                  <IconButton
                    label={full ? "Exit full screen" : "Full screen"}
                    onClick={() => setFull(!full)}
                  >
                    {full ? (
                      <Minimize2 className="h-[17px] w-[17px]" />
                    ) : (
                      <Maximize2 className="h-[17px] w-[17px]" />
                    )}
                  </IconButton>
                )}
                <IconButton label="Close" onClick={() => setOpen(false)}>
                  <X className="h-[18px] w-[18px]" />
                </IconButton>
              </div>
            </header>

            {/* the red thread: runs while the guide works */}
            <div className="relative mx-5 h-px overflow-hidden bg-gradient-to-r from-transparent via-white/12 to-transparent">
              {glyph !== "idle" && (
                <span className="animate-laser absolute inset-y-0 left-0 w-1/3 bg-gradient-to-r from-transparent via-[color:var(--signal)] to-transparent" />
              )}
            </div>

            <Conversation
              messages={messages}
              state={state}
              speaker={speaker}
              onAsk={send}
              onRetry={retry}
            />
            <GuideComposer
              busy={state !== "idle"}
              focus={!phone}
              onSend={send}
              onStop={stop}
              onMic={setMic}
            />
          </motion.section>
        </>
      )}
    </AnimatePresence>
  );
}

function IconButton({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="grid h-9 w-9 shrink-0 place-items-center rounded-xl text-foreground/55 transition hover:bg-white/[0.07] hover:text-foreground active:scale-95"
    >
      {children}
    </button>
  );
}

/** Viewfinder corners: the panel framed like a piece of evidence under examination. */
function Corners() {
  const corner = "pointer-events-none absolute h-3.5 w-3.5 border-[color:var(--signal)]/45";
  return (
    <>
      <span className={`${corner} left-2.5 top-2.5 rounded-tl-md border-l border-t`} />
      <span className={`${corner} right-2.5 top-2.5 rounded-tr-md border-r border-t`} />
      <span className={`${corner} bottom-2.5 left-2.5 rounded-bl-md border-b border-l`} />
      <span className={`${corner} bottom-2.5 right-2.5 rounded-br-md border-b border-r`} />
    </>
  );
}

/** Height of the on-screen keyboard on phones (0 when closed), so the sheet can sit above it. */
function useKeyboardInset(active: boolean) {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!active || !viewport) return setInset(0);
    const update = () => {
      const covered = window.innerHeight - viewport.height - viewport.offsetTop;
      setInset(covered > 120 ? covered : 0);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
    };
  }, [active]);
  return inset;
}
