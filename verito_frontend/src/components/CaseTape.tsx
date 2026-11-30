const FORMATS = ["PDF", "Word", "Excel", "CSV", "JSON", "XML", "Email", "Images", "Audio", "ZIP"];
const MOTTO = ["Connect the clues", "Reconstruct the events", "Reveal the truth"];

function Strip({ items, reverse = false }: { items: string[]; reverse?: boolean }) {
  // Two identical halves make the loop seamless.
  const run = [...items, ...items, ...items];
  return (
    <div
      className={`flex w-max animate-marquee ${reverse ? "[animation-direction:reverse]" : ""}`}
      aria-hidden
    >
      {[0, 1].map((half) => (
        <div key={half} className="flex shrink-0 items-center">
          {run.map((t, i) => (
            <span
              key={`${half}-${i}`}
              className="flex items-center gap-6 px-3 font-mono text-[12px] font-semibold uppercase tracking-[0.32em] md:text-[13px]"
            >
              {t}
              <span className="text-[10px] opacity-60">✕</span>
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Crime-scene tape doubling as the list of evidence formats VERITO reads. */
export function CaseTape() {
  return (
    <section className="relative overflow-hidden py-14 md:py-16" aria-label="Accepted evidence">
      <p className="sr-only">Accepted evidence formats: {FORMATS.join(", ")}.</p>
      <div className="tape absolute -inset-x-10 top-1/2 -translate-y-1/2 rotate-[2.5deg] py-3.5 opacity-35">
        <Strip items={MOTTO} reverse />
      </div>
      <div className="tape relative -mx-10 -rotate-[1.8deg] py-3.5">
        <Strip items={["Evidence accepted", ...FORMATS]} />
      </div>
    </section>
  );
}
