import type { ReactNode, SVGProps } from "react";

/**
 * VERITO's own evidence-kit glyphs. Line work uses currentColor; the accent stroke
 * (the "red thread") uses --glyph-accent, which defaults to the thread colour.
 */
const A = "var(--glyph-accent, var(--thread-glow))";

const PATHS = {
  // ── Agents ────────────────────────────────────────────────────────────────
  collector: (
    <>
      <path d="M5 7h14l-1 12.2a1.8 1.8 0 0 1-1.8 1.8H7.8A1.8 1.8 0 0 1 6 19.2z" />
      <path d="M4 4h16v3H4z" />
      <path d="M8.5 12h7M8.5 15h4.5" />
      <circle cx="16.5" cy="15.5" r="1.3" stroke={A} />
    </>
  ),
  analyzer: (
    <>
      <circle cx="10" cy="10" r="6.5" />
      <path d="M15 15l5.5 5.5" />
      <path d="M7.4 11.6a2.6 2.6 0 0 1 5.2 0M6.5 9a3.8 3.8 0 0 1 7 0M10 11.3v2.4" stroke={A} />
    </>
  ),
  planner: (
    <>
      <path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z" />
      <path d="M9 4v13.5M15 6.5V20" opacity=".55" />
      <path d="M5.5 15.5c2-1 3-3.5 5.5-3.5s2.5-2 4.5-3" stroke={A} strokeDasharray="1.6 1.8" />
      <path d="M16.5 7.5l2 2m0-2-2 2" stroke={A} />
    </>
  ),
  timeline: (
    <>
      <path d="M2.5 12h19" />
      <circle cx="6" cy="12" r="1.7" />
      <circle cx="12" cy="12" r="1.7" stroke={A} />
      <circle cx="18" cy="12" r="1.7" />
      <path d="M6 5.5v4M12 14.5v4M18 5.5v4" opacity=".6" />
    </>
  ),
  linker: (
    <>
      <circle cx="5.5" cy="6" r="2.2" />
      <circle cx="18.5" cy="8" r="2.2" />
      <circle cx="11" cy="18" r="2.2" />
      <path
        d="M6.5 8C8 12 9.5 14 10.4 15.9M17.4 10c-1.5 3-3.5 5-5 6.3M7.7 6.3c3 .9 6.5 1.3 8.6 1.5"
        stroke={A}
      />
    </>
  ),
  validator: (
    <>
      <path d="M9.2 3.5h5.6l-.8 6H10z" />
      <path d="M5 12.5c0-1.7 1.3-3 3-3h8c1.7 0 3 1.3 3 3V15H5z" />
      <path d="M4 18.5h16" stroke={A} />
      <path d="M8.5 21h7" opacity=".55" />
    </>
  ),
  researcher: (
    <>
      <path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2h8.5A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z" />
      <path d="M7 12h6M7 15h4" opacity=".6" />
      <rect x="14.5" y="11" width="3.5" height="4.5" rx=".4" stroke={A} />
    </>
  ),
  challenger: (
    <>
      <path d="M12 4.5V20M8 20h8M5 7.5h14" />
      <path d="M5 7.5 2.8 13a2.4 2.4 0 0 0 4.4 0zM19 7.5 16.8 13a2.4 2.4 0 0 0 4.4 0z" />
      <circle cx="12" cy="4" r="1.2" stroke={A} />
    </>
  ),
  subject: (
    <>
      <path d="M2.5 5.5h1.8M2.5 9.5h1.8M2.5 13.5h1.8M2.5 17.5h1.8" opacity=".55" />
      <path d="M7.5 9h10M9.6 9l.9-4h4l.9 4" />
      <path d="M10.3 7.3h4.4" stroke={A} />
      <circle cx="12.5" cy="12.5" r="2.8" />
      <path d="M6.8 21a5.7 5.7 0 0 1 11.4 0" />
    </>
  ),
  report: (
    <>
      <path d="M7 3h10v7.5H7z" />
      <path d="M9.3 5.8h5.4" stroke={A} />
      <path d="M3.5 10.5h17v6.7a1.8 1.8 0 0 1-1.8 1.8H5.3a1.8 1.8 0 0 1-1.8-1.8z" />
      <path d="M7 14h.01M10 14h.01M13 14h.01M16 14h.01M8.5 16.5h7" />
    </>
  ),

  // ── Interface ─────────────────────────────────────────────────────────────
  fingerprint: (
    <>
      <path d="M6.8 18.6c.8-1.6 1.2-3.5 1.2-5.6a4 4 0 0 1 8 0c0 1-.1 2-.3 3" />
      <path d="M4.4 15.5c.4-.9.6-1.8.6-2.5a7 7 0 0 1 13.4-2.8" />
      <path d="M12 13c0 3-.8 5.6-2.3 7.8M15.3 18.8c-.3.8-.6 1.5-1 2.2" stroke={A} />
      <path d="M8.4 4.2A9 9 0 0 1 19.8 7" opacity=".55" />
    </>
  ),
  lens: (
    <>
      <circle cx="10.5" cy="10.5" r="6.5" />
      <path d="M15.3 15.3 20.5 20.5" />
      <path d="M7.5 8.5a3.6 3.6 0 0 1 3-2" stroke={A} />
    </>
  ),
  dossier: (
    <>
      <path d="M3.5 7V5.5A1.5 1.5 0 0 1 5 4h4.2l1.8 2h8a1.5 1.5 0 0 1 1.5 1.5V18a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" />
      <path d="M3.5 9h17" opacity=".55" />
      <path d="M7 13h6" stroke={A} />
    </>
  ),
  quote: (
    <>
      <path d="M4 5.5h16v10H11l-4.5 3.5v-3.5H4z" />
      <path d="M8.5 9.3v2.2M11.5 9.3v2.2" stroke={A} />
    </>
  ),
  board: (
    <>
      <rect x="3" y="4" width="18" height="15" rx="1.5" />
      <path d="M7 8.5l5 3.5 5-4.5M12 12l-3 4" stroke={A} />
      <circle cx="7" cy="8.5" r=".9" fill="currentColor" />
      <circle cx="17" cy="7.5" r=".9" fill="currentColor" />
      <circle cx="9" cy="16" r=".9" fill="currentColor" />
    </>
  ),
  stamp: (
    <>
      <rect x="3.5" y="6" width="17" height="12" rx="1.5" />
      <path d="M7 10.2h10M7 13.8h6" stroke={A} />
    </>
  ),
  chain: (
    <>
      <path d="M10 14 14 10" stroke={A} />
      <path d="M8.5 11.5 6.8 13.2a3 3 0 0 0 4.2 4.3l1.7-1.7M15.5 12.5l1.7-1.7a3 3 0 0 0-4.2-4.3l-1.7 1.7" />
    </>
  ),
  // ── Evidence kinds ────────────────────────────────────────────────────────
  doc: (
    <>
      <path d="M6 3h8l4 4v14H6z" />
      <path d="M14 3v4h4" opacity=".55" />
      <path d="M9 12h6M9 15.5h4" stroke={A} />
    </>
  ),
  sheet: (
    <>
      <rect x="4" y="4" width="16" height="16" rx="1.5" />
      <path d="M4 9.5h16M10 9.5V20" opacity=".55" />
      <path d="M13 14h4" stroke={A} />
    </>
  ),
  image: (
    <>
      <rect x="3.5" y="5" width="17" height="14" rx="1.5" />
      <path d="M3.5 16l5-4.5 4 3.5 3-2.5 5 4" opacity=".7" />
      <circle cx="16" cy="9" r="1.4" stroke={A} />
    </>
  ),
  audio: (
    <>
      <path d="M4 10v4M8 7v10M12 4v16M16 8v8M20 11v2" />
      <path d="M12 4v16" stroke={A} />
    </>
  ),
  video: (
    <>
      <rect x="3" y="6" width="13" height="12" rx="1.5" />
      <path d="M16 10.5 21 8v8l-5-2.5" />
      <circle cx="7" cy="9.5" r=".9" stroke={A} />
    </>
  ),
  mail: (
    <>
      <rect x="3" y="5.5" width="18" height="13" rx="1.5" />
      <path d="m3.5 7 8.5 6.5L20.5 7" stroke={A} />
    </>
  ),
  location: (
    <>
      <path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z" />
      <circle cx="12" cy="10" r="2.3" stroke={A} />
    </>
  ),
  attach: (
    <>
      <path d="M8.5 12.5 14 7a3 3 0 0 1 4.2 4.2l-7.4 7.4a5 5 0 0 1-7.1-7.1L10 5.2" />
      <path d="M11.3 15.2 16.5 10" stroke={A} />
    </>
  ),
  // The assistant: an iris with a spark
  spark: (
    <>
      <path d="M12 3.5c.6 3.8 2.7 5.9 6.5 6.5-3.8.6-5.9 2.7-6.5 6.5-.6-3.8-2.7-5.9-6.5-6.5 3.8-.6 5.9-2.7 6.5-6.5z" />
      <path
        d="M18.5 15.5c.3 1.6 1.2 2.5 2.8 2.8-1.6.3-2.5 1.2-2.8 2.8-.3-1.6-1.2-2.5-2.8-2.8 1.6-.3 2.5-1.2 2.8-2.8z"
        stroke={A}
      />
    </>
  ),
  rail: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2" />
      <path d="M9.5 4.5v15" stroke={A} />
    </>
  ),
  plus: <path d="M12 5v14M5 12h14" />,
  logout: (
    <>
      <path d="M14 4h4a1.5 1.5 0 0 1 1.5 1.5v13A1.5 1.5 0 0 1 18 20h-4" />
      <path d="M10 8l-4 4 4 4M6 12h9" stroke={A} />
    </>
  ),
} satisfies Record<string, ReactNode>;

export type GlyphName = keyof typeof PATHS;

export function Glyph({
  name,
  accent,
  ...props
}: { name: GlyphName; accent?: string } & Omit<SVGProps<SVGSVGElement>, "name">) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      {...props}
      style={accent ? { ...props.style, ["--glyph-accent" as string]: accent } : props.style}
    >
      {PATHS[name]}
    </svg>
  );
}

/** Glyph for each evidence kind (matches EvidenceItem["kind"]). */
export const KIND_GLYPH = {
  doc: "doc",
  text: "sheet",
  image: "image",
  audio: "audio",
  video: "video",
  chat: "mail",
  map: "location",
} as const satisfies Record<string, GlyphName>;
