import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion, useScroll } from "framer-motion";
import { useEffect, useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { AGENTS } from "@/lib/investigation";
import { VeritoMark } from "./VeritoWordmark";

const LINKS = [
  { href: "/#lineup", label: "Agents" },
  { href: "/#method", label: "Method" },
  { href: "/#capabilities", label: "Capabilities" },
];

const TICKER = [
  `${AGENTS.length} agents on standby`,
  "Every finding cited",
  "SHA-256 chain of custody",
];

const spring = { type: "spring", stiffness: 420, damping: 36 } as const;

/** Dynamic-island navigation: open at the top, a live capsule once you scroll. */
export function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [hover, setHover] = useState(false);
  const [menu, setMenu] = useState(false);
  const [tick, setTick] = useState(0);
  const { scrollYProgress } = useScroll();
  const open = !scrolled || hover;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 120);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    const id = window.setInterval(() => setTick((t) => (t + 1) % TICKER.length), 3200);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.clearInterval(id);
    };
  }, []);

  return (
    <header className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center px-3 md:top-5">
      <motion.nav
        layout
        transition={spring}
        onHoverStart={() => setHover(true)}
        onHoverEnd={() => setHover(false)}
        style={{ borderRadius: 999 }}
        className="float-panel pointer-events-auto relative flex items-center gap-1 overflow-hidden p-1.5"
        aria-label="Main"
      >
        <motion.div layout="position" transition={spring}>
          <Link to="/" aria-label="Verito home" className="flex items-center gap-2 pl-1.5 pr-2">
            <VeritoMark className="h-7 w-7" animate />
            <span className="font-[family-name:var(--font-heading)] text-[13px] font-semibold tracking-[0.3em]">
              VERITO
            </span>
          </Link>
        </motion.div>

        <AnimatePresence mode="popLayout" initial={false}>
          {open ? (
            <motion.div
              key="links"
              layout="position"
              initial={{ opacity: 0, filter: "blur(6px)" }}
              animate={{ opacity: 1, filter: "blur(0px)" }}
              exit={{ opacity: 0, filter: "blur(6px)" }}
              transition={{ duration: 0.25 }}
              className="hidden items-center md:flex"
            >
              <span className="mx-1 h-5 w-px bg-white/10" />
              {LINKS.map((l) => (
                <a
                  key={l.href}
                  href={l.href}
                  className="rounded-full px-3.5 py-2 text-[13px] text-foreground/65 transition hover:bg-white/[0.06] hover:text-foreground"
                >
                  {l.label}
                </a>
              ))}
              <Link
                to="/auth"
                className="rounded-full px-3.5 py-2 text-[13px] text-foreground/65 transition hover:bg-white/[0.06] hover:text-foreground"
              >
                Sign in
              </Link>
            </motion.div>
          ) : (
            <motion.div
              key="ticker"
              layout="position"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              className="hidden w-48 items-center gap-2 overflow-hidden px-2 md:flex"
              aria-live="off"
            >
              <span className="relative flex h-1.5 w-1.5 shrink-0">
                <span className="absolute inset-0 animate-ping rounded-full bg-[color:var(--signal)]" />
                <span className="relative h-1.5 w-1.5 rounded-full bg-[color:var(--signal)]" />
              </span>
              <AnimatePresence mode="wait">
                <motion.span
                  key={tick}
                  initial={{ y: 10, opacity: 0 }}
                  animate={{ y: 0, opacity: 1 }}
                  exit={{ y: -10, opacity: 0 }}
                  className="truncate font-mono text-[11px] text-foreground/60"
                >
                  {TICKER[tick]}
                </motion.span>
              </AnimatePresence>
            </motion.div>
          )}
        </AnimatePresence>

        <motion.div layout="position" transition={spring} className="flex items-center gap-1">
          <Link to="/app" className="btn-primary !gap-1.5 !px-4 !py-2 !text-[12.5px]">
            Open a case <ArrowUpRight className="h-3.5 w-3.5" />
          </Link>
          <button
            type="button"
            aria-label={menu ? "Close menu" : "Open menu"}
            aria-expanded={menu}
            onClick={() => setMenu((v) => !v)}
            className="grid h-9 w-9 place-items-center rounded-full hover:bg-white/[0.06] md:hidden"
          >
            <span className="relative block h-2.5 w-4">
              <span
                className={`absolute left-0 h-px w-4 bg-foreground transition-all ${menu ? "top-1 rotate-45" : "top-0"}`}
              />
              <span
                className={`absolute left-0 h-px w-4 bg-foreground transition-all ${menu ? "top-1 -rotate-45" : "top-2.5"}`}
              />
            </span>
          </button>
        </motion.div>

        {/* reading progress */}
        <motion.span
          style={{ scaleX: scrollYProgress }}
          className="absolute inset-x-6 bottom-0 h-px origin-left bg-gradient-to-r from-[color:var(--signal)] to-[color:var(--brass)]"
        />
      </motion.nav>

      <AnimatePresence>
        {menu && (
          <motion.div
            initial={{ opacity: 0, y: -10, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -10, scale: 0.96 }}
            transition={spring}
            className="float-panel pointer-events-auto mt-2 w-full max-w-sm origin-top rounded-3xl p-2 md:hidden"
          >
            {[...LINKS, { href: "/auth", label: "Sign in" }].map((l) => (
              <a
                key={l.href}
                href={l.href}
                onClick={() => setMenu(false)}
                className="flex items-center justify-between rounded-2xl px-4 py-3.5 text-[15px] text-foreground/85 hover:bg-white/5"
              >
                {l.label}
                <ArrowUpRight className="h-4 w-4 text-foreground/35" />
              </a>
            ))}
          </motion.div>
        )}
      </AnimatePresence>
    </header>
  );
}
