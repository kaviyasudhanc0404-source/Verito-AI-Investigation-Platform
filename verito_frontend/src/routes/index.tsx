import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useEffect } from "react";
import { AgentFiles } from "@/components/AgentFiles";
import { Features } from "@/components/Features";
import { Header } from "@/components/Header";
import { Hero } from "@/components/Hero";
import { HowItWorks } from "@/components/HowItWorks";
import { HomeLogo } from "@/components/VeritoWordmark";
import { healthApi } from "@/lib/api";

export const Route = createFileRoute("/")({
  component: Landing,
});

function Landing() {
  // Wake the (scale-to-zero) API while the visitor reads the page, so the workspace opens fast.
  useEffect(() => {
    void healthApi.ping();
  }, []);
  return (
    <div className="relative min-h-screen overflow-x-clip">
      <Header />
      <main>
        <Hero />
        <AgentFiles />
        <HowItWorks />
        <Features />
        <ClosingCase />
      </main>
      <Footer />
    </div>
  );
}

/** The last call: a case file under a luminol scanner. */
function ClosingCase() {
  return (
    <section className="px-4 pb-28 pt-10 md:px-6">
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 0.8, ease: [0.2, 0.7, 0.2, 1] }}
        className="float-panel relative mx-auto max-w-5xl overflow-hidden rounded-[32px] px-6 py-16 text-center md:px-16 md:py-24"
      >
        {/* scanner beam */}
        <span
          className="animate-sweep pointer-events-none absolute inset-y-0 left-0 w-1/3"
          style={{
            background:
              "linear-gradient(90deg, transparent, color-mix(in oklch, var(--signal) 14%, transparent) 45%, oklch(0.88 0.09 205 / 0.3) 50%, color-mix(in oklch, var(--signal) 14%, transparent) 55%, transparent)",
          }}
          aria-hidden
        />
        <span
          className="pointer-events-none absolute -top-40 left-1/2 h-80 w-[70%] -translate-x-1/2 rounded-full blur-3xl"
          style={{ background: "oklch(0.5 0.12 35 / 0.22)" }}
          aria-hidden
        />
        <div className="relative">
          <div className="eyebrow">Case file · new</div>
          <h2 className="headline mt-5 text-[clamp(2.6rem,6vw,5rem)]">
            The truth is in the files.
            <br />
            <em className="signal-text">Start reading.</em>
          </h2>
          <p className="mx-auto mt-5 max-w-lg text-[15px] leading-relaxed text-foreground/60">
            Open a case, add the evidence and watch the agents connect it — in minutes, not weeks.
          </p>
          <Link to="/app" className="btn-primary group mt-9 !px-7 !py-4">
            Open a case
            <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
          </Link>
        </div>
      </motion.div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-white/[0.06] px-4 pb-20 pt-10 md:px-6 md:pb-10">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div>
          <HomeLogo />
          <p className="mt-3 text-xs text-foreground/45">
            Connect clues. Reconstruct events. Reveal the truth.
          </p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-foreground/55">
          <a href="#lineup" className="hover:text-foreground">
            Agents
          </a>
          <a href="#method" className="hover:text-foreground">
            Method
          </a>
          <a href="#capabilities" className="hover:text-foreground">
            Capabilities
          </a>
          <Link to="/auth" className="hover:text-foreground">
            Sign in
          </Link>
          <Link to="/privacy" className="hover:text-foreground">
            Privacy
          </Link>
        </nav>
        <div className="font-mono text-[10.5px] tracking-[0.24em] text-foreground/35">
          © {new Date().getFullYear()} VERITO
        </div>
      </div>
    </footer>
  );
}
