/**
 * Lightweight SVG visuals for the report — no chart library (keeps the bundle small).
 *   CaseMap        people ↔ the evidence that mentions them, plus file-to-file links
 *   ActivityStrip  events per month across the case period, key-event months highlighted
 */

import { useMemo, useState } from "react";
import type { ReportConnection, ReportEvent, ReportPerson } from "@/lib/investigation";
import { useCite } from "./Evidence";

const INVOLVEMENT_COLOR: Record<string, string> = {
  High: "var(--crimson-glow)",
  Medium: "rgb(251 191 36)",
  Low: "rgba(255,255,255,0.55)",
};

export function CaseMap({
  people,
  connections,
}: {
  people: ReportPerson[];
  connections: ReportConnection[];
}) {
  const { open, nameOf } = useCite();
  const [focus, setFocus] = useState<string | null>(null);
  const shown = useMemo(() => {
    const rank = (p: ReportPerson) =>
      ({ High: 0, Medium: 1, Low: 2 })[p.involvement as "High"] ?? 3;
    return [...people]
      .filter((p) => p.refs.length)
      .sort((a, b) => rank(a) - rank(b))
      .slice(0, 10);
  }, [people]);
  const files = useMemo(() => {
    const ids = new Set<string>();
    shown.forEach((p) => p.refs.forEach((r) => ids.add(r)));
    return [...ids].sort().slice(0, 16);
  }, [shown]);
  if (shown.length < 2 || files.length < 2) return null;

  const rowH = 30;
  const height = Math.max(shown.length, files.length) * rowH + 20;
  const left = (i: number) => 20 + i * rowH + (height - 20 - shown.length * rowH) / 2 + rowH / 2;
  const right = (i: number) => 20 + i * rowH + (height - 20 - files.length * rowH) / 2 + rowH / 2;
  const fileIndex = new Map(files.map((f, i) => [f, i]));
  const fileLinks = connections
    .filter((c) => fileIndex.has(c.a) && fileIndex.has(c.b))
    .slice(0, 20);

  return (
    <div className="overflow-x-auto rounded-xl border border-white/5 bg-black/20 p-2">
      <svg
        viewBox={`0 0 720 ${height}`}
        className="min-w-[560px]"
        role="img"
        aria-label="Case map: people and evidence"
      >
        {fileLinks.map((c, i) => {
          const y1 = right(fileIndex.get(c.a)!);
          const y2 = right(fileIndex.get(c.b)!);
          return (
            <path
              key={`l${i}`}
              d={`M520,${y1} C${560 + Math.abs(y2 - y1) / 4},${y1} ${560 + Math.abs(y2 - y1) / 4},${y2} 520,${y2}`}
              fill="none"
              stroke="rgba(255,255,255,0.12)"
              strokeDasharray="3 3"
            />
          );
        })}
        {shown.map((p, i) =>
          p.refs
            .filter((r) => fileIndex.has(r))
            .map((r) => {
              const active = focus === p.name;
              return (
                <path
                  key={`${p.name}-${r}`}
                  d={`M200,${left(i)} C360,${left(i)} 360,${right(fileIndex.get(r)!)} 512,${right(fileIndex.get(r)!)}`}
                  fill="none"
                  stroke={
                    active ? (INVOLVEMENT_COLOR[p.involvement] ?? "white") : "rgba(255,255,255,0.1)"
                  }
                  strokeWidth={active ? 1.8 : 1}
                />
              );
            }),
        )}
        {shown.map((p, i) => (
          <g
            key={p.name}
            onMouseEnter={() => setFocus(p.name)}
            onMouseLeave={() => setFocus(null)}
            className="cursor-default"
          >
            <title>{`${p.name}${p.role ? ` — ${p.role}` : ""} · ${p.involvement || "—"} involvement`}</title>
            <circle
              cx={200}
              cy={left(i)}
              r={6}
              fill={INVOLVEMENT_COLOR[p.involvement] ?? "rgba(255,255,255,0.4)"}
            />
            <text
              x={190}
              y={left(i) + 4}
              textAnchor="end"
              fontSize={12}
              fill="rgba(255,255,255,0.85)"
            >
              {p.name.length > 24 ? `${p.name.slice(0, 23)}…` : p.name}
            </text>
          </g>
        ))}
        {files.map((f, i) => {
          const lit = focus && shown.find((p) => p.name === focus)?.refs.includes(f);
          return (
            <g key={f} onClick={() => open(f)} className="cursor-pointer">
              <title>{`${f} · ${nameOf(f) ?? ""} — open`}</title>
              <rect
                x={512}
                y={right(i) - 9}
                width={16}
                height={18}
                rx={3}
                fill={lit ? "rgba(255,255,255,0.18)" : "rgba(255,255,255,0.06)"}
                stroke="rgba(255,255,255,0.25)"
              />
              <text
                x={536}
                y={right(i) + 4}
                fontSize={11}
                fill="rgba(255,255,255,0.75)"
                fontFamily="var(--font-mono)"
              >
                {f}
              </text>
              <text x={580} y={right(i) + 4} fontSize={11} fill="rgba(255,255,255,0.45)">
                {(nameOf(f) ?? "").slice(0, 20)}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="flex flex-wrap gap-3 px-2 pb-1 text-[10px] text-foreground/45">
        <span>
          <span
            className="mr-1 inline-block h-2 w-2 rounded-full"
            style={{ background: INVOLVEMENT_COLOR.High }}
          />
          high involvement
        </span>
        <span>
          <span
            className="mr-1 inline-block h-2 w-2 rounded-full"
            style={{ background: INVOLVEMENT_COLOR.Medium }}
          />
          medium
        </span>
        <span>hover a person to trace their evidence · click a file to open it</span>
      </div>
    </div>
  );
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

function monthKey(date: string): string | null {
  // dates arrive as "07 Mar 2026", "~07 Mar 2026" or "~Mar 2026" (backend values.day_label)
  const m = /([A-Za-z]{3})\w*\s+(\d{4})/.exec(date);
  if (m) {
    const month = MONTHS.indexOf(m[1].toLowerCase());
    if (month >= 0) return `${m[2]}-${String(month + 1).padStart(2, "0")}`;
  }
  const iso = /(\d{4})-(\d{2})/.exec(date);
  return iso ? `${iso[1]}-${iso[2]}` : null;
}

export function ActivityStrip({
  events,
  keyEvents,
}: {
  events: ReportEvent[];
  keyEvents: ReportEvent[];
}) {
  const data = useMemo(() => {
    const counts = new Map<string, number>();
    events.forEach((e) => {
      const k = monthKey(e.date);
      if (k) counts.set(k, (counts.get(k) ?? 0) + 1);
    });
    const keys = new Set(keyEvents.map((e) => monthKey(e.date)).filter(Boolean) as string[]);
    const sorted = [...counts.keys()].sort();
    if (sorted.length < 2) return null;
    const months: string[] = [];
    let [y, m] = sorted[0].split("-").map(Number);
    const [ey, em] = sorted[sorted.length - 1].split("-").map(Number);
    while ((y < ey || (y === ey && m <= em)) && months.length < 60) {
      months.push(`${y}-${String(m).padStart(2, "0")}`);
      m += 1;
      if (m > 12) {
        m = 1;
        y += 1;
      }
    }
    return { months, counts, keys, max: Math.max(...counts.values()) };
  }, [events, keyEvents]);
  if (!data) return null;
  const barW = Math.max(8, Math.min(40, 680 / data.months.length - 4));
  const width = data.months.length * (barW + 4) + 8;
  return (
    <div className="overflow-x-auto rounded-xl border border-white/5 bg-black/20 px-3 pb-2 pt-3">
      <svg
        viewBox={`0 0 ${width} 92`}
        className="w-full min-w-[320px]"
        preserveAspectRatio="none"
        role="img"
        aria-label="Events per month"
      >
        {data.months.map((month, i) => {
          const n = data.counts.get(month) ?? 0;
          const h = n ? Math.max(3, (n / data.max) * 60) : 1;
          const key = data.keys.has(month);
          const x = 4 + i * (barW + 4);
          return (
            <g key={month}>
              <title>{`${month}: ${n} event${n === 1 ? "" : "s"}${key ? " · includes key events" : ""}`}</title>
              <rect
                x={x}
                y={68 - h}
                width={barW}
                height={h}
                rx={2}
                fill={key ? "var(--crimson-glow)" : "rgba(255,255,255,0.18)"}
                opacity={key ? 0.85 : 1}
              />
              {(i === 0 || month.endsWith("-01") || i === data.months.length - 1) && (
                <text
                  x={x}
                  y={84}
                  fontSize={9}
                  fill="rgba(255,255,255,0.45)"
                  fontFamily="var(--font-mono)"
                >
                  {month}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div className="text-[10px] text-foreground/45">
        Events per month · <span className="text-[color:var(--crimson-glow)]">red</span> = months
        with key events
      </div>
    </div>
  );
}
