/**
 * Read-only report links: share the report with someone without an account. Each link
 * expires on its own (1–30 days) and can be revoked at any time; openings are logged in
 * the case activity.
 */

import { useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Copy, Link2, Loader2, Share2, Trash2 } from "lucide-react";
import { sharesApi } from "@/lib/api";
import type { ShareLink } from "@/lib/investigation";
import { messageOf, toast } from "@/lib/toast";

const DURATIONS = [
  { days: 1, label: "1 day" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
];

async function copy(token: string) {
  try {
    await navigator.clipboard.writeText(sharesApi.url(token));
    toast.success("Link copied — anyone with it can read the report until it expires.");
  } catch {
    toast.info(sharesApi.url(token));
  }
}

export function SharePanel({ investigationId }: { investigationId: string }) {
  const [open, setOpen] = useState(false);
  const [days, setDays] = useState(7);
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    sharesApi
      .list(investigationId)
      .then(setLinks)
      .catch(() => setLinks([]));
    const close = (e: MouseEvent) => !box.current?.contains(e.target as Node) && setOpen(false);
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open, investigationId]);

  const run = async (key: string, action: () => Promise<void>, failure: string) => {
    setBusy(key);
    try {
      await action();
    } catch (err) {
      toast.error(messageOf(err, failure));
    } finally {
      setBusy(null);
    }
  };

  const create = () =>
    run(
      "create",
      async () => {
        const link = await sharesApi.create(investigationId, days);
        setLinks((prev) => [link, ...(prev ?? [])]);
        await copy(link.token);
      },
      "The link could not be created.",
    );

  const revoke = (token: string) =>
    run(
      token,
      async () => {
        await sharesApi.revoke(investigationId, token);
        setLinks((prev) => (prev ?? []).filter((l) => l.token !== token));
        toast.info("Link revoked — it no longer opens the report.");
      },
      "The link could not be revoked.",
    );

  return (
    <div ref={box} className="relative">
      <button
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs font-medium transition hover:bg-white/10"
      >
        <Share2 className="h-3.5 w-3.5" /> Share
      </button>
      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            className="glass absolute right-0 z-30 mt-2 w-[min(340px,calc(100vw-2rem))] rounded-xl p-4 shadow-2xl"
          >
            <div className="text-sm font-semibold">Share a read-only link</div>
            <p className="mt-1 text-xs leading-relaxed text-foreground/55">
              For someone without an account. They see the report (without dismissed findings) and
              can download it — never your evidence files.
            </p>
            <div className="mt-3 flex items-center gap-2">
              <div
                className="flex rounded-lg border border-white/10 p-0.5 text-xs"
                role="radiogroup"
              >
                {DURATIONS.map((d) => (
                  <button
                    key={d.days}
                    role="radio"
                    aria-checked={days === d.days}
                    onClick={() => setDays(d.days)}
                    className={`rounded-md px-2.5 py-1 transition ${days === d.days ? "bg-white/10 text-foreground" : "text-foreground/55 hover:text-foreground"}`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
              <button
                onClick={create}
                disabled={busy !== null}
                className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[color:var(--signal)] px-3 py-1.5 text-xs font-semibold text-[color:var(--on-signal)] hover:bg-[color:var(--signal-glow)] disabled:opacity-50"
              >
                {busy === "create" ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Link2 className="h-3.5 w-3.5" />
                )}
                Create link
              </button>
            </div>

            <div className="mt-4 text-[10px] font-semibold tracking-widest text-foreground/45">
              ACTIVE LINKS
            </div>
            {links === null ? (
              <Loader2 className="mt-2 h-3.5 w-3.5 animate-spin text-foreground/45" />
            ) : links.length === 0 ? (
              <p className="mt-1 text-xs text-foreground/45">None.</p>
            ) : (
              <ul className="mt-1 divide-y divide-white/5">
                {links.map((link) => (
                  <li key={link.token} className="flex items-center gap-2 py-2 text-xs">
                    <div className="min-w-0 flex-1">
                      <div className="text-foreground/80">
                        Expires{" "}
                        {new Date(link.expires_at).toLocaleString([], {
                          day: "numeric",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </div>
                      <div className="text-[11px] text-foreground/40">
                        opened {link.views} time{link.views === 1 ? "" : "s"}
                      </div>
                    </div>
                    <button
                      onClick={() => void copy(link.token)}
                      className="grid h-7 w-7 place-items-center rounded-md text-foreground/55 hover:bg-white/5 hover:text-foreground"
                      aria-label="Copy link"
                      title="Copy link"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    <button
                      onClick={() => revoke(link.token)}
                      disabled={busy !== null}
                      className="grid h-7 w-7 place-items-center rounded-md text-foreground/45 hover:bg-white/5 hover:text-red-300 disabled:opacity-40"
                      aria-label="Revoke link"
                      title="Revoke link"
                    >
                      {busy === link.token ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Trash2 className="h-3.5 w-3.5" />
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
