/**
 * A report opened through a read-only link — no account needed. Shows the report as the
 * case owner curated it (dismissed findings removed) with PDF / Word / JSON download.
 * Evidence files are never reachable from here.
 */

import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Clock, Link2Off, Loader2 } from "lucide-react";
import { VeritoWordmark } from "@/components/VeritoWordmark";
import { ReportView } from "@/components/ReportView";
import { EvidenceViewerProvider } from "@/components/case/Evidence";
import { sharesApi, type SharedReport } from "@/lib/api";
import { messageOf, Toaster } from "@/lib/toast";

export const Route = createFileRoute("/shared/$token")({
  component: SharedReportPage,
  head: () => ({
    meta: [
      { title: "VERITO — Shared report" },
      { name: "robots", content: "noindex, nofollow" },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
});

function SharedReportPage() {
  const { token } = Route.useParams();
  const [shared, setShared] = useState<SharedReport | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    sharesApi
      .open(token)
      .then(setShared)
      .catch((err) => setError(messageOf(err, "This link could not be opened.")));
  }, [token]);

  const names = Object.fromEntries((shared?.report.evidence ?? []).map((e) => [e.id, e.name]));

  return (
    <div className="relative min-h-[100svh]">
      <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />
      <header className="relative flex flex-wrap items-center gap-3 border-b border-white/5 px-4 py-3 md:px-8">
        <Link to="/" aria-label="VERITO home">
          <VeritoWordmark size="sm" animate={false} />
        </Link>
        <span className="rounded-full border border-white/10 px-2.5 py-0.5 text-[10px] font-semibold tracking-widest text-foreground/55">
          READ-ONLY REPORT
        </span>
        {shared && (
          <span className="ml-auto inline-flex items-center gap-1.5 text-[11px] text-foreground/50">
            <Clock className="h-3.5 w-3.5" />
            {shared.shared_by ? `Shared by ${shared.shared_by} · ` : ""}link expires{" "}
            {new Date(shared.expires_at).toLocaleString([], {
              day: "numeric",
              month: "short",
              hour: "2-digit",
              minute: "2-digit",
            })}
          </span>
        )}
      </header>

      <main className="relative mx-auto max-w-5xl px-4 py-6 md:px-8">
        {error ? (
          <div className="glass mx-auto mt-16 max-w-md rounded-2xl p-8 text-center">
            <Link2Off className="mx-auto mb-3 h-6 w-6 text-[color:var(--paper)]" />
            <div className="text-base font-semibold">This link no longer works</div>
            <p className="mt-1 text-sm text-muted-foreground">
              {error} Ask the person who shared it for a new link.
            </p>
          </div>
        ) : !shared ? (
          <div className="mt-24 flex justify-center text-sm text-foreground/50">
            <span className="inline-flex items-center gap-2">
              <Loader2 className="h-4 w-4 animate-spin" /> Opening the report…
            </span>
          </div>
        ) : (
          <>
            <p className="mb-3 text-xs text-foreground/50">Case: {shared.case_title}</p>
            <EvidenceViewerProvider investigationId="" evidence={[]} extraNames={names} readOnly>
              <ReportView report={shared.report} investigationId="" shareToken={token} />
            </EvidenceViewerProvider>
          </>
        )}
      </main>
      <Toaster />
    </div>
  );
}
