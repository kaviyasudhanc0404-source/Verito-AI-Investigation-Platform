import { useId } from "react";
import type { GuideState } from "./useAssistant";

const RIDGES = [
  "M12.3 16.9C11.9 15 12.4 13.4 13.6 13.4C14.8 13.4 15.3 14.6 15.1 16.2",
  "M10.6 17.6C9.9 14.4 11.3 11.7 13.6 11.7C16 11.7 17.2 13.7 16.9 16.6",
  "M9.1 16.4C8.6 12.3 10.6 10 13.6 10C16.7 10 18.7 12.4 18.5 15.6",
  "M8.2 12.4C9.1 9.7 11.2 8.3 13.6 8.3C16.2 8.3 18.4 9.8 19.2 12.4",
  "M13.6 15.4L13.7 18.6",
  "M10.4 19.9C12.3 21 14.9 20.9 16.8 19.6",
];
const TICKS = ["M13.5 1.2V2.9", "M25.8 13.5H24.1", "M13.5 25.8V24.1", "M1.2 13.5H2.9"];

/**
 * The Verito Guide's mark: a forensic lens over a fingerprint, with a recording light on the
 * rim. It works the case with the conversation (styles.css, "Verito Guide glyph"):
 *   idle       a glint drifts over the glass and a slow scan passes now and then
 *   listening  sound rings spread from the lens and the ridges ripple; the light blinks
 *   thinking   a UV scan beam sweeps the print and the reticle locks on
 *   speaking   the ridges are traced in evidence red as the words arrive
 */
export function AssistantGlyph({
  state = "idle",
  className = "h-7 w-7",
}: {
  state?: GuideState;
  className?: string;
}) {
  const id = useId();
  return (
    <svg
      viewBox="0 0 32 32"
      className={`guide-glyph overflow-visible ${className}`}
      data-state={state}
      aria-hidden
    >
      <defs>
        <linearGradient id={`${id}-rim`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.92 0.08 78)" />
          <stop offset="1" stopColor="oklch(0.6 0.12 48)" />
        </linearGradient>
        <linearGradient id={`${id}-handle`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="oklch(0.5 0.05 55)" />
          <stop offset="1" stopColor="oklch(0.3 0.03 50)" />
        </linearGradient>
        <radialGradient id={`${id}-glass`} cx=".36" cy=".3" r=".85">
          <stop offset="0" stopColor="color-mix(in oklch, var(--uv) 30%, transparent)" />
          <stop offset="1" stopColor="color-mix(in oklch, var(--uv) 4%, transparent)" />
        </radialGradient>
        <linearGradient id={`${id}-beam`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="var(--uv)" stopOpacity="0" />
          <stop offset=".8" stopColor="var(--uv)" stopOpacity=".35" />
          <stop offset="1" stopColor="var(--uv)" stopOpacity="1" />
        </linearGradient>
        <clipPath id={`${id}-lens`}>
          <circle cx="13.5" cy="13.5" r="8.7" />
        </clipPath>
      </defs>

      {/* sound rings (listening) */}
      <circle className="g-wave" cx="13.5" cy="13.5" r="9.8" />
      <circle className="g-wave" cx="13.5" cy="13.5" r="9.8" />

      {/* reticle ticks (thinking) */}
      <g className="g-reticle">
        {TICKS.map((d) => (
          <path key={d} d={d} />
        ))}
      </g>

      {/* handle */}
      <path
        d="M21.4 21.4L27.6 27.6"
        stroke={`url(#${id}-handle)`}
        strokeWidth="3.8"
        strokeLinecap="round"
      />
      <path
        d="M21.5 21.5L22.7 22.7"
        stroke={`url(#${id}-rim)`}
        strokeWidth="4.4"
        strokeLinecap="round"
      />

      {/* glass, print and scan beam */}
      <circle cx="13.5" cy="13.5" r="9.6" fill={`url(#${id}-glass)`} />
      <g clipPath={`url(#${id}-lens)`}>
        <g className="g-print">
          {RIDGES.map((d, i) => (
            <path
              key={d}
              d={d}
              pathLength={1}
              className="g-ridge"
              style={{ ["--i" as string]: i }}
            />
          ))}
        </g>
        <g className="g-beam">
          <rect x="3" y="7.5" width="21" height="5.4" fill={`url(#${id}-beam)`} />
          <rect x="3" y="12.5" width="21" height=".7" fill="var(--uv)" />
        </g>
        <path
          className="g-glint"
          d="M7.4 11.2A6.6 6.6 0 0 1 11 7.3"
          fill="none"
          stroke="white"
          strokeWidth="1.2"
          strokeLinecap="round"
        />
      </g>

      {/* rim and recording light */}
      <circle
        className="g-rim"
        cx="13.5"
        cy="13.5"
        r="9.6"
        fill="none"
        stroke={`url(#${id}-rim)`}
        strokeWidth="2.2"
      />
      <circle className="g-light" cx="21.3" cy="6.1" r="1.7" />
    </svg>
  );
}
