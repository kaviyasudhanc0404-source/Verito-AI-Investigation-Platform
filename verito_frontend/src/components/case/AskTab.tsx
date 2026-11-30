import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, Eraser, Loader2, MessageSquareText, Sparkles } from "lucide-react";
import { Composer } from "@/components/Composer";
import { chatApi } from "@/lib/api";
import type { CaseRecord, ChatMessage } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";
import { allowanceText, exhausted, refreshUsage, useUsage } from "@/lib/usage";
import { CitedText, RefList } from "./Evidence";

export function AskTab({
  caseRec,
  onChat,
}: {
  caseRec: CaseRecord;
  onChat: (update: (chat: ChatMessage[]) => ChatMessage[]) => void;
}) {
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const usage = useUsage();
  const questionsNote = allowanceText(usage?.questions, "questions");
  const noQuestions = exhausted(usage?.questions);
  const bottom = useRef<HTMLDivElement>(null);
  const ready = caseRec.status === "complete";

  const suggestions = useMemo(() => {
    const report = caseRec.report;
    if (!report) return [];
    const open = (report.hypotheses ?? [])
      .filter((h) => h.verdict === "inconclusive")
      .map((h) => `What evidence would settle this: ${h.statement}`);
    const high = report.findings
      .filter((f) => f.severity === "high")
      .slice(0, 1)
      .map((f) => `Explain ${f.id} in simple terms and what to check next.`);
    return [...high, ...report.open_questions, ...open].slice(0, 5);
  }, [caseRec.report]);

  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [caseRec.chat.length, caseRec.chat[caseRec.chat.length - 1]?.text]);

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
    if (busy || !window.confirm("Delete this conversation permanently? The case and report stay."))
      return;
    setBusy(true);
    try {
      await chatApi.clear(caseRec.id);
      onChat(() => []);
    } catch (err) {
      toast.error(messageOf(err, "The conversation could not be cleared."));
    } finally {
      setBusy(false);
    }
  };

  if (!ready) {
    return (
      <div className="glass rounded-2xl p-8 text-center">
        <MessageSquareText className="mx-auto mb-3 h-6 w-6 text-[color:var(--paper)]" />
        <div className="text-base font-semibold">Questions open once the report is ready</div>
        <p className="mt-1 text-sm text-muted-foreground">
          Verito answers only from this case's evidence, with a citation for every claim.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-4 pb-4">
      {caseRec.chat.length === 0 && (
        <div className="glass rounded-2xl p-5">
          <div className="flex items-center gap-2 text-sm font-semibold">
            <Bot className="h-4 w-4 text-[color:var(--signal-glow)]" /> Ask about this case
          </div>
          <p className="mt-1 text-sm text-foreground/65">
            Answers come only from the case evidence and cite the files they rely on. Click a
            citation to open it.
          </p>
        </div>
      )}

      {caseRec.chat.length > 0 && (
        <div className="flex justify-end">
          <button
            onClick={() => void clear()}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] text-foreground/45 transition hover:bg-white/5 hover:text-foreground/80 disabled:opacity-40"
          >
            <Eraser className="h-3 w-3" /> Clear conversation
          </button>
        </div>
      )}

      <div className="space-y-3">
        {caseRec.chat.map((m) => (
          <div key={m.id} className={m.role === "user" ? "flex justify-end" : "flex justify-start"}>
            <div
              className={
                m.role === "user"
                  ? "max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-br-sm bg-[color:var(--signal)] px-4 py-2.5 text-sm text-[color:var(--on-signal)]"
                  : "glass max-w-[92%] rounded-2xl rounded-bl-sm px-4 py-3 text-sm leading-relaxed text-foreground/90"
              }
            >
              {m.role === "verito" ? (
                m.text ? (
                  <Answer text={m.text} />
                ) : (
                  <span className="inline-flex items-center gap-2 text-foreground/50">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Searching the evidence…
                  </span>
                )
              ) : (
                m.text
              )}
              {m.role === "verito" && !m.streaming && m.refs && m.refs.length > 0 && (
                <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-white/5 pt-2 text-[11px] text-foreground/45">
                  Sources: <RefList refs={m.refs} withName />
                </div>
              )}
            </div>
          </div>
        ))}
        <div ref={bottom} />
      </div>

      {suggestions.length > 0 && caseRec.chat.length < 2 && (
        <div className="flex flex-wrap gap-2">
          {suggestions.map((s) => (
            <button
              key={s}
              onClick={() => void ask(s)}
              disabled={busy || noQuestions}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-left text-xs text-foreground/75 transition hover:border-[color:var(--signal)]/40 hover:bg-[color:var(--signal)]/10 hover:text-foreground disabled:opacity-50"
            >
              <Sparkles className="h-3 w-3 shrink-0 text-[color:var(--paper)]" />
              <span className="truncate">{s}</span>
            </button>
          ))}
        </div>
      )}

      <div className="sticky bottom-3 z-10">
        <Composer
          onSubmit={(text) => void ask(text)}
          placeholder="Ask a question about this case… (Enter to send)"
          compact
          allowFiles={false}
          submitLabel="ASK"
          value={draft}
          onValueChange={setDraft}
          disabled={busy || noQuestions}
        />
        {questionsNote && (
          <p className="mt-1.5 text-center text-[11px] text-foreground/45">{questionsNote}</p>
        )}
      </div>
    </div>
  );
}

/** An answer with its light formatting: paragraphs, "- " bullets, **bold** labels and citation chips. */
function Answer({ text }: { text: string }) {
  return (
    <div className="space-y-1.5">
      {text.split(/\n+/).map((line, i) => {
        const bullet = /^\s*[-•*]\s+/.test(line);
        const body = line.replace(/^\s*(?:[-•*]|#+)\s+/, "");
        return (
          <p
            key={i}
            className={
              bullet
                ? "relative pl-4 before:absolute before:left-1 before:text-foreground/40 before:content-['•']"
                : ""
            }
          >
            {body.split(/(\*\*[^*]+\*\*)/g).map((part, j) =>
              /^\*\*[^*]+\*\*$/.test(part) ? (
                <strong key={j} className="font-semibold text-foreground">
                  <CitedText text={part.slice(2, -2)} />
                </strong>
              ) : (
                <CitedText key={j} text={part} />
              ),
            )}
          </p>
        );
      })}
    </div>
  );
}
