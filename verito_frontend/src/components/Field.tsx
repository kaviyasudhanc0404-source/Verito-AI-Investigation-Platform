import { AnimatePresence, motion } from "framer-motion";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type InputHTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { createPortal } from "react-dom";
import { Eye, EyeOff } from "lucide-react";
import { COUNTRIES } from "@/lib/countries";

const control =
  "w-full rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-[16px] text-foreground md:text-[15px] transition placeholder:text-foreground/30 focus:border-[color:var(--signal)]/60 focus:bg-white/[0.05] focus:outline-none disabled:opacity-50";
const trigger = `${control} flex items-center gap-3 text-left aria-expanded:border-[color:var(--signal)]/60 aria-expanded:bg-white/[0.05]`;
const labelText =
  "mb-1.5 block font-mono text-[10px] uppercase tracking-[0.24em] text-foreground/45";

function Hint({ children }: { children?: ReactNode }) {
  return children ? (
    <span className="mt-1.5 block text-[11.5px] text-foreground/40">{children}</span>
  ) : null;
}

function Chevron({ open = false }: { open?: boolean }) {
  return (
    <svg
      viewBox="0 0 16 16"
      className={`ml-auto h-3.5 w-3.5 shrink-0 text-foreground/45 transition-transform ${open ? "rotate-180" : ""}`}
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      aria-hidden
    >
      <path d="M4 6l4 4 4-4" />
    </svg>
  );
}

type FieldProps = InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: ReactNode };

/** A labelled text input — sign-in, sign-up and the profile file share it. `trailing` sits inside its right edge. */
export function Field({ label, hint, trailing, ...rest }: FieldProps & { trailing?: ReactNode }) {
  return (
    <label className="block min-w-0">
      <span className={labelText}>{label}</span>
      {trailing ? (
        <span className="relative block">
          <input {...rest} className={`${control} pr-12`} />
          <span className="absolute inset-y-0 right-1 flex items-center">{trailing}</span>
        </span>
      ) : (
        <input {...rest} className={control} />
      )}
      <Hint>{hint}</Hint>
    </label>
  );
}

/** A password input with a show / hide button and a Caps Lock warning. */
export function PasswordField({ hint, onKeyUp, ...rest }: Omit<FieldProps, "type">) {
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);
  return (
    <Field
      {...rest}
      type={shown ? "text" : "password"}
      autoCapitalize="none"
      spellCheck={false}
      onKeyUp={(e) => {
        setCapsLock(e.getModifierState("CapsLock"));
        onKeyUp?.(e);
      }}
      hint={capsLock ? <span className="text-[color:var(--brass)]">Caps Lock is on.</span> : hint}
      trailing={
        <button
          type="button"
          onClick={() => setShown((s) => !s)}
          aria-label={shown ? "Hide password" : "Show password"}
          aria-pressed={shown}
          className="grid h-10 w-10 place-items-center rounded-lg text-foreground/40 transition hover:text-foreground"
        >
          {shown ? <EyeOff className="h-[18px] w-[18px]" /> : <Eye className="h-[18px] w-[18px]" />}
        </button>
      }
    />
  );
}

// ── Popover: a themed panel anchored to a control, drawn above dialogs ────────

function Popover({
  anchor,
  onClose,
  matchWidth = false,
  children,
}: {
  anchor: RefObject<HTMLElement | null>;
  onClose: () => void;
  matchWidth?: boolean;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden" });

  // Below the control when it fits, otherwise above; kept inside the viewport.
  useLayoutEffect(() => {
    const place = () => {
      const a = anchor.current?.getBoundingClientRect();
      const p = panel.current;
      if (!a || !p) return;
      const width = matchWidth ? a.width : p.offsetWidth;
      const h = p.offsetHeight;
      const below = a.bottom + 8 + h <= window.innerHeight - 8 || a.top < h + 16;
      setStyle({
        left: Math.max(8, Math.min(a.left, window.innerWidth - width - 8)),
        top: below ? a.bottom + 8 : a.top - 8 - h,
        width: matchWidth ? width : undefined,
        transformOrigin: below ? "top" : "bottom",
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [anchor, matchWidth]);

  // Outside press or Escape closes it (Escape is caught first so a parent dialog stays open).
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (!panel.current?.contains(t) && !anchor.current?.contains(t)) onClose();
    };
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.stopPropagation();
      onClose();
      anchor.current?.focus();
    };
    document.addEventListener("pointerdown", onDown);
    window.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      window.removeEventListener("keydown", onKey, true);
    };
  }, [anchor, onClose]);

  return createPortal(
    <motion.div
      ref={panel}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 0.96 }}
      transition={{ duration: 0.14 }}
      className="float-panel fixed z-[10000] rounded-2xl p-1.5"
      style={style}
    >
      {children}
    </motion.div>,
    document.body,
  );
}

// ── SelectField ───────────────────────────────────────────────────────────────

export type Option = { value: string; label: string; hint?: string };
const asOption = (o: string | Option): Option =>
  typeof o === "string" ? { value: o, label: o } : o;

/**
 * A dropdown with a themed option list (arrow keys, Enter, Esc, Home/End). `searchable` adds
 * a filter box for long lists; `display` changes how the chosen option reads in the button.
 */
export function SelectField({
  label,
  ariaLabel,
  hint,
  value,
  onChange,
  options,
  placeholder = "Choose…",
  searchable = false,
  wide = false,
  display,
}: {
  label?: string;
  ariaLabel?: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  options: readonly (string | Option)[];
  placeholder?: string;
  searchable?: boolean;
  /** The list is wider than the button (e.g. a short country-code button). */
  wide?: boolean;
  display?: (option: Option) => ReactNode;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [query, setQuery] = useState("");
  const all = options.map(asOption);
  const chosen = all.find((o) => o.value === value);
  const q = query.trim().toLowerCase();
  const shown = q
    ? all.filter((o) => `${o.label} ${o.hint ?? ""} ${o.value}`.toLowerCase().includes(q))
    : all;

  const show = () => {
    setQuery("");
    setActive(
      Math.max(
        0,
        all.findIndex((o) => o.value === value),
      ),
    );
    setOpen(true);
  };
  const choose = (i: number) => {
    if (!shown[i]) return;
    onChange(shown[i].value);
    setOpen(false);
    button.current?.focus();
  };

  useEffect(() => {
    if (open) list.current?.children[active]?.scrollIntoView({ block: "nearest" });
  }, [open, active]);

  const onKey = (e: KeyboardEvent) => {
    const move = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!open) {
      if (move) {
        e.preventDefault();
        show();
      }
      return;
    }
    const n = Math.max(shown.length, 1);
    if (move) setActive((a) => (a + move + n) % n);
    else if (e.key === "Home" && !searchable) setActive(0);
    else if (e.key === "End" && !searchable) setActive(n - 1);
    else if (e.key === "Enter" || (e.key === " " && !searchable)) choose(active);
    else if (e.key === "Tab") return setOpen(false);
    else return;
    e.preventDefault();
  };

  return (
    <div className="min-w-0">
      {label && (
        <span id={`${id}-label`} className={labelText}>
          {label}
        </span>
      )}
      <button
        ref={button}
        type="button"
        onClick={() => (open ? setOpen(false) : show())}
        onKeyDown={onKey}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-label={label ? undefined : ariaLabel}
        aria-labelledby={label ? `${id}-label ${id}` : undefined}
        aria-activedescendant={open && !searchable ? `${id}-${active}` : undefined}
        className={trigger}
      >
        <span id={id} className={`truncate ${chosen ? "" : "text-foreground/30"}`}>
          {chosen ? (display ? display(chosen) : chosen.label) : placeholder}
        </span>
        <Chevron open={open} />
      </button>
      <Hint>{hint}</Hint>

      <AnimatePresence>
        {open && (
          <Popover anchor={button} onClose={() => setOpen(false)} matchWidth={!wide}>
            <div className={wide ? "w-[290px]" : ""}>
              {searchable && (
                <input
                  autoFocus
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActive(0);
                  }}
                  onKeyDown={onKey}
                  placeholder="Search…"
                  aria-label={`Search ${label ?? ariaLabel ?? "options"}`}
                  aria-controls={`${id}-list`}
                  aria-activedescendant={shown.length ? `${id}-${active}` : undefined}
                  className="mb-1.5 w-full rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-[14px] text-foreground placeholder:text-foreground/35 focus:border-[color:var(--signal)]/50 focus:outline-none"
                />
              )}
              <ul
                ref={list}
                id={`${id}-list`}
                role="listbox"
                aria-label={label ?? ariaLabel}
                className="max-h-64 overflow-y-auto sidebar-scrollbar"
              >
                {shown.map((o, i) => (
                  <li
                    key={o.value}
                    id={`${id}-${i}`}
                    role="option"
                    aria-selected={o.value === value}
                    onPointerEnter={() => setActive(i)}
                    onClick={() => choose(i)}
                    className={`flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-[14px] transition-colors ${
                      i === active ? "bg-white/[0.06] text-foreground" : "text-foreground/70"
                    }`}
                  >
                    <span
                      className={`h-1.5 w-1.5 shrink-0 rounded-full ${o.value === value ? "bg-[color:var(--signal)]" : "bg-white/15"}`}
                      aria-hidden
                    />
                    <span className="min-w-0 flex-1 truncate">{o.label}</span>
                    {o.hint && (
                      <span className="shrink-0 font-mono text-[11px] text-foreground/45">
                        {o.hint}
                      </span>
                    )}
                  </li>
                ))}
                {shown.length === 0 && (
                  <li className="px-3 py-3 text-[13px] text-foreground/45">No match.</li>
                )}
              </ul>
            </div>
          </Popover>
        )}
      </AnimatePresence>
    </div>
  );
}

// ── PhoneField ────────────────────────────────────────────────────────────────

const COUNTRY_OPTIONS: Option[] = COUNTRIES.map((c) => ({
  value: c.code,
  label: c.name,
  hint: `+${c.dial}`,
}));

/** A mobile number: a searchable country (dialling code) and the national number. */
export function PhoneField({
  label,
  country,
  number,
  onCountry,
  onNumber,
  hint,
}: {
  label: string;
  country: string;
  number: string;
  onCountry: (code: string) => void;
  onNumber: (number: string) => void;
  hint?: ReactNode;
}) {
  const id = useId();
  return (
    <div className="min-w-0">
      <label htmlFor={id} className={labelText}>
        {label}
      </label>
      <div className="flex gap-2">
        <div className="w-[112px] shrink-0">
          <SelectField
            ariaLabel="Country code"
            value={country}
            onChange={onCountry}
            options={COUNTRY_OPTIONS}
            placeholder="Code"
            searchable
            wide
            display={(o) => (
              <>
                <span className="font-mono text-[12px] text-foreground/50">{o.value}</span> {o.hint}
              </>
            )}
          />
        </div>
        <input
          id={id}
          type="tel"
          inputMode="tel"
          autoComplete="tel-national"
          placeholder="12-345 6789"
          value={number}
          onChange={(e) => onNumber(e.target.value)}
          className={control}
        />
      </div>
      <Hint>{hint}</Hint>
    </div>
  );
}

// ── DateField ─────────────────────────────────────────────────────────────────

const MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const WEEKDAYS = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const pad = (n: number) => String(n).padStart(2, "0");
/** Dates stay "YYYY-MM-DD" strings — no time zones, and they compare as text. */
const iso = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (v: string) => {
  const [y, m, d] = v.split("-").map(Number);
  return { y, m: m - 1, d };
};
const todayIso = () => {
  const t = new Date();
  return iso(t.getFullYear(), t.getMonth(), t.getDate());
};

/**
 * A labelled date picker with a themed calendar. With no date yet it opens on a grid of
 * years (a birth date is two taps away), then months, then days.
 */
export function DateField({
  label,
  hint,
  value,
  onChange,
  min = "1900-01-01",
  max = "2100-12-31",
  placeholder = "Choose a date",
}: {
  label: string;
  hint?: ReactNode;
  value: string;
  onChange: (value: string) => void;
  min?: string;
  max?: string;
  placeholder?: string;
}) {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const shown = value ? parse(value) : null;

  return (
    <div className="min-w-0">
      <span id={`${id}-label`} className={labelText}>
        {label}
      </span>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-labelledby={`${id}-label ${id}`}
        className={trigger}
      >
        <span id={id} className={shown ? "" : "text-foreground/30"}>
          {shown ? `${shown.d} ${MONTHS[shown.m]} ${shown.y}` : placeholder}
        </span>
        <svg
          viewBox="0 0 20 20"
          className="ml-auto h-4 w-4 shrink-0 text-foreground/45"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.5"
          strokeLinecap="round"
          aria-hidden
        >
          <rect x="3" y="4.5" width="14" height="12.5" rx="2.5" />
          <path d="M3 8.5h14M7 2.8v3.2M13 2.8v3.2" />
          <circle cx="13" cy="13" r="1.2" fill="currentColor" stroke="none" />
        </svg>
      </button>
      <Hint>{hint}</Hint>

      <AnimatePresence>
        {open && (
          <Popover anchor={button} onClose={() => setOpen(false)}>
            <Calendar
              value={value}
              min={min}
              max={max}
              onPick={(v) => {
                onChange(v);
                setOpen(false);
                button.current?.focus();
              }}
            />
          </Popover>
        )}
      </AnimatePresence>
    </div>
  );
}

function Calendar({
  value,
  min,
  max,
  onPick,
}: {
  value: string;
  min: string;
  max: string;
  onPick: (value: string) => void;
}) {
  const start = parse(value || (todayIso() < max ? todayIso() : max));
  const [view, setView] = useState<"days" | "months" | "years">(value ? "days" : "years");
  const [y, setY] = useState(start.y);
  const [m, setM] = useState(start.m);
  const lo = parse(min);
  const hi = parse(max);
  const today = todayIso();

  const pageStart = y - ((((y - 1900) % 12) + 12) % 12); // 12 years per page
  const step = (dir: 1 | -1) => {
    if (view === "years") return setY(y + dir * 12);
    if (view === "months") return setY(y + dir);
    const next = new Date(y, m + dir, 1);
    setY(next.getFullYear());
    setM(next.getMonth());
  };
  const canStep = (dir: 1 | -1) => {
    if (view === "years") return dir < 0 ? pageStart > lo.y : pageStart + 11 < hi.y;
    if (view === "months") return dir < 0 ? y > lo.y : y < hi.y;
    return dir < 0 ? iso(y, m, 1) > iso(lo.y, lo.m, 1) : iso(y, m, 1) < iso(hi.y, hi.m, 1);
  };

  const title =
    view === "years"
      ? `${pageStart} – ${pageStart + 11}`
      : view === "months"
        ? `${y}`
        : `${MONTHS[m]} ${y}`;
  const cell =
    "grid place-items-center rounded-xl text-[13.5px] transition-colors disabled:pointer-events-none disabled:opacity-25";
  const tone = (selected: boolean, current = false) =>
    selected
      ? "bg-[color:var(--signal)] font-semibold text-[color:var(--on-signal)]"
      : `text-foreground/80 hover:bg-white/[0.07] hover:text-foreground ${current ? "ring-1 ring-inset ring-[color:var(--brass)]/60" : ""}`;

  const first = new Date(y, m, 1).getDay();
  const days = new Date(y, m + 1, 0).getDate();
  const sel = value ? parse(value) : null;

  return (
    <div className="w-[296px] p-2" role="dialog" aria-label="Choose a date">
      <div className="mb-2 flex items-center gap-1">
        <button
          type="button"
          onClick={() => setView(view === "days" ? "months" : "years")}
          disabled={view === "years"}
          className="flex items-center gap-1.5 rounded-lg px-2 py-1.5 font-[family-name:var(--font-heading)] text-[15px] font-semibold tracking-tight hover:bg-white/[0.06] disabled:hover:bg-transparent"
        >
          {title}
          {view !== "years" && <Chevron />}
        </button>
        <span className="ml-auto flex">
          {([-1, 1] as const).map((dir) => (
            <button
              key={dir}
              type="button"
              onClick={() => step(dir)}
              disabled={!canStep(dir)}
              aria-label={dir < 0 ? "Previous" : "Next"}
              className="grid h-8 w-8 place-items-center rounded-lg text-foreground/60 hover:bg-white/[0.06] hover:text-foreground disabled:opacity-25"
            >
              <svg
                viewBox="0 0 16 16"
                className="h-3.5 w-3.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.7"
                aria-hidden
              >
                <path d={dir < 0 ? "M10 4l-4 4 4 4" : "M6 4l4 4-4 4"} />
              </svg>
            </button>
          ))}
        </span>
      </div>

      {view === "years" && (
        <div className="grid grid-cols-3 gap-1.5">
          {Array.from({ length: 12 }, (_, i) => pageStart + i).map((yr) => (
            <button
              key={yr}
              type="button"
              disabled={yr < lo.y || yr > hi.y}
              onClick={() => {
                setY(yr);
                setView("months");
              }}
              className={`${cell} h-12 ${tone(sel?.y === yr, String(yr) === today.slice(0, 4))}`}
            >
              {yr}
            </button>
          ))}
        </div>
      )}

      {view === "months" && (
        <div className="grid grid-cols-3 gap-1.5">
          {MONTHS.map((name, i) => (
            <button
              key={name}
              type="button"
              disabled={iso(y, i, 1) > max || iso(y, i, new Date(y, i + 1, 0).getDate()) < min}
              onClick={() => {
                setM(i);
                setView("days");
              }}
              className={`${cell} h-12 ${tone(sel?.y === y && sel.m === i)}`}
            >
              {name.slice(0, 3)}
            </button>
          ))}
        </div>
      )}

      {view === "days" && (
        <>
          <div className="grid grid-cols-7 pb-1">
            {WEEKDAYS.map((d) => (
              <span
                key={d}
                className="grid h-7 place-items-center font-mono text-[10px] uppercase tracking-[0.12em] text-foreground/35"
              >
                {d}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-7 gap-0.5">
            {Array.from({ length: first }, (_, i) => (
              <span key={`gap-${i}`} />
            ))}
            {Array.from({ length: days }, (_, i) => {
              const date = iso(y, m, i + 1);
              return (
                <button
                  key={date}
                  type="button"
                  disabled={date < min || date > max}
                  onClick={() => onPick(date)}
                  aria-label={`${i + 1} ${MONTHS[m]} ${y}`}
                  aria-pressed={date === value}
                  className={`${cell} h-9 ${tone(date === value, date === today)}`}
                >
                  {i + 1}
                </button>
              );
            })}
          </div>
        </>
      )}

      {value && (
        <div className="mt-2 flex justify-end border-t border-white/[0.06] pt-2">
          <button
            type="button"
            onClick={() => onPick("")}
            className="rounded-lg px-2.5 py-1.5 text-[12px] text-foreground/55 hover:bg-white/[0.06] hover:text-foreground"
          >
            Clear date
          </button>
        </div>
      )}
    </div>
  );
}
