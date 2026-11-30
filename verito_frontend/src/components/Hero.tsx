import { Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { AGENTS } from "@/lib/investigation";
import { HeroBoard } from "./HeroBoard";

const FACTS = [
  { value: String(AGENTS.length), label: "specialised agents" },
  { value: "SHA-256", label: "chain of custody" },
  { value: "Cited", label: "every finding" },
];

const rise = (delay: number) => ({
  initial: { opacity: 0, y: 18 },
  animate: { opacity: 1, y: 0 },
  transition: { delay, duration: 0.8, ease: [0.2, 0.7, 0.2, 1] as const },
});

export function Hero() {
  return (
    <section className="relative overflow-hidden px-4 pb-20 pt-28 md:px-6 md:pt-36 lg:pb-28">
      <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />
      <div className="relative mx-auto grid max-w-6xl items-center gap-14 lg:grid-cols-[1.02fr_1fr] lg:gap-10">
        <div>
          <motion.div
            {...rise(0.05)}
            className="inline-flex items-center gap-2.5 rounded-full border border-white/10 bg-white/[0.03] py-1.5 pl-2 pr-4 font-mono text-[10.5px] tracking-[0.22em] text-foreground/65"
          >
            <span className="relative flex h-2 w-2">
              <span className="absolute inset-0 animate-ping rounded-full bg-[color:var(--thread-glow)] opacity-70" />
              <span className="relative h-2 w-2 rounded-full bg-[color:var(--thread-glow)]" />
            </span>
            CASE FILE Nº 0001<span className="hidden sm:inline">&nbsp;· AI INVESTIGATION DESK</span>
          </motion.div>

          <motion.h1
            {...rise(0.15)}
            className="headline mt-7 text-[clamp(3.4rem,9vw,7.2rem)] text-foreground"
          >
            Every clue,
            <br />
            <em className="signal-text pr-2">connected.</em>
          </motion.h1>

          <motion.p
            {...rise(0.3)}
            className="mt-7 max-w-[34rem] text-[15.5px] leading-relaxed text-foreground/65 md:text-[17px]"
          >
            Drop in the statements, ledgers, emails and recordings. {AGENTS.length} specialised AI
            agents read every file, rebuild the timeline, test each hypothesis — and hand you a
            report where every finding points back to its evidence.
          </motion.p>

          <motion.div {...rise(0.45)} className="mt-9 flex flex-wrap items-center gap-3">
            <Link to="/app" className="btn-primary group">
              Open a case
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
            </Link>
            <a href="#method" className="btn-ghost">
              See the method
            </a>
          </motion.div>

          <motion.dl
            {...rise(0.6)}
            className="mt-12 grid max-w-md grid-cols-3 divide-x divide-white/10 border-t border-white/10 pt-6"
          >
            {FACTS.map((f) => (
              <div key={f.label} className="px-4 first:pl-0">
                <dt className="sr-only">{f.label}</dt>
                <dd className="headline text-[28px] text-foreground md:text-[32px]">{f.value}</dd>
                <dd className="mt-1 text-[11.5px] leading-tight text-foreground/50">{f.label}</dd>
              </div>
            ))}
          </motion.dl>
        </div>

        <motion.div
          initial={{ opacity: 0, rotate: 1.5, y: 30 }}
          animate={{ opacity: 1, rotate: 0, y: 0 }}
          transition={{ delay: 0.2, duration: 1, ease: [0.2, 0.7, 0.2, 1] }}
        >
          <HeroBoard />
        </motion.div>
      </div>
    </section>
  );
}
