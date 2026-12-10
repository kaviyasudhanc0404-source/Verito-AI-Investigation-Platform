import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { AGENT_FLOW, AGENTS, type AgentId } from "@/lib/investigation";
import { Glyph } from "./brand/Glyph";

const no = (i: number) => String(i + 1).padStart(2, "0");
const toneVar = (tone: string) => ({ ["--tone" as string]: tone }) as CSSProperties;
const names = (ids: AgentId[]) =>
  ids.map((id) => AGENTS.find((a) => a.id === id)?.name).join(" & ");

/**
 * The agents as a personnel drawer: ten colour-coded folders; the one pulled out is
 * opened beside the drawer as a typed personnel file.
 */
export function AgentFiles() {
  const [picked, setPicked] = useState(0);
  const [touched, setTouched] = useState(false);
  const drawer = useRef<HTMLOListElement>(null);

  // The drawer pages through itself until the visitor takes over.
  useEffect(() => {
    if (touched || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const id = window.setInterval(() => setPicked((p) => (p + 1) % AGENTS.length), 4200);
    return () => window.clearInterval(id);
  }, [touched]);

  // On phones the drawer is a sideways strip: keep the pulled folder in view (sideways only).
  useEffect(() => {
    const strip = drawer.current;
    const item = strip?.children[picked] as HTMLElement | undefined;
    if (strip && item && strip.scrollWidth > strip.clientWidth)
      strip.scrollTo({ left: item.offsetLeft - 16, behavior: "smooth" });
  }, [picked]);

  const pick = (i: number) => {
    setTouched(true);
    setPicked(i);
  };
  const agent = AGENTS[picked];
  const fields: [string, string][] = [
    ["Assignment", `${agent.role}.`],
    ["Leaves on file", agent.produces],
    [
      "Receives from",
      names(AGENT_FLOW.filter(([, b]) => b === agent.id).map(([a]) => a)) || "Your evidence",
    ],
    [
      "Hands off to",
      names(AGENT_FLOW.filter(([a]) => a === agent.id).map(([, b]) => b)) || "You — the report",
    ],
  ];

  return (
    <section id="lineup" className="scroll-mt-28 px-4 py-24 md:px-6 md:py-32">
      <div className="mx-auto max-w-6xl">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div className="max-w-2xl">
            <div className="eyebrow">Exhibit A · Personnel</div>
            <h2 className="headline mt-5 text-[clamp(2.5rem,5.4vw,4.4rem)]">
              The task <em className="signal-text">force.</em>
            </h2>
          </div>
          <p className="max-w-sm text-[15px] leading-relaxed text-foreground/55">
            {AGENTS.length} specialist agents work every case, each with one job and its own
            colour-coded file. Pull a folder to read it.
          </p>
        </div>

        <div className="mt-12 grid items-start gap-8 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)] lg:gap-12">
          {/* the drawer */}
          <div className="min-w-0">
            <ol
              ref={drawer}
              className="no-scrollbar relative -mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-2 pt-4 lg:mx-0 lg:block lg:overflow-visible lg:px-0"
              aria-label="Agent files"
            >
              {AGENTS.map((a, i) => {
                const on = i === picked;
                return (
                  <li
                    key={a.id}
                    style={{ ...toneVar(a.tone), zIndex: i + 1 }}
                    className="relative shrink-0 snap-start lg:mt-3 lg:first:mt-0"
                  >
                    <button
                      onMouseEnter={() => pick(i)}
                      onFocus={() => pick(i)}
                      onClick={() => pick(i)}
                      aria-pressed={on}
                      className={`group relative block w-[176px] text-left transition-transform duration-500 ease-out lg:w-full ${
                        on ? "lg:translate-x-6" : "lg:hover:translate-x-2"
                      }`}
                    >
                      {/* index tab */}
                      <span
                        className="absolute -top-3 h-[14px] rounded-t-[5px] bg-[color:var(--tone)] px-2 font-mono text-[9px] font-bold leading-[14px] text-[color:var(--paper-ink)]"
                        style={{ left: `${6 + (i % 5) * 16}%` }}
                      >
                        Nº {no(i)}
                      </span>
                      {/* folder edge */}
                      <span
                        className={`relative flex h-14 items-center gap-3 rounded-[6px] border-t-2 border-[color:var(--tone)] px-3.5 shadow-[0_-10px_18px_-12px_oklch(0_0_0/0.9)] transition-colors duration-300 ${
                          on
                            ? "paper"
                            : "bg-[oklch(0.25_0.014_65)] text-foreground/70 group-hover:bg-[oklch(0.28_0.016_65)]"
                        }`}
                      >
                        <Glyph
                          name={a.id}
                          className={`h-5 w-5 shrink-0 ${on ? "" : "text-[color:var(--tone)]"}`}
                        />
                        <span className="min-w-0">
                          <span className="block truncate font-[family-name:var(--font-heading)] text-[14px] font-semibold leading-tight">
                            {a.name}
                          </span>
                          <span className="block truncate font-mono text-[9.5px] uppercase tracking-[0.18em] opacity-60">
                            {a.short}
                          </span>
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ol>
            {/* drawer front */}
            <div className="relative z-20 mt-1 hidden items-center justify-between rounded-b-2xl rounded-t-md border border-white/[0.08] bg-[linear-gradient(180deg,oklch(0.27_0.01_var(--hue)),oklch(0.19_0.008_var(--hue)))] px-5 py-4 shadow-[0_24px_40px_-24px_oklch(0_0_0/0.9)] lg:flex">
              <span className="rounded-[3px] bg-[oklch(0.92_0.03_85)] px-3 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.24em] text-[color:var(--paper-ink)] shadow-[inset_0_0_0_2px_oklch(0.7_0.02_70)]">
                Task force · 01–{no(AGENTS.length - 1)}
              </span>
              <span
                className="h-2.5 w-24 rounded-full bg-gradient-to-b from-white/45 to-white/10 shadow-[0_2px_4px_oklch(0_0_0/0.6)]"
                aria-hidden
              />
              <span className="font-mono text-[10px] uppercase tracking-[0.22em] text-foreground/35">
                Drawer 02
              </span>
            </div>
          </div>

          {/* the open file */}
          <AnimatePresence mode="wait">
            <motion.article
              key={agent.id}
              style={toneVar(agent.tone)}
              initial={{ opacity: 0, x: -36, rotate: -3 }}
              animate={{ opacity: 1, x: 0, rotate: -0.6 }}
              exit={{ opacity: 0, x: 28, rotate: 1.5 }}
              transition={{ type: "spring", stiffness: 230, damping: 24 }}
              className="paper relative overflow-hidden rounded-[4px] p-6 pt-9 md:p-9 md:pt-11"
              aria-live="polite"
            >
              <span className="absolute inset-x-0 top-0 h-2 bg-[color:var(--tone)]" aria-hidden />
              <span
                className="stamp absolute right-6 top-8 hidden text-[12px] text-[color:var(--thread)] sm:inline-block"
                style={{ ["--rot" as string]: "8deg" }}
              >
                On duty
              </span>

              <div className="flex items-start gap-5">
                {/* clipped ID photo */}
                <div className="relative shrink-0">
                  <PaperClip />
                  <div
                    className="relative grid h-28 w-24 place-items-center overflow-hidden rounded-[2px] bg-[oklch(0.22_0.008_var(--hue))] shadow-[0_8px_16px_-8px_oklch(0_0_0/0.7)]"
                    style={{
                      backgroundImage:
                        "repeating-linear-gradient(180deg, transparent 0 13px, oklch(1 0 0 / 0.08) 13px 14px)",
                    }}
                  >
                    <Glyph name={agent.id} className="h-12 w-12 text-[color:var(--tone)]" />
                    <span className="absolute inset-x-0 bottom-0 bg-black/55 py-0.5 text-center font-mono text-[9px] tracking-[0.2em] text-white/80">
                      Nº {no(picked)}
                    </span>
                  </div>
                </div>
                <div className="min-w-0 pt-1 sm:pr-24">
                  <div className="font-mono text-[10px] uppercase tracking-[0.26em] opacity-55">
                    Personnel file
                  </div>
                  <h3 className="headline mt-2 text-[clamp(1.6rem,3vw,2.3rem)]">{agent.name}</h3>
                </div>
              </div>

              <dl className="mt-7 grid grid-cols-1 gap-x-5 font-mono text-[12.5px] leading-snug sm:grid-cols-[128px_1fr]">
                {fields.map(([label, value]) => (
                  <div key={label} className="contents">
                    <dt className="pt-3 text-[10px] uppercase tracking-[0.2em] opacity-50 sm:pb-2.5">
                      {label}
                    </dt>
                    <dd className="border-b border-dashed border-[color:var(--paper-ink)]/25 pb-2.5 pt-1 sm:pt-3">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>

              {/* place in the relay */}
              <div className="mt-8 flex gap-1.5" aria-hidden>
                {AGENTS.map((a, i) => (
                  <span
                    key={a.id}
                    className="h-1.5 flex-1 rounded-full transition-opacity"
                    style={{ background: a.tone, opacity: i === picked ? 1 : 0.3 }}
                  />
                ))}
              </div>
              <div className="mt-2 flex justify-between font-mono text-[10px] uppercase tracking-[0.2em] opacity-50">
                <span>
                  File {no(picked)} of {AGENTS.length}
                </span>
                <span>Verito task force</span>
              </div>
            </motion.article>
          </AnimatePresence>
        </div>
      </div>
    </section>
  );
}

function PaperClip() {
  return (
    <svg
      viewBox="0 0 16 42"
      className="absolute -top-5 left-3 z-10 h-10 w-4"
      fill="none"
      stroke="oklch(0.78 0.01 250)"
      strokeWidth="1.7"
      strokeLinecap="round"
      aria-hidden
    >
      <path d="M5 30V8a3.5 3.5 0 0 1 7 0v24a5 5 0 0 1-10 0V12" />
    </svg>
  );
}
