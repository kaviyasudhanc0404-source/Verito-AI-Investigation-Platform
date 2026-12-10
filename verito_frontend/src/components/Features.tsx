import { motion } from "framer-motion";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useMediaQuery } from "@/lib/media";
import { trackSpotlight } from "@/lib/utils";
import { Glyph, type GlyphName } from "./brand/Glyph";

function Cell({
  className = "",
  glyph,
  title,
  text,
  children,
  index,
}: {
  className?: string;
  glyph: GlyphName;
  title: string;
  text: string;
  children: ReactNode;
  index: number;
}) {
  return (
    <motion.article
      initial={{ opacity: 0, y: 24 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "0px 0px -60px 0px" }}
      transition={{ delay: (index % 3) * 0.08, duration: 0.6 }}
      onPointerMove={trackSpotlight}
      className={`glass spotlight flex flex-col overflow-hidden rounded-3xl p-6 ${className}`}
    >
      <div className="flex items-center gap-3">
        <span className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 bg-white/[0.03] text-[color:var(--signal)]">
          <Glyph name={glyph} className="h-[18px] w-[18px]" />
        </span>
        <h3 className="text-[17px] font-medium tracking-tight">{title}</h3>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-foreground/55">{text}</p>
      <div className="mt-6 flex flex-1 flex-col justify-end">{children}</div>
    </motion.article>
  );
}

const mono = "font-mono text-[10px] uppercase tracking-[0.2em]";

const AUTO_ADVANCE_MS = 4000; // time on each card
const RESUME_AFTER_MS = 8000; // quiet time after the visitor touches the rail

/**
 * A horizontal swipe rail (phones): which card is in view, a way to jump to one, and an
 * auto-advance that runs only while the rail is on screen, pauses when touched and is off
 * for visitors who prefer reduced motion.
 */
function useRail() {
  const ref = useRef<HTMLDivElement>(null);
  const indexRef = useRef(0);
  const pausedUntil = useRef(0);
  const [index, setIndex] = useState(0);
  const [count, setCount] = useState(0);
  const phone = useMediaQuery("(max-width: 767px)");

  const step = () => {
    const [a, b] = Array.from(ref.current?.children ?? []) as HTMLElement[];
    return a && b ? b.offsetLeft - a.offsetLeft : 1;
  };
  const go = useCallback((i: number) => {
    ref.current?.scrollTo({ left: i * step(), behavior: "smooth" });
  }, []);
  const pause = () => {
    pausedUntil.current = Date.now() + RESUME_AFTER_MS;
  };
  const select = (i: number) => {
    pause();
    go(i);
  };
  const onScroll = () => {
    const el = ref.current;
    if (!el) return;
    const atEnd = el.scrollLeft >= el.scrollWidth - el.clientWidth - 4;
    indexRef.current = atEnd ? count - 1 : Math.round(el.scrollLeft / step());
    setIndex(indexRef.current);
  };

  useEffect(() => setCount(ref.current?.children.length ?? 0), []);

  useEffect(() => {
    const el = ref.current;
    if (!el || !phone || count < 2 || matchMedia("(prefers-reduced-motion: reduce)").matches)
      return;
    let onScreen = false;
    const observer = new IntersectionObserver(([e]) => (onScreen = e.isIntersecting), {
      threshold: 0.6,
    });
    observer.observe(el);
    const timer = window.setInterval(() => {
      if (onScreen && !document.hidden && Date.now() >= pausedUntil.current) {
        go((indexRef.current + 1) % count);
      }
    }, AUTO_ADVANCE_MS);
    return () => {
      observer.disconnect();
      window.clearInterval(timer);
    };
  }, [phone, count, go]);

  return { ref, index, count, onScroll, onPointerDown: pause, select };
}

export function Features() {
  const rail = useRail();
  return (
    <section id="capabilities" className="scroll-mt-24 px-4 py-24 md:px-6 md:py-28">
      <div className="mx-auto max-w-6xl">
        <div className="max-w-2xl">
          <div className="eyebrow">Capabilities</div>
          <h2 className="headline mt-4 text-[clamp(2.6rem,5.5vw,4.4rem)]">
            Built for findings that <em className="signal-text">hold up.</em>
          </h2>
        </div>

        <div className="mt-12 grid grid-cols-1 gap-4 md:grid-cols-6">
          <Cell
            index={0}
            className="md:col-span-4 md:row-span-2"
            glyph="quote"
            title="Every finding cites its evidence"
            text="No finding reaches the report without the exact excerpts behind it. Click a reference and the source file opens — anything the validator cannot ground is withheld."
          >
            <div className="paper flex flex-1 flex-col rounded-xl p-5 md:p-6">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`${mono} opacity-60`}>Finding F-03</span>
                <span className="rounded-full border border-[oklch(0.5_0.2_27/0.5)] px-2 py-px font-mono text-[9.5px] tracking-[0.18em] text-[oklch(0.48_0.2_27)]">
                  HIGH
                </span>
              </div>
              <div className="mt-2 font-serif text-2xl leading-tight md:text-[28px]">
                Orders split to stay under the approval limit.
              </div>
              <div className="mt-4 rounded-lg border border-dashed border-black/15 px-3 py-2.5 text-[12.5px] leading-snug">
                <span className="font-mono text-[9.5px] tracking-[0.16em] opacity-55">
                  CHALLENGER TESTED ·{" "}
                </span>
                “Two genuine orders?” — refuted: one delivery note covers both POs.
              </div>
              <div className="mt-auto grid gap-3 pt-5 md:grid-cols-2">
                {[
                  { ref: "E-014 · row 212", text: "PO-4471 — $9,950 — approved by R. Hale" },
                  { ref: "E-014 · row 213", text: "PO-4472 — $9,900 — same vendor, same day" },
                ].map((x) => (
                  <blockquote
                    key={x.ref}
                    className="rounded-lg border-l-2 border-[oklch(0.55_0.2_27)] bg-black/[0.04] px-3 py-2.5"
                  >
                    <div className="font-mono text-[9.5px] tracking-[0.16em] text-[oklch(0.42_0.12_155)]">
                      {x.ref}
                    </div>
                    <p className="mt-1 text-[13px] leading-snug">{x.text}</p>
                  </blockquote>
                ))}
              </div>
            </div>
          </Cell>

          {/* mobile: the remaining capabilities swipe sideways; from md up they join the grid */}
          <div
            ref={rail.ref}
            onScroll={rail.onScroll}
            onPointerDown={rail.onPointerDown}
            aria-label="More capabilities"
            className="no-scrollbar relative -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1 md:contents max-md:[&>*]:w-[84%] max-md:[&>*]:shrink-0 max-md:[&>*]:snap-start"
          >
            <Cell
              index={1}
              className="md:col-span-2"
              glyph="challenger"
              title="A Challenger argues back"
              text="A dedicated agent writes the innocent explanation for every finding — and what would confirm or refute it."
            >
              <div className="space-y-2 text-[12.5px]">
                <div className="w-[85%] rounded-2xl rounded-bl-sm bg-[color:var(--thread)]/15 px-3 py-2 text-foreground/85">
                  Same vendor, same day, just under the limit.
                </div>
                <div className="ml-auto w-[85%] rounded-2xl rounded-br-sm bg-[color:var(--clear)]/12 px-3 py-2 text-foreground/85">
                  Or two genuine orders — check the delivery notes.
                </div>
              </div>
            </Cell>

            <Cell
              index={2}
              className="md:col-span-2"
              glyph="planner"
              title="Approve the plan first"
              text="Review, edit or add hypotheses before the agents commit to them."
            >
              <ul className="space-y-1.5">
                {[
                  "Goods paid but not delivered",
                  "Approvals were bypassed",
                  "Vendor linked to staff",
                ].map((h, i) => (
                  <li
                    key={h}
                    className="flex items-center gap-2.5 rounded-lg border border-white/[0.07] bg-white/[0.02] px-2.5 py-1.5 text-[12.5px] text-foreground/75"
                  >
                    <span className="font-mono text-[10px] text-[color:var(--signal)]">
                      H{i + 1}
                    </span>
                    {h}
                  </li>
                ))}
              </ul>
            </Cell>

            <Cell
              index={3}
              className="md:col-span-3"
              glyph="timeline"
              title="The timeline, rebuilt"
              text="Dates and times pulled from every source, ordered, and the gaps flagged."
            >
              <div className="relative h-16">
                <div className="absolute inset-x-0 top-8 h-px bg-white/15" />
                <div className="absolute left-[46%] top-5 h-6 w-[22%] rounded border border-dashed border-[color:var(--thread-glow)]/70 bg-[color:var(--thread)]/10" />
                {[6, 22, 38, 74, 90].map((x, i) => (
                  <span
                    key={x}
                    className="absolute top-[29px] h-2.5 w-2.5 -translate-x-1/2 rounded-full border border-[color:var(--signal)] bg-[color:var(--background)]"
                    style={{ left: `${x}%` }}
                  >
                    <span
                      className={`${mono} absolute left-1/2 top-4 -translate-x-1/2 whitespace-nowrap !tracking-[0.1em] text-foreground/40`}
                    >
                      {["20:31", "20:58", "21:06", "21:52", "22:03"][i]}
                    </span>
                  </span>
                ))}
                <span
                  className={`${mono} absolute left-[57%] top-0 -translate-x-1/2 text-[color:var(--thread-glow)]`}
                >
                  gap
                </span>
              </div>
            </Cell>

            <Cell
              index={4}
              className="md:col-span-3"
              glyph="chain"
              title="Chain of custody"
              text="Every file is hashed on upload, so you can prove the evidence the report rests on was never altered."
            >
              <div className="space-y-1.5 overflow-hidden rounded-xl border border-white/[0.07] bg-black/25 p-3 font-mono text-[10.5px] text-foreground/50">
                {[
                  ["E-001", "9f2c…a71e"],
                  ["E-002", "41b8…0dc3"],
                  ["E-003", "e07a…5b92"],
                ].map(([id, h]) => (
                  <div key={id} className="flex items-center justify-between gap-3">
                    <span className="text-[color:var(--signal)]">{id}</span>
                    <span className="truncate">sha256:{h}</span>
                    <span className="text-[color:var(--clear)]">intact</span>
                  </div>
                ))}
              </div>
            </Cell>

            <Cell
              index={5}
              className="md:col-span-2"
              glyph="dossier"
              title="Ask the case"
              text="Question the evidence in plain language — answers come back with their references."
            >
              <div className="rounded-xl border border-white/[0.07] bg-white/[0.02] p-3 text-[12.5px] leading-snug text-foreground/75">
                Who approved PO-4471?
                <div className="mt-2 text-foreground/55">
                  R. Hale, on 14 March{" "}
                  <span className="rounded bg-[color:var(--signal)]/15 px-1 font-mono text-[10px] text-[color:var(--signal)]">
                    E-014
                  </span>
                </div>
              </div>
            </Cell>

            <Cell
              index={6}
              className="md:col-span-2"
              glyph="chain"
              title="Share read-only"
              text="Send a link that expires on its own and can be revoked any time. No account needed to read it."
            >
              <div className="flex items-center gap-2 rounded-full border border-white/10 bg-black/25 py-1.5 pl-3 pr-1.5 font-mono text-[10.5px] text-foreground/55">
                <span className="min-w-0 flex-1 truncate">verito/shared/7f3k…</span>
                <span className="rounded-full bg-white/[0.06] px-2 py-1 text-foreground/70">
                  7 days
                </span>
              </div>
            </Cell>

            <Cell
              index={7}
              className="md:col-span-2"
              glyph="stamp"
              title="Re-runs show what changed"
              text="Add evidence and run again: new, resolved and changed findings are marked."
            >
              <div className="flex gap-2 font-mono text-[11px]">
                <span className="rounded-lg bg-[color:var(--thread)]/15 px-2.5 py-1.5 text-[color:var(--thread-glow)]">
                  +2 new
                </span>
                <span className="rounded-lg bg-[color:var(--clear)]/12 px-2.5 py-1.5 text-[color:var(--clear)]">
                  1 resolved
                </span>
                <span className="rounded-lg bg-white/[0.05] px-2.5 py-1.5 text-foreground/60">
                  1 changed
                </span>
              </div>
            </Cell>
          </div>

          <div className="flex items-center justify-between md:hidden">
            <div className="flex items-center">
              {Array.from({ length: rail.count }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => rail.select(i)}
                  aria-label={`Show capability ${i + 2}`}
                  aria-current={i === rail.index}
                  className="grid h-7 place-items-center px-1"
                >
                  <span
                    className={`block h-1.5 rounded-full transition-all duration-300 ${
                      i === rail.index ? "w-5 bg-[color:var(--signal)]" : "w-1.5 bg-white/20"
                    }`}
                  />
                </button>
              ))}
            </div>
            <span className={`${mono} text-foreground/40`}>
              {String(rail.index + 2).padStart(2, "0")} / {String(rail.count + 1).padStart(2, "0")}
              <span className="ml-2 text-foreground/30">swipe →</span>
            </span>
          </div>
        </div>
      </div>
    </section>
  );
}
