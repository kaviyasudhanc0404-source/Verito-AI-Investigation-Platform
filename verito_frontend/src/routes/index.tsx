import { createFileRoute, Link } from "@tanstack/react-router";
import { motion } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { useEffect } from "react";
import { CaseTape } from "@/components/CaseTape";
import { Features } from "@/components/Features";
import { Header } from "@/components/Header";
import { Hero } from "@/components/Hero";
import { HowItWorks } from "@/components/HowItWorks";
import { VeritoWordmark } from "@/components/VeritoWordmark";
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
        <CaseTape />
        <HowItWorks />
        <Features />
        <ClosingCase />
      </main>
      <Footer />
    </div>
  );
}

/** A manila case folder, waiting to be opened. */
function ClosingCase() {
  return (
    <section className="px-4 pb-28 pt-10 md:px-6">
      <motion.div
        initial={{ opacity: 0, y: 30 }}
        whileInView={{ opacity: 1, y: 0 }}
        viewport={{ once: true, margin: "-80px" }}
        transition={{ duration: 0.8, ease: [0.2, 0.7, 0.2, 1] }}
        className="relative mx-auto max-w-5xl"
      >
        {/* folder tab */}
        <div
          className="ml-8 inline-block rounded-t-2xl px-6 pb-2 pt-3 font-mono text-[10.5px] tracking-[0.24em] text-[oklch(0.3_0.04_70)]"
          style={{ background: "oklch(0.74 0.09 75)" }}
        >
          CASE FILE · NEW
        </div>
        <div
          className="relative overflow-hidden rounded-3xl rounded-tl-none px-6 py-14 text-center text-[oklch(0.22_0.03_60)] shadow-[0_40px_80px_-30px_black] md:px-16 md:py-20"
          style={{
            background:
              "var(--grain), radial-gradient(120% 120% at 50% 0%, oklch(0.8 0.09 80), oklch(0.68 0.09 72))",
            backgroundBlendMode: "soft-light, normal",
          }}
        >
          <span
            className="stamp absolute right-6 top-6 hidden text-sm text-[oklch(0.48_0.19_27)] md:inline-block"
            style={{ ["--rot" as string]: "8deg" }}
          >
            Open
          </span>
          <h2 className="headline text-[clamp(2.6rem,6vw,5rem)]">
            The truth is in the files.
            <br />
            <em>Start reading.</em>
          </h2>
          <p className="mx-auto mt-5 max-w-lg text-[15px] leading-relaxed opacity-75">
            Open a case, add the evidence and watch the agents connect it — in minutes, not weeks.
          </p>
          <Link
            to="/app"
            className="mt-9 inline-flex items-center gap-3 rounded-full bg-[oklch(0.17_0.014_258)] px-7 py-4 text-sm font-medium tracking-wide text-[color:var(--foreground)] shadow-xl transition hover:-translate-y-0.5"
          >
            Open a case <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </motion.div>
    </section>
  );
}

function Footer() {
  return (
    <footer className="border-t border-white/[0.06] px-4 py-10 md:px-6">
      <div className="mx-auto flex max-w-6xl flex-col gap-6 md:flex-row md:items-center md:justify-between">
        <div>
          <VeritoWordmark />
          <p className="mt-2 text-xs text-foreground/45">
            Connect clues. Reconstruct events. Reveal the truth.
          </p>
        </div>
        <nav className="flex flex-wrap gap-x-6 gap-y-2 text-sm text-foreground/55">
          <a href="#method" className="hover:text-foreground">
            Method
          </a>
          <a href="#capabilities" className="hover:text-foreground">
            Capabilities
          </a>
          <Link to="/auth" className="hover:text-foreground">
            Sign in
          </Link>
        </nav>
        <div className="font-mono text-[10.5px] tracking-[0.24em] text-foreground/35">
          © {new Date().getFullYear()} VERITO
        </div>
      </div>
    </footer>
  );
}
