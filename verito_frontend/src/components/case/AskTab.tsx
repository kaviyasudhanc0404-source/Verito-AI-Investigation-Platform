import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowRight, X } from "lucide-react";
import { CaseLoader } from "@/components/CaseLoader";
import { CoachDismiss, CoachMark } from "@/components/CoachMark";
import { useFirstTime } from "@/lib/first-time";
import { COMPACT, useMediaQuery } from "@/lib/media";
import { Composer } from "@/components/Composer";
import { VeritoMark } from "@/components/VeritoWordmark";
import { chatApi } from "@/lib/api";
import type { CaseRecord, ChatMessage } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { allowanceText, exhausted, refreshUsage, useUsage } from "@/lib/usage";
import { BriefMarkdown } from "./BriefMarkdown";
import { RefList } from "./Evidence";

const qNo = (n: number) => `Q.${String(n).padStart(2, "0")}`;

/**
 * Ask Verito — an interrogation log for the finished case. A file tab on the right
 * edge (or "/") slides out the dossier; every question is logged and every answer is
 * a structured brief that cites its exhibits.
 */
export function CaseAssistant({
  caseRec,
  onChat,
  startOpen = false,
}: {
  caseRec: CaseRecord;
  onChat: (update: (chat: ChatMessage[]) => ChatMessage[]) => void;
  startOpen?: boolean;
}) {
  const [open, setOpen] = useState(startOpen);
  const phone = useMediaQuery(COMPACT);
  const sheet = useMediaQuery("(max-width: 767px)");
  // Once per case, after the report is ready: point people to Ask Verito (many never notice the tab).
  const [hint, dismissHint] = useFirstTime(`verito.askHint.${caseRec.id}`, !startOpen);
  // However the assistant is opened (tab, "/", the report), the hint has done its job.
  useEffect(() => {
    if (open) dismissHint();
  }, [open, dismissHint]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, [contenteditable]");
      if (e.key === "/" && !typing && !open) {
        e.preventDefault();
        setOpen(true);
      }
      if (e.key === "Escape" && open) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  return (
    <>
      <AnimatePresence>
        {!open && (
          <motion.button
            key="tab"
            initial={{ x: 60 }}
            animate={{ x: 0 }}
            exit={{ x: 60 }}
            transition={{ type: "spring", stiffness: 300, damping: 30 }}
            onClick={() => setOpen(true)}
            className="float-panel group fixed bottom-[max(1rem,env(safe-area-inset-bottom))] right-4 z-40 flex h-12 items-center gap-2 rounded-full pl-1.5 pr-4 shadow-[0_14px_34px_-14px_var(--signal)] transition active:scale-95 lg:bottom-auto lg:right-0 lg:top-1/2 lg:h-auto lg:w-auto lg:-translate-y-1/2 lg:flex-col lg:gap-3 lg:rounded-l-2xl lg:rounded-r-none lg:border-r-0 lg:px-2.5 lg:py-4 lg:shadow-none lg:active:scale-100 lg:hover:pr-4"
            aria-label="Ask Verito about this case"
            title="Ask Verito (/)"
          >
            {hint && (
              <span
                className="animate-pulse-node pointer-events-none absolute inset-0 rounded-full lg:rounded-l-2xl lg:rounded-r-none"
                aria-hidden
              />
            )}
            <VeritoMark className="h-9 w-9 lg:h-8 lg:w-8" animate />
            <span className="text-[13px] font-semibold tracking-tight lg:hidden">Ask Verito</span>
            <span className="hidden rotate-180 font-mono text-[10.5px] uppercase tracking-[0.3em] text-foreground/75 [writing-mode:vertical-rl] lg:block">
              Ask Verito
            </span>
            <kbd className="hidden rounded border border-white/15 px-1.5 font-mono text-[10px] text-foreground/40 lg:block">
              /
            </kbd>
          </motion.button>
        )}
      </AnimatePresence>

      {/* first-time pointer to the assistant */}
      <CoachMark
        show={hint && !open}
        side={phone ? "bottom-end" : "right"}
        className={
          phone
            ? "bottom-[80px] right-4 w-[min(320px,calc(100vw-32px))]"
            : "right-[72px] top-1/2 w-[min(320px,calc(100vw-96px))] -translate-y-1/2"
        }
        icon={<VeritoMark className="h-9 w-9 shrink-0" />}
        title="Report ready — question it"
        label="Ask Verito about your report"
        actions={
          <>
            <CoachDismiss onClick={dismissHint} />
            <button
              onClick={() => setOpen(true)}
              className="btn-primary !gap-1.5 !px-4 !py-2 !text-xs"
            >
              Ask Verito <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </>
        }
      >
        Ask Verito anything about this case: who approved what, where the money went, what to check
        next. Every answer cites the evidence.
      </CoachMark>

      <AnimatePresence>
        {open && (
          <>
            <motion.div
              key="scrim"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setOpen(false)}
              className="fixed inset-0 z-40 bg-black/40 backdrop-blur-[2px] md:hidden"
            />
            <motion.aside
              key="drawer"
              initial={sheet ? { y: "105%" } : { x: "105%" }}
              animate={sheet ? { y: 0 } : { x: 0 }}
              exit={sheet ? { y: "105%" } : { x: "105%" }}
              transition={{ type: "spring", stiffness: 300, damping: 34 }}
              role="dialog"
              className="float-panel fixed inset-x-2 bottom-[max(0.5rem,env(safe-area-inset-bottom))] top-[max(0.5rem,env(safe-area-inset-top))] z-50 flex flex-col overflow-hidden rounded-[26px] md:inset-x-auto md:inset-y-2 md:right-2 md:w-[min(520px,calc(100vw-1rem))]"
              aria-label="Ask Verito"
            >
              <InterrogationLog caseRec={caseRec} onChat={onChat} onClose={() => setOpen(false)} />
            </motion.aside>
          </>
        )}
      </AnimatePresence>
    </>
  );
}

function InterrogationLog({
  caseRec,
  onChat,
  onClose,
}: {
  caseRec: CaseRecord;
  onChat: (update: (chat: ChatMessage[]) => ChatMessage[]) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const sheet = useMediaQuery("(max-width: 767px)"); // a shorter placeholder on phones
  const usage = useUsage();
  const questionsNote = allowanceText(usage?.questions, "questions");
  const noQuestions = exhausted(usage?.questions);
  const bottom = useRef<HTMLDivElement>(null);
  const asked = caseRec.chat.filter((m) => m.role === "user").length;
  const lastText = caseRec.chat[caseRec.chat.length - 1]?.text;

  const leads = useMemo(() => {
    const report = caseRec.report;
    if (!report) return [];
    const open = (report.hypotheses ?? [])
      .filter((h) => h.verdict === "inconclusive")
      .map((h) => `What evidence would settle this: ${h.statement}`);
    const high = report.findings
      .filter((f) => f.severity === "high")
      .slice(0, 1)
      .map((f) => `Explain ${f.id} in simple terms and what to check next.`);
    return [...high, ...report.open_questions, ...open].slice(0, 4);
  }, [caseRec.report]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [caseRec.chat.length, lastText]);

  const ask = async (text: string) => {
    if (!text.trim() || busy) return;
    const tempUser = `tmp_u_${Date.now()}`;
    const tempAnswer = `tmp_a_${Date.now()}`;
    setBusy(true);
    onChat((chat) => [
      ...chat,
      { id: tempUser, role: "user", text },
      { id: tempAnswer, role: "verito", text: "", streaming: true },
    ]);
    try {
      const saved = await chatApi.stream(caseRec.id, text, (piece) =>
        onChat((chat) =>
          chat.map((m) => (m.id === tempAnswer ? { ...m, text: m.text + piece } : m)),
        ),
      );
      onChat((chat) => [
        ...chat.filter((m) => m.id !== tempUser && m.id !== tempAnswer),
        ...saved.map((m) => ({ id: m.id, role: m.role, text: m.text, refs: m.refs })),
      ]);
    } catch (err) {
      onChat((chat) => chat.filter((m) => m.id !== tempUser && m.id !== tempAnswer));
      setDraft(text);
      toast.error(messageOf(err, "The question could not be answered."));
    } finally {
      setBusy(false);
      void refreshUsage();
    }
  };

  const clear = async () => {
    if (busy || !window.confirm("Delete this log permanently? The case and report stay.")) return;
    setBusy(true);
    try {
      await chatApi.clear(caseRec.id);
      onChat(() => []);
    } catch (err) {
      toast.error(messageOf(err, "The log could not be cleared."));
    } finally {
      setBusy(false);
    }
  };

  let n = 0;
  return (
    <>
      <header className="relative flex items-center gap-2.5 border-b border-white/[0.07] py-3 pl-4 pr-2.5 sm:gap-3 sm:px-5 sm:py-4">
        {/* phones: a grab handle, as on any bottom sheet */}
        <span
          className="absolute left-1/2 top-1.5 h-1 w-9 -translate-x-1/2 rounded-full bg-white/15 md:hidden"
          aria-hidden
        />
        <VeritoMark className="h-9 w-9 shrink-0 sm:h-10 sm:w-10" />
        <div className="min-w-0 flex-1">
          <div className="font-[family-name:var(--font-heading)] text-base font-semibold tracking-tight">
            Ask Verito
          </div>
          <div className="truncate font-mono text-[10px] uppercase tracking-[0.2em] text-foreground/40">
            <span className="max-sm:hidden">Interrogation log · </span>Case Nº{" "}
            {caseRec.id.replace("inv_", "").toUpperCase()}
          </div>
        </div>
        {caseRec.chat.length > 0 && (
          <button
            onClick={() => void clear()}
            disabled={busy}
            className="shrink-0 rounded-full px-3 py-2 text-xs text-foreground/45 hover:bg-white/5 hover:text-foreground disabled:opacity-40"
          >
            Clear<span className="max-sm:hidden"> log</span>
          </button>
        )}
        <button
          onClick={onClose}
          aria-label="Close (Esc)"
          title="Close (Esc)"
          className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-foreground/55 hover:bg-white/[0.06] hover:text-foreground"
        >
          <X className="h-[18px] w-[18px]" />
        </button>
      </header>
      <div className="flex items-center gap-2 border-b border-white/[0.07] bg-white/[0.02] px-4 py-2 text-[11.5px] text-foreground/55 sm:px-5">
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-[color:var(--uv)]" aria-hidden />
        <span className="min-w-0 truncate">
          Sealed to{" "}
          <span className="font-medium text-foreground/85">{caseRec.title || "this case"}</span> ·
          other cases are never read
        </span>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-4 sidebar-scrollbar sm:px-5 sm:py-5">
        {caseRec.chat.length === 0 ? (
          <div>
            <div className="eyebrow">Interrogation</div>
            <h3 className="headline mt-4 text-[clamp(1.75rem,8vw,2rem)]">
              Question the <em className="signal-text">case file.</em>
            </h3>
            <p className="mt-3 text-[13.5px] leading-relaxed text-foreground/55">
              Verito answers only from this case's own evidence and report, and cites the exhibit
              behind every claim. Each case is investigated separately: nothing from your other
              cases is read or mixed in.
            </p>
            {leads.length > 0 && (
              <div className="mt-7">
                <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-foreground/40">
                  Lines of inquiry
                </div>
                <ol className="mt-2 divide-y divide-white/[0.06] border-y border-white/[0.06]">
                  {leads.map((lead, i) => (
                    <li key={lead}>
                      <button
                        onClick={() => void ask(lead)}
                        disabled={busy || noQuestions}
                        className="group flex w-full items-start gap-3 py-3 text-left text-[13.5px] text-foreground/75 transition hover:text-foreground disabled:opacity-50"
                      >
                        <span className="mt-0.5 font-mono text-[11px] text-[color:var(--signal)]">
                          {String(i + 1).padStart(2, "0")}
                        </span>
                        <span className="flex-1">{lead}</span>
                        <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-foreground/25 transition group-hover:translate-x-0.5 group-hover:text-[color:var(--signal)]" />
                      </button>
                    </li>
                  ))}
                </ol>
              </div>
            )}
          </div>
        ) : (
          <ol className="space-y-7">
            {caseRec.chat.map((m) => (
              <Fragment key={m.id}>
                {m.role === "user" ? (
                  <li className="flex gap-3">
                    <span className="mt-1 shrink-0 font-mono text-[11px] text-[color:var(--signal)]">
                      {qNo(++n)}
                    </span>
                    <p className="font-[family-name:var(--font-heading)] text-[16px] font-medium leading-snug tracking-tight text-foreground">
                      {m.text}
                    </p>
                  </li>
                ) : (
                  <li className="border-l-2 border-[color:var(--signal)]/40 pl-3 sm:ml-1 sm:pl-4">
                    <div className="mb-2 flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.22em] text-foreground/40">
                      <VeritoMark className="h-4 w-4" />
                      Verito's brief
                      {m.streaming && m.text && <span className="caret normal-case" />}
                    </div>
                    {m.text ? (
                      <BriefMarkdown text={m.text} />
                    ) : (
                      <CaseLoader compact label="Searching the evidence" />
                    )}
                    {!m.streaming && m.refs && m.refs.length > 0 && (
                      <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/[0.06] pt-2.5 text-[11px] text-foreground/45">
                        <span className="font-mono uppercase tracking-[0.18em]">Exhibits</span>
                        <RefList refs={m.refs} withName />
                      </div>
                    )}
                  </li>
                )}
              </Fragment>
            ))}
          </ol>
        )}
        <div ref={bottom} />
      </div>

      <div className="border-t border-white/[0.07] p-3 sm:p-4">
        <div className="mb-2 font-mono text-[10px] uppercase tracking-[0.22em] text-foreground/35">
          {qNo(asked + 1)} · your question
        </div>
        <Composer
          onSubmit={(text) => void ask(text)}
          placeholder={sheet ? "Ask about this case…" : "Ask anything about this case…"}
          compact
          autoFocus
          allowFiles={false}
          sendLabel="Ask Verito"
          value={draft}
          onValueChange={setDraft}
          disabled={busy || noQuestions}
        />
        {questionsNote && (
          <p className="mt-1.5 text-center text-[11px] text-foreground/40">{questionsNote}</p>
        )}
      </div>
    </>
  );
}
