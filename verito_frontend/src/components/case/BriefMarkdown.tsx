import type { ReactNode } from "react";
import { CitedText } from "./Evidence";

/**
 * Renders an Ask Verito answer as a structured brief: headings, bullet and numbered
 * lists (two levels), quotes, rules and tables, with **bold**, *italic*, `code` and
 * evidence citations ([E-006]) inline. Safe to call on a half-streamed answer.
 *
 * Built for a narrow panel: a table with three or more columns becomes one card per row,
 * stray HTML line breaks become real ones, and internal finding IDs ("(F-02)") are dropped
 * because the evidence chips already cite the source.
 */

type Item = { text: string; depth: number; ordered: boolean };
type Block =
  | { t: "h"; level: number; text: string }
  | { t: "p"; text: string }
  | { t: "list"; items: Item[] }
  | { t: "quote"; text: string }
  | { t: "table"; head: string[]; rows: string[][] }
  | { t: "hr" };

const LIST = /^(\s*)([-*•]|\d+[.)])\s+(.*)$/;
const cells = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split("|")
    .map((c) => c.trim());

const BR = /<br\s*\/?>/gi;

function parse(md: string): Block[] {
  const lines = md
    .replace(/\r/g, "")
    .split("\n")
    .flatMap((l) => (l.trim().startsWith("|") ? [l] : l.split(BR)));
  const blocks: Block[] = [];
  let para: string[] = [];
  const flush = () => {
    if (para.length) blocks.push({ t: "p", text: para.join(" ") });
    para = [];
  };

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const trimmed = line.trim();
    if (!trimmed) {
      flush();
      continue;
    }
    const heading = /^(#{1,4})\s+(.*)$/.exec(trimmed);
    const list = LIST.exec(line);
    if (heading) {
      flush();
      blocks.push({ t: "h", level: heading[1].length, text: heading[2] });
    } else if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      flush();
      blocks.push({ t: "hr" });
    } else if (trimmed.startsWith(">")) {
      flush();
      blocks.push({ t: "quote", text: trimmed.replace(/^>\s?/, "") });
    } else if (trimmed.startsWith("|")) {
      flush();
      const rows: string[][] = [];
      while (i < lines.length && lines[i].trim().startsWith("|")) {
        if (!/^\|?\s*:?-{2,}/.test(lines[i].trim())) rows.push(cells(lines[i]));
        i++;
      }
      i--;
      if (rows.length) blocks.push({ t: "table", head: rows[0], rows: rows.slice(1) });
    } else if (list) {
      flush();
      const item: Item = {
        text: list[3],
        depth: Math.min(Math.floor(list[1].replace(/\t/g, "  ").length / 2), 1),
        ordered: /\d/.test(list[2]),
      };
      const last = blocks[blocks.length - 1];
      if (last?.t === "list") last.items.push(item);
      else blocks.push({ t: "list", items: [item] });
    } else {
      para.push(trimmed);
    }
  }
  flush();
  return blocks;
}

/** Bare evidence IDs become citations; internal finding / hypothesis IDs are dropped. */
const tidy = (text: string) =>
  text
    .replace(/\s*\((?:[FH]-?\d+(?:,\s*|\s+and\s+)?)+\)/g, "")
    .replace(/\[[^\]]*\]|\([^)]*\)|(E-\d{3,}(?:,\s*E-\d{3,})*)/g, (m, bare?: string) =>
      bare ? `[${bare}]` : m,
    );

/** **bold**, *italic* / _italic_, `code`; everything else goes through the citation renderer. */
function inline(text: string): ReactNode[] {
  return tidy(text)
    .split(/(\*\*[^*]+\*\*|`[^`]+`|\*[^*\s][^*]*\*|_[^_\s][^_]*_)/g)
    .filter(Boolean)
    .map((part, i) => {
      if (/^\*\*[^*]+\*\*$/.test(part))
        return (
          <strong key={i} className="font-semibold text-foreground">
            <CitedText text={part.slice(2, -2)} />
          </strong>
        );
      if (/^`[^`]+`$/.test(part))
        return (
          <code key={i} className="rounded bg-white/[0.07] px-1 py-px font-mono text-[0.88em]">
            {part.slice(1, -1)}
          </code>
        );
      if (/^(\*[^*]+\*|_[^_]+_)$/.test(part))
        return (
          <em key={i}>
            <CitedText text={part.slice(1, -1)} />
          </em>
        );
      return <CitedText key={i} text={part} />;
    });
}

function List({ items }: { items: Item[] }) {
  const counters = [0, 0];
  return (
    <ul className="space-y-1.5">
      {items.map((item, i) => {
        if (item.depth === 0) counters[1] = 0;
        const n = ++counters[item.depth];
        return (
          <li key={i} className={`flex gap-2.5 ${item.depth ? "pl-6" : ""}`}>
            {item.ordered ? (
              <span className="mt-[3px] w-5 shrink-0 font-mono text-[11px] text-[color:var(--signal)]">
                {String(n).padStart(2, "0")}
              </span>
            ) : (
              <span className="mt-[9px] h-px w-3 shrink-0 bg-[color:var(--signal)]" />
            )}
            <span className="min-w-0">{inline(item.text)}</span>
          </li>
        );
      })}
    </ul>
  );
}

/** A table cell: "<br>"-separated bullets become a small list. */
function Cell({ text }: { text: string }) {
  const parts = text
    .split(BR)
    .map((p) => p.trim().replace(/^[•\-*]\s*/, ""))
    .filter(Boolean);
  if (parts.length < 2) return <>{inline(parts[0] ?? "")}</>;
  return (
    <ul className="space-y-1">
      {parts.map((p, i) => (
        <li key={i} className="flex gap-2">
          <span className="mt-[9px] h-px w-2.5 shrink-0 bg-[color:var(--signal)]" />
          <span className="min-w-0">{inline(p)}</span>
        </li>
      ))}
    </ul>
  );
}

/** A wide table as one card per row: the first column is the card's title. */
function RowCards({ head, rows }: { head: string[]; rows: string[][] }) {
  return (
    <div className="space-y-2">
      {rows.map((row, r) => (
        <div key={r} className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
          <div className="font-[family-name:var(--font-heading)] text-[14.5px] font-semibold text-foreground">
            {inline(row[0] ?? "")}
          </div>
          <dl className="mt-2 space-y-2">
            {head.slice(1).map((h, j) =>
              row[j + 1] ? (
                <div key={j}>
                  <dt className="font-mono text-[9.5px] uppercase tracking-[0.18em] text-foreground/40">
                    {h.replace(/\*\*/g, "")}
                  </dt>
                  <dd className="mt-0.5 text-[13.5px]">
                    <Cell text={row[j + 1]} />
                  </dd>
                </div>
              ) : null,
            )}
          </dl>
        </div>
      ))}
    </div>
  );
}

export function BriefMarkdown({ text }: { text: string }) {
  return (
    <div className="space-y-3 text-[14px] leading-relaxed text-foreground/85">
      {parse(text).map((b, i) => {
        switch (b.t) {
          case "h":
            return b.level <= 2 ? (
              <h4
                key={i}
                className="pt-1 font-[family-name:var(--font-heading)] text-[16px] font-semibold tracking-tight text-foreground"
              >
                {inline(b.text)}
              </h4>
            ) : (
              <h5
                key={i}
                className="pt-1 font-mono text-[10.5px] uppercase tracking-[0.2em] text-[color:var(--signal)]"
              >
                {b.text.replace(/\*\*/g, "")}
              </h5>
            );
          case "list":
            return <List key={i} items={b.items} />;
          case "quote":
            return (
              <blockquote
                key={i}
                className="border-l-2 border-[color:var(--uv)]/50 pl-3 italic text-foreground/70"
              >
                {inline(b.text)}
              </blockquote>
            );
          case "hr":
            return <hr key={i} className="border-white/10" />;
          case "table":
            return b.head.length > 2 ? (
              <RowCards key={i} head={b.head} rows={b.rows} />
            ) : (
              <div key={i} className="overflow-x-auto rounded-xl border border-white/10">
                <table className="w-full text-left text-[13px]">
                  <thead className="bg-white/[0.04] font-mono text-[10.5px] uppercase tracking-[0.14em] text-foreground/55">
                    <tr>
                      {b.head.map((h, j) => (
                        <th key={j} className="px-3 py-2 font-medium">
                          {h.replace(/\*\*/g, "")}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/[0.06]">
                    {b.rows.map((row, r) => (
                      <tr key={r}>
                        {row.map((c, j) => (
                          <td key={j} className="px-3 py-2 align-top">
                            <Cell text={c} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            );
          default:
            return <p key={i}>{inline(b.text)}</p>;
        }
      })}
    </div>
  );
}
