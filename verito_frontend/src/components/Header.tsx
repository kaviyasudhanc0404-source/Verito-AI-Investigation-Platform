import { Link } from "@tanstack/react-router";
import { AnimatePresence, motion, useScroll } from "framer-motion";
import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { ArrowUpRight, FolderOpen, LayoutGrid, Users, Workflow } from "lucide-react";
import { AGENTS } from "@/lib/investigation";
import { VeritoMark } from "./VeritoWordmark";
import { AssistantHost, AssistantLauncher } from "./assistant/Assistant";
import { AssistantGlyph } from "./assistant/AssistantGlyph";
import { preloadPanel, useAssistant, type Assistant } from "./assistant/useAssistant";

type Icon = ComponentType<{ className?: string }>;

const SECTIONS: { id: string; label: string; short: string; icon: Icon }[] = [
  { id: "lineup", label: "Agents", short: "Agents", icon: Users },
  { id: "method", label: "Method", short: "Method", icon: Workflow },
  { id: "capabilities", label: "Capabilities", short: "Features", icon: LayoutGrid },
];
const SECTION_IDS = SECTIONS.map((s) => s.id);

const TICKER = [
  `${AGENTS.length} agents on standby`,
  "Every finding cited",
  "SHA-256 chain of custody",
];

const spring = { type: "spring", stiffness: 420, damping: 36 } as const;

/**
 * Dynamic-island navigation. Desktop: open at the top, a live capsule once you scroll.
 * Mobile: the capsule always shows the live ticker, and navigation lives in a bottom dock.
 * The Verito Guide (home-page assistant) opens from beside the capsule, or from the dock on phones.
 */
export function Header() {
  const [scrolled, setScrolled] = useState(false);
  const [hover, setHover] = useState(false);
  const { scrollYProgress } = useScroll();
  const assistant = useAssistant();
  const open = !scrolled || hover;

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 120);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <>
      <header className="pointer-events-none fixed inset-x-0 top-3 z-50 flex flex-col items-center px-3 md:top-5">
        {/* hovering the launcher keeps the capsule open, so it never slides away from the cursor */}
        <motion.div
          onHoverStart={() => setHover(true)}
          onHoverEnd={() => setHover(false)}
          className="pointer-events-auto flex items-center gap-3"
        >
          {/* desktop: balances the launcher, so the capsule stays centred */}
          <span className="hidden w-[52px] md:block" />
          <motion.nav
            layout
            transition={spring}
            style={{ borderRadius: 999 }}
            className="float-panel relative flex items-center gap-1 overflow-hidden p-1.5"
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

            {/* mobile: the ticker is the capsule's live status */}
            <span className="h-5 w-px bg-white/10 md:hidden" />
            <Ticker className="flex w-[10.5rem] md:hidden" />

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
                  {SECTIONS.map((s) => (
                    <a
                      key={s.id}
                      href={`/#${s.id}`}
                      className="rounded-full px-3.5 py-2 text-[13px] text-foreground/65 transition hover:bg-white/[0.06] hover:text-foreground"
                    >
                      {s.label}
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
                  className="hidden md:block"
                >
                  <Ticker className="flex w-48" />
                </motion.div>
              )}
            </AnimatePresence>

            <motion.div layout="position" transition={spring} className="hidden md:block">
              <Link to="/app" className="btn-primary !gap-1.5 !px-4 !py-2 !text-[12.5px]">
                Open a case <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </motion.div>

            {/* reading progress */}
            <motion.span
              style={{ scaleX: scrollYProgress }}
              className="absolute inset-x-6 bottom-0 h-px origin-left bg-gradient-to-r from-[color:var(--signal)] to-[color:var(--brass)]"
            />
          </motion.nav>

          <motion.div layout="position" transition={spring} className="hidden md:block">
            <AssistantLauncher assistant={assistant} />
          </motion.div>
        </motion.div>
      </header>
      <Dock assistant={assistant} />
      <AssistantHost assistant={assistant} />
    </>
  );
}

/** A pulsing dot and one rotating line of status. */
function Ticker({ className }: { className: string }) {
  const [tick, setTick] = useState(0);
  useEffect(() => {
    const id = window.setInterval(() => setTick((t) => (t + 1) % TICKER.length), 3200);
    return () => window.clearInterval(id);
  }, []);
  return (
    <div className={`items-center gap-2 overflow-hidden px-2 ${className}`} aria-live="off">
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
    </div>
  );
}

/**
 * Which page section fills the middle of the screen (null in the hero and the closing call).
 * Sections are looked up on every check, so a section that re-renders is never lost track of.
 */
function useActiveSection() {
  const [active, setActive] = useState<string | null>(null);
  useEffect(() => {
    let frame = 0;
    const update = () => {
      frame = 0;
      const vh = window.innerHeight;
      const current = [...SECTION_IDS].reverse().find((id) => {
        const r = document.getElementById(id)?.getBoundingClientRect();
        return r !== undefined && r.top <= vh * 0.55 && r.bottom >= vh * 0.3;
      });
      setActive(current ?? null);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    return () => {
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      cancelAnimationFrame(frame);
    };
  }, []);
  return active;
}

const TAB =
  "flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-0.5 transition active:scale-95";

/** A dock tab's icon and label; the selected tab's icon sits in a glowing circle that slides between tabs. */
function TabFace({ on, label, children }: { on: boolean; label: string; children: ReactNode }) {
  return (
    <>
      <span className="relative grid h-8 w-8 place-items-center">
        {on && (
          <motion.span
            layoutId="dock-active"
            transition={spring}
            className="absolute inset-0 rounded-full bg-[color:var(--signal)]/15 shadow-[inset_0_1px_0_oklch(1_0_0/0.18),0_0_16px_-4px_var(--signal)] ring-1 ring-[color:var(--signal)]/50"
          />
        )}
        {children}
      </span>
      <span
        className={`relative text-[10px] font-medium leading-none tracking-[0.03em] transition-colors max-[359px]:text-[9.5px] max-[359px]:tracking-normal duration-300 ${
          on ? "text-foreground" : "text-foreground/65"
        }`}
      >
        {label}
      </span>
    </>
  );
}

/**
 * Mobile navigation in thumb reach: one glass dock with the sections (the one being read lit
 * up), the guide and the main action.
 */
function Dock({ assistant }: { assistant: Assistant }) {
  const section = useActiveSection();
  const { open, setOpen, glyph } = assistant;
  const active = open ? "guide" : section;
  return (
    <motion.nav
      initial={{ y: 96, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      transition={{ ...spring, delay: 0.5 }}
      aria-label="Sections"
      className="glass-dock fixed inset-x-3 bottom-[calc(env(safe-area-inset-bottom)+0.625rem)] z-50 mx-auto flex h-[clamp(3.375rem,15vw,3.75rem)] max-w-md items-center rounded-full p-1 md:hidden"
    >
      {/* red thread along the top edge */}
      <span className="pointer-events-none absolute inset-x-10 -top-px h-px bg-gradient-to-r from-transparent via-[color:var(--signal)]/80 to-transparent" />

      {SECTIONS.map(({ id, short, icon: Icon }) => {
        const on = active === id;
        return (
          <a
            key={id}
            href={`#${id}`}
            onClick={() => setOpen(false)}
            aria-current={on ? "location" : undefined}
            className={TAB}
          >
            <TabFace on={on} label={short}>
              <Icon
                className={`relative h-[17px] w-[17px] transition-colors duration-300 ${
                  on ? "text-[color:var(--signal)]" : "text-foreground/70"
                }`}
              />
            </TabFace>
          </a>
        );
      })}

      <button
        type="button"
        onClick={() => setOpen(!open)}
        onPointerDown={preloadPanel}
        aria-expanded={open}
        aria-label={open ? "Close Verito Guide" : "Ask Verito Guide"}
        className={TAB}
      >
        <TabFace on={open} label="Ask">
          <AssistantGlyph state={glyph} className="relative h-[22px] w-[22px]" />
        </TabFace>
      </button>

      <span className="mx-1.5 h-8 w-px shrink-0 bg-gradient-to-b from-transparent via-white/15 to-transparent" />

      <Link
        to="/app"
        aria-label="Open a case"
        className="btn-primary h-full shrink-0 !gap-1.5 !px-3.5 !text-[12.5px]"
      >
        <FolderOpen className="h-4 w-4" />
        <span>
          Open<span className="max-[389px]:hidden"> case</span>
        </span>
      </Link>
    </motion.nav>
  );
}
