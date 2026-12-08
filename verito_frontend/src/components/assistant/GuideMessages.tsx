import { motion } from "framer-motion";
import {
  ArrowUpRight,
  Check,
  Copy,
  FileStack,
  Gauge,
  Mic,
  RotateCcw,
  Share2,
  ShieldCheck,
  Square,
  Users,
  Volume2,
  Workflow,
  type LucideIcon,
} from "lucide-react";
import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { BriefMarkdown } from "@/components/case/BriefMarkdown";
import { AGENTS } from "@/lib/investigation";
import type { Speaker } from "@/lib/speech";
import { AssistantGlyph } from "./AssistantGlyph";
import type { AnswerState, GuideMessage } from "./useAssistant";

const LEADS: { icon: LucideIcon; text: string }[] = [
  { icon: Workflow, text: "How does an investigation work?" },
  { icon: Users, text: `What do the ${AGENTS.length} agents do?` },
  { icon: FileStack, text: "Which files can I upload?" },
  { icon: ShieldCheck, text: "Is my evidence private?" },
  { icon: Share2, text: "How do I share a report?" },
  { icon: Gauge, text: "What are the daily limits?" },
];

const rise = { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 } } as const;

/** The messages, following the answer as it streams unless the reader scrolls up. */
export function Conversation({
  messages,
  state,
  speaker,
  onAsk,
  onRetry,
}: {
  messages: GuideMessage[];
  state: AnswerState;
  speaker: Speaker;
  onAsk: (text: string) => void;
  onRetry: () => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const follow = useRef(true);
  const count = useRef(messages.length);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el || !messages.length) return; // the welcome screen stays at the top
    if (messages.length !== count.current) follow.current = true; // a new question: jump to it
    count.current = messages.length;
    if (follow.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  return (
    <div
      ref={scroller}
      onScroll={(e) => {
        const el = e.currentTarget;
        follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
      }}
      className="no-scrollbar relative flex-1 overflow-y-auto overscroll-contain px-4 py-5 md:px-5"
    >
      {messages.length === 0 ? (
        <Welcome onAsk={onAsk} />
      ) : (
        <ol className="space-y-6" aria-live="polite" aria-busy={state !== "idle"}>
          {messages.map((m, i) =>
            m.role === "user" ? (
              <Question key={m.id} message={m} />
            ) : (
              <Reply
                key={m.id}
                message={m}
                state={i === messages.length - 1 ? state : "idle"}
                speaker={speaker}
                onRetry={onRetry}
              />
            ),
          )}
        </ol>
      )}
    </div>
  );
}

/** The guide's lens in a slowly turning scope, over a briefing and six leads to follow. */
function Welcome({ onAsk }: { onAsk: (text: string) => void }) {
  return (
    <div className="flex min-h-full flex-col items-center justify-center text-center">
      <motion.div
        initial={{ opacity: 0, scale: 0.85 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ type: "spring", stiffness: 260, damping: 22 }}
        className="relative grid h-[5.25rem] w-[5.25rem] place-items-center md:h-[6.5rem] md:w-[6.5rem] [@media(max-height:720px)]:h-16 [@media(max-height:720px)]:w-16"
      >
        <span className="absolute inset-2 rounded-full bg-[radial-gradient(circle,color-mix(in_oklch,var(--signal)_24%,transparent),transparent_70%)] blur-md" />
        <svg
          viewBox="0 0 104 104"
          className="guide-scope absolute inset-0 h-full w-full"
          aria-hidden
        >
          <circle
            cx="52"
            cy="52"
            r="50"
            fill="none"
            stroke="var(--brass)"
            strokeOpacity=".28"
            strokeDasharray="3 6"
          />
          {[0, 90, 180, 270].map((angle) => (
            <path
              key={angle}
              d="M52 0V8"
              stroke="var(--brass)"
              strokeOpacity=".6"
              strokeWidth="1.5"
              strokeLinecap="round"
              transform={`rotate(${angle} 52 52)`}
            />
          ))}
        </svg>
        <svg
          viewBox="0 0 104 104"
          className="guide-scope-reverse absolute inset-3 h-[calc(100%-1.5rem)] w-[calc(100%-1.5rem)]"
          aria-hidden
        >
          <circle
            cx="52"
            cy="52"
            r="50"
            fill="none"
            stroke="var(--uv)"
            strokeOpacity=".3"
            strokeDasharray="1 7"
            strokeLinecap="round"
          />
        </svg>
        <AssistantGlyph className="relative h-11 w-11 md:h-14 md:w-14 [@media(max-height:720px)]:h-9 [@media(max-height:720px)]:w-9" />
      </motion.div>

      <motion.p
        {...rise}
        transition={{ delay: 0.08 }}
        className="mt-3 font-mono text-[10px] uppercase tracking-[0.26em] text-[color:var(--brass)]/80 md:mt-4"
      >
        Orientation briefing
      </motion.p>
      <motion.h3
        {...rise}
        transition={{ delay: 0.14 }}
        className="headline mt-2 text-[26px] leading-[1.02] md:text-[29px]"
      >
        What would you
        <br />
        like <em className="signal-text">to know?</em>
      </motion.h3>
      <motion.p
        {...rise}
        transition={{ delay: 0.2 }}
        className="mt-2.5 max-w-[19.5rem] text-[13px] leading-relaxed text-foreground/55 md:mt-3 [@media(max-height:720px)]:hidden"
      >
        Type a question, or tap{" "}
        <Mic className="inline h-3.5 w-3.5 -translate-y-px text-[color:var(--signal-glow)]" /> and
        just ask. I'll walk you through cases, agents, files and privacy.
      </motion.p>

      <div className="mt-4 grid w-full grid-cols-2 gap-2 md:mt-5">
        {LEADS.map(({ icon: Icon, text }, i) => (
          <motion.button
            key={text}
            {...rise}
            transition={{ delay: 0.26 + i * 0.05 }}
            type="button"
            onClick={() => onAsk(text)}
            className="group relative flex flex-col items-start overflow-hidden rounded-2xl border border-white/[0.08] bg-white/[0.025] p-2.5 text-left md:p-3 transition hover:border-[color:var(--signal)]/40 hover:bg-[color:var(--signal)]/[0.06] active:scale-[0.98]"
          >
            <span className="flex w-full items-center justify-between font-mono text-[9px] uppercase tracking-[0.22em] text-foreground/35">
              Lead {String(i + 1).padStart(2, "0")}
              <Icon className="h-3.5 w-3.5 text-[color:var(--signal)] transition group-hover:scale-110" />
            </span>
            <span className="mt-1.5 pr-3 text-[12.5px] md:mt-2 leading-snug text-foreground/80 group-hover:text-foreground">
              {text}
            </span>
            <ArrowUpRight className="absolute bottom-2.5 right-2.5 h-3.5 w-3.5 text-foreground/0 transition group-hover:text-foreground/50" />
          </motion.button>
        ))}
      </div>
    </div>
  );
}

function Question({ message }: { message: GuideMessage }) {
  return (
    <motion.li {...rise} className="flex justify-end">
      <div className="max-w-[86%] rounded-[20px] rounded-br-md border border-[color:var(--signal)]/25 bg-gradient-to-br from-[color:var(--signal)]/[0.2] to-[color:var(--signal)]/[0.05] px-3.5 py-2.5 text-[14px] leading-relaxed text-foreground shadow-[0_12px_30px_-20px_var(--signal)]">
        {message.spoken && (
          <span className="mb-1 flex items-center gap-1 font-mono text-[9px] uppercase tracking-[0.2em] text-foreground/45">
            <Mic className="h-3 w-3" /> Spoken
          </span>
        )}
        <p className="whitespace-pre-wrap break-words">{message.content}</p>
      </div>
    </motion.li>
  );
}

/** One answer, filed like a field note: the guide's mark, the text, then Listen and Copy. */
function Reply({
  message,
  state,
  speaker,
  onRetry,
}: {
  message: GuideMessage;
  state: AnswerState;
  speaker: Speaker;
  onRetry: () => void;
}) {
  const live = state !== "idle";
  const reading = speaker.speaking === message.id;
  return (
    <motion.li {...rise} className="flex gap-3">
      <span className="mt-0.5 grid h-8 w-8 shrink-0 place-items-center rounded-xl border border-white/10 bg-white/[0.04]">
        <AssistantGlyph state={live ? state : reading ? "speaking" : "idle"} className="h-6 w-6" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="mb-1.5 flex items-center gap-2 font-mono text-[9.5px] uppercase tracking-[0.22em] text-foreground/40">
          Verito Guide
          {reading && <Equaliser />}
        </p>
        {message.content ? (
          <div className={live ? "guide-streaming" : undefined}>
            <BriefMarkdown text={message.content} links />
          </div>
        ) : (
          live && <Examining />
        )}
        {message.error ? (
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-2xl border border-[color:var(--thread)]/30 bg-[color:var(--thread)]/10 px-3.5 py-2.5 text-[13px] text-foreground/80">
            <span className="min-w-0 flex-1">{message.error}</span>
            <button
              type="button"
              onClick={onRetry}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 px-3 py-1 text-[12px] text-foreground transition hover:bg-white/[0.06]"
            >
              <RotateCcw className="h-3 w-3" /> Retry
            </button>
          </div>
        ) : (
          !live &&
          message.content && (
            <div className="-ml-2 mt-2 flex items-center gap-0.5">
              {speaker.supported && (
                <Action
                  onClick={() =>
                    reading ? speaker.stop() : speaker.speak(message.id, message.content)
                  }
                  active={reading}
                >
                  {reading ? (
                    <Square className="h-3 w-3 fill-current" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5" />
                  )}
                  {reading ? "Stop" : "Listen"}
                </Action>
              )}
              <CopyAction text={message.content} />
            </div>
          )
        )}
      </div>
    </motion.li>
  );
}

/** While the first words are on their way: a scan over three lines of the coming answer. */
function Examining() {
  return (
    <div className="space-y-2 pt-0.5" role="status" aria-label="Preparing the answer">
      <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-[color:var(--uv)]/80">
        Examining the question…
      </p>
      {["94%", "78%", "56%"].map((width) => (
        <span key={width} className="guide-skeleton block h-2.5 rounded-full" style={{ width }} />
      ))}
    </div>
  );
}

function Equaliser() {
  return (
    <span className="guide-eq flex h-2.5 items-end gap-[2px]" aria-hidden>
      {[0, 1, 2].map((i) => (
        <span key={i} className="h-full w-[2px] rounded-full bg-[color:var(--signal-glow)]" />
      ))}
    </span>
  );
}

function Action({
  onClick,
  active = false,
  children,
}: {
  onClick: () => void;
  active?: boolean;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[11.5px] transition hover:bg-white/[0.06] ${
        active ? "text-[color:var(--signal-glow)]" : "text-foreground/45 hover:text-foreground/85"
      }`}
    >
      {children}
    </button>
  );
}

function CopyAction({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // clipboard blocked: nothing to do
    }
  };
  return (
    <Action onClick={copy} active={copied}>
      {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
      {copied ? "Copied" : "Copy"}
    </Action>
  );
}
