import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useRef, useState } from "react";
import { Gauge, X } from "lucide-react";
import { CoachDismiss, CoachMark } from "./CoachMark";
import { useFirstTime } from "@/lib/first-time";
import { formatBytes } from "./case/OverviewTab";
import type { Allowance } from "@/lib/investigation";
import { refreshUsage, useUsage } from "@/lib/usage";

const compact = (n: number) =>
  new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(n);
const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** How full a meter is → its colour: plenty, getting low, used up. */
const tone = (fraction: number) =>
  fraction >= 1 ? "var(--thread-glow)" : fraction >= 0.67 ? "var(--brass)" : "var(--clear)";

/**
 * The account's usage and limits, opened from a labelled "Usage" button in the case header:
 * investigations and questions left today, AI tokens, storage, and how the limits work.
 */
export function UsageMenu() {
  const usage = useUsage();
  const [open, setOpen] = useState(false);
  const [tip, dismissTip] = useFirstTime("verito.usageHint");
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    dismissTip();
    void refreshUsage();
    const away = (e: PointerEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("pointerdown", away);
    window.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      window.removeEventListener("keydown", esc);
    };
  }, [open, dismissTip]);

  const runs = usage?.runs;
  const runsLeft = runs?.left ?? 0;
  const chip = !usage ? "…" : usage.unlimited || !runs?.limit ? "∞" : `${runsLeft}/${runs.limit}`;
  const chipTone =
    usage && !usage.unlimited && runs?.limit ? tone(1 - runsLeft / runs.limit) : "var(--clear)";

  return (
    <div ref={box} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={
          usage && !usage.unlimited && runs?.limit
            ? `Usage and limits: ${runsLeft} of ${runs.limit} investigations left today`
            : "Usage and limits"
        }
        title="Your usage and limits"
        className={`group flex h-9 items-center gap-2 rounded-full border pl-2.5 pr-2 text-xs font-medium transition ${
          open
            ? "border-[color:var(--signal)]/50 bg-[color:var(--signal)]/10 text-foreground"
            : "border-white/12 bg-white/[0.04] text-foreground/80 hover:border-white/25 hover:text-foreground"
        } ${tip ? "animate-pulse-node" : ""}`}
      >
        <Gauge className="h-4 w-4 text-[color:var(--signal)]" />
        <span className="hidden sm:inline">Usage</span>
        <span
          className="rounded-full bg-white/[0.07] px-1.5 py-0.5 font-mono text-[10.5px]"
          style={{ color: chipTone }}
        >
          {chip}
        </span>
      </button>

      <CoachMark
        show={tip && !open}
        side="top"
        className="right-3 top-[60px] w-[min(300px,calc(100vw-24px))] md:right-6"
        icon={
          <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-[color:var(--signal)]/15 text-[color:var(--signal)]">
            <Gauge className="h-5 w-5" />
          </span>
        }
        title="Your usage lives here"
        label="Where to see your usage"
        actions={
          <>
            <CoachDismiss onClick={dismissTip}>Got it</CoachDismiss>
            <button onClick={() => setOpen(true)} className="btn-primary !px-4 !py-2 !text-xs">
              Show me
            </button>
          </>
        }
      >
        See how many investigations and Ask Verito questions you have left today, your AI tokens and
        your storage.
      </CoachMark>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -6, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -6, scale: 0.98 }}
            transition={{ type: "spring", damping: 28, stiffness: 320 }}
            className="float-panel absolute right-0 top-full z-50 mt-2 w-[min(360px,calc(100vw-24px))] overflow-hidden rounded-2xl"
            role="dialog"
            aria-label="Usage and limits"
          >
            <div className="flex items-center justify-between border-b border-white/[0.07] px-4 py-3">
              <div>
                <div className="font-[family-name:var(--font-heading)] text-[15px] font-semibold tracking-tight">
                  Usage &amp; limits
                </div>
                <div className="text-[11.5px] text-foreground/45">
                  {usage?.unlimited
                    ? "Your account has no daily limits"
                    : "Your account · last 24 hours"}
                </div>
              </div>
              <button
                onClick={() => setOpen(false)}
                aria-label="Close"
                className="grid h-8 w-8 place-items-center rounded-full text-foreground/45 transition hover:bg-white/[0.06] hover:text-foreground"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            {!usage ? (
              <p className="px-4 py-6 text-center text-[13px] text-foreground/45">
                Loading your usage…
              </p>
            ) : (
              <div className="space-y-4 px-4 py-4">
                <AllowanceMeter
                  title="Investigations"
                  noun="investigation runs"
                  allowance={usage.runs}
                  unlimited={usage.unlimited}
                />
                <AllowanceMeter
                  title="Ask Verito questions"
                  noun="questions"
                  allowance={usage.questions}
                  unlimited={usage.unlimited}
                />
                {usage.tokens && (
                  <Meter
                    title="AI tokens"
                    value={`${compact(usage.tokens.used_today)} used`}
                    fraction={
                      usage.unlimited || !usage.runs.limit
                        ? null
                        : usage.tokens.used_today / (usage.runs.limit * usage.tokens.per_run)
                    }
                    note={
                      usage.unlimited || !usage.runs.limit
                        ? `Each investigation can use up to ${compact(usage.tokens.per_run)} tokens.`
                        : `Each investigation can use up to ${compact(usage.tokens.per_run)} tokens — up to ${compact(
                            runsLeft * usage.tokens.per_run,
                          )} more today with your ${runsLeft} run${runsLeft === 1 ? "" : "s"} left.`
                    }
                  />
                )}
                <Meter
                  title="Evidence storage"
                  value={`${formatBytes(usage.storage.used_bytes) === "—" ? "0 MB" : formatBytes(usage.storage.used_bytes)} of ${formatBytes(usage.storage.limit_bytes)}`}
                  fraction={usage.storage.used_bytes / usage.storage.limit_bytes}
                  note={`Up to ${formatBytes(usage.storage.case_limit_bytes)} per case and ${formatBytes(
                    usage.storage.file_limit_bytes,
                  )} per file. Deleting a case frees its space.`}
                />
              </div>
            )}

            <div className="border-t border-white/[0.07] bg-white/[0.02] px-4 py-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.22em] text-foreground/40">
                How limits work
              </div>
              <ul className="mt-2 space-y-1.5 text-[12px] leading-snug text-foreground/60">
                <li>
                  · Starting or re-running an investigation uses one run; resuming a stopped one is
                  free.
                </li>
                <li>· Each run or question comes back 24 hours after it was used.</li>
                <li>
                  · Creating cases is unlimited — only storage limits how much evidence you keep.
                </li>
              </ul>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function AllowanceMeter({
  title,
  noun,
  allowance,
  unlimited,
}: {
  title: string;
  noun: string;
  allowance: Allowance;
  unlimited: boolean;
}) {
  if (unlimited || !allowance.limit) {
    return (
      <Meter title={title} value="Unlimited" fraction={null} note={`No daily cap on ${noun}.`} />
    );
  }
  const left = allowance.left ?? 0;
  return (
    <Meter
      title={title}
      value={`${left} of ${allowance.limit} left`}
      fraction={allowance.used / allowance.limit}
      note={
        left > 0
          ? `${allowance.used} used in the last 24 hours.`
          : `All used — the next one frees up${allowance.resets_at ? ` at ${clock(allowance.resets_at)}` : " within 24 hours"}.`
      }
    />
  );
}

/** One line of the panel: a label, a value, an optional fill bar and a short explanation. */
function Meter({
  title,
  value,
  fraction,
  note,
}: {
  title: string;
  value: string;
  fraction: number | null;
  note: string;
}) {
  const filled = fraction === null ? null : Math.min(Math.max(fraction, 0), 1);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] font-medium text-foreground/85">{title}</span>
        <span className="font-mono text-[12px] text-foreground">{value}</span>
      </div>
      {filled !== null && (
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
          <div
            className="h-full rounded-full transition-[width] duration-500"
            style={{
              width: `${Math.max(filled * 100, filled > 0 ? 3 : 0)}%`,
              background: tone(filled),
            }}
          />
        </div>
      )}
      <p className="mt-1 text-[11.5px] leading-snug text-foreground/45">{note}</p>
    </div>
  );
}
