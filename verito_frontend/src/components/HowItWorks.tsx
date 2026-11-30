import { motion, useScroll, useSpring } from "framer-motion";
import { useRef } from "react";
import { AGENTS } from "@/lib/investigation";
import { trackSpotlight } from "@/lib/utils";
import { Glyph } from "./brand/Glyph";

const STEPS = [
  {
    title: "File the evidence",
    text: "Upload statements, spreadsheets, emails, photos and audio — or dictate the brief. Each file is fingerprinted with SHA-256 the moment it lands.",
    tag: "Chain of custody from the first byte",
  },
  {
    title: "Approve the plan",
    text: "The Case Planner turns your question into testable hypotheses. Edit them before the agents commit — or let the run continue on its own.",
    tag: "You stay in charge of the theory",
  },
  {
    title: "Watch the board fill",
    text: "Agents pin their work to a live case board: the timeline rebuilt, records cross-checked between sources, every finding re-validated and challenged.",
    tag: "Live, not a spinner",
  },
  {
    title: "Defend the report",
    text: "Each finding carries its excerpts, its confidence and the innocent explanation the Challenger tried. Ask follow-ups, or share a read-only link.",
    tag: "Findings that hold up",
  },
];

export function HowItWorks() {
  const ref = useRef<HTMLOListElement>(null);
  const { scrollYProgress } = useScroll({ target: ref, offset: ["start 75%", "end 55%"] });
  const fill = useSpring(scrollYProgress, { stiffness: 90, damping: 24 });

  return (
    <section id="method" className="relative scroll-mt-24 px-4 py-24 md:px-6 md:py-32">
      <div className="mx-auto grid max-w-6xl gap-14 lg:grid-cols-[0.9fr_1.1fr] lg:gap-20">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <div className="eyebrow">The method</div>
          <h2 className="headline mt-4 text-[clamp(2.6rem,5.5vw,4.4rem)]">
            From a pile of files to a <em className="signal-text">case you can defend.</em>
          </h2>
          <p className="mt-5 max-w-md text-[15px] leading-relaxed text-foreground/60">
            An orchestrator dispatches {AGENTS.length} agents, each with one job. You see every
            decision it makes — what runs, what is skipped, and why.
          </p>

          <ul className="mt-9 grid max-w-md grid-cols-5 gap-2" aria-label="The agents">
            {AGENTS.map((a, i) => (
              <motion.li
                key={a.id}
                initial={{ opacity: 0, y: 10 }}
                whileInView={{ opacity: 1, y: 0 }}
                viewport={{ once: true }}
                transition={{ delay: i * 0.05 }}
                title={`${a.name} — ${a.role}`}
                className="group flex flex-col items-center gap-1.5 rounded-xl border border-white/[0.06] bg-white/[0.02] px-1 py-3 transition hover:border-[color:var(--signal)]/40"
              >
                <Glyph
                  name={a.id}
                  className="h-6 w-6 text-foreground/70 transition group-hover:text-[color:var(--signal)]"
                />
                <span className="font-mono text-[8.5px] tracking-[0.14em] text-foreground/45 uppercase">
                  {a.short}
                </span>
              </motion.li>
            ))}
          </ul>
        </div>

        <ol ref={ref} className="relative space-y-6 pl-10 md:pl-14">
          {/* the thread: faint track + red fill that follows the scroll */}
          <span className="absolute bottom-6 left-[11px] top-6 w-px bg-white/10 md:left-[19px]" />
          <motion.span
            style={{ scaleY: fill }}
            className="absolute bottom-6 left-[11px] top-6 w-[2px] origin-top bg-[color:var(--thread-glow)] shadow-[0_0_12px_var(--thread)] md:left-[19px]"
          />
          {STEPS.map((s, i) => (
            <motion.li
              key={s.title}
              initial={{ opacity: 0, y: 30 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-80px" }}
              transition={{ duration: 0.7, ease: [0.2, 0.7, 0.2, 1] }}
              className="relative"
            >
              <span className="pin absolute -left-[35px] top-8 md:-left-[44px]" />
              <article
                onPointerMove={trackSpotlight}
                className="glass spotlight rounded-3xl p-6 md:p-8"
              >
                <div className="flex items-baseline gap-4">
                  <span className="headline text-5xl italic text-[color:var(--signal)] md:text-6xl">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <h3 className="text-xl font-medium tracking-tight md:text-2xl">{s.title}</h3>
                </div>
                <p className="mt-4 text-[15px] leading-relaxed text-foreground/60">{s.text}</p>
                <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-white/10 px-3 py-1 font-mono text-[10px] uppercase tracking-[0.2em] text-foreground/50">
                  <span className="h-1 w-1 rounded-full bg-[color:var(--thread-glow)]" />
                  {s.tag}
                </div>
              </article>
            </motion.li>
          ))}
        </ol>
      </div>
    </section>
  );
}
