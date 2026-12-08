import { lazy, Suspense, useEffect, useState } from "react";
import { AssistantGlyph } from "./AssistantGlyph";
import { loadPanel, preloadPanel, type Assistant } from "./useAssistant";

const AssistantPanel = lazy(loadPanel);

/** The chat panel, loaded the first time it is opened. */
export function AssistantHost({ assistant }: { assistant: Assistant }) {
  const [loaded, setLoaded] = useState(false);
  useEffect(() => {
    if (assistant.open) setLoaded(true);
  }, [assistant.open]);
  return loaded ? (
    <Suspense fallback={null}>
      <AssistantPanel assistant={assistant} />
    </Suspense>
  ) : null;
}

/**
 * Desktop launcher beside the navigation capsule: the guide's lens inside a scope ring that
 * turns on hover, and a comet ring circling it while the guide listens, thinks or speaks.
 */
export function AssistantLauncher({ assistant }: { assistant: Assistant }) {
  const { open, setOpen, glyph } = assistant;
  const working = glyph !== "idle";
  return (
    <button
      type="button"
      onClick={() => setOpen(!open)}
      onPointerEnter={preloadPanel}
      onFocus={preloadPanel}
      aria-label={open ? "Close Verito Guide" : "Ask Verito Guide"}
      aria-expanded={open}
      className={`float-panel group relative grid h-[52px] w-[52px] place-items-center rounded-full transition duration-300 hover:-translate-y-0.5 active:scale-95 ${
        open ? "ring-1 ring-[color:var(--signal)]/55" : ""
      }`}
    >
      {/* scope ring */}
      <span className="absolute inset-[5px] rounded-full border border-dashed border-[color:var(--brass)]/25 transition duration-700 group-hover:rotate-90 group-hover:border-[color:var(--brass)]/50" />
      <span
        className={`guide-halo absolute -inset-px rounded-full transition-opacity duration-300 ${
          working ? "opacity-100" : "opacity-0"
        }`}
      />
      <AssistantGlyph state={glyph} className="relative h-[30px] w-[30px]" />
      {!open && (
        <span className="float-panel pointer-events-none absolute right-0 top-full mt-2.5 flex translate-y-1 items-center gap-2 whitespace-nowrap rounded-full px-3 py-1.5 text-[11.5px] text-foreground/80 opacity-0 transition duration-200 group-hover:translate-y-0 group-hover:opacity-100 group-focus-visible:translate-y-0 group-focus-visible:opacity-100">
          <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--clear)]" />
          Ask the Verito Guide
        </span>
      )}
    </button>
  );
}
