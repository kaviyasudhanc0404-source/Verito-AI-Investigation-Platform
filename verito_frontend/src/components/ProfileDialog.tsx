import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Link } from "@tanstack/react-router";
import {
  BellRing,
  Briefcase,
  CalendarDays,
  ChevronRight,
  KeyRound,
  Mail,
  Pencil,
  Phone,
  Trash2,
  UserRound,
  X,
} from "lucide-react";
import { CaseLoader } from "./CaseLoader";
import { DateField, Field, PasswordField, PhoneField, SelectField } from "./Field";
import { authApi, USER_ROLES, type ProfileUpdate, type UserResponse } from "@/lib/api";
import { clearToken, setUser, type StoredUser } from "@/lib/auth-store";
import { countryByCode, joinPhone, splitPhone } from "@/lib/countries";
import { messageOf, toast } from "@/lib/toast";
import { initialsOf } from "@/lib/utils";

/** Latest birth date allowed (13 years ago) — the backend checks the same. */
const maxBirthDate = () => {
  const d = new Date();
  d.setFullYear(d.getFullYear() - 13);
  return d.toISOString().slice(0, 10);
};

/** The visitor's country from the browser language ("en-MY" → "MY"), as the default dialling code. */
const browserCountry = () => {
  const region = navigator.language?.split("-")[1];
  return countryByCode(region)?.code ?? "";
};

const longDate = (iso: string) => {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
};

/** A profile section that saves changes to the account. */
type EditorProps = { profile: UserResponse; onSaved: (u: UserResponse) => void };

type Details = {
  name: string;
  email: string;
  date_of_birth: string;
  phone_country: string;
  phone: string; // national part only
  role: string;
};

const detailsOf = (u: UserResponse): Details => {
  const { country, number } = splitPhone(u.phone, u.phone_country);
  return {
    name: u.name,
    email: u.email,
    date_of_birth: u.date_of_birth ?? "",
    phone_country: country?.code ?? browserCountry(),
    phone: number,
    role: u.role ?? "",
  };
};

/**
 * The user's identity file. It opens read-only; "Edit profile" makes the particulars editable
 * until they are saved or cancelled. Passwords live in their own section: "Change password"
 * asks for the current password first and only then offers a new one; an account made with
 * Google sign-in sees "Set a password" instead.
 */
export function ProfileDialog({
  onClose,
  onSave,
}: {
  onClose: () => void;
  onSave: (updated: StoredUser) => void;
}) {
  const [profile, setProfile] = useState<UserResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    authApi
      .me()
      .then(setProfile)
      .catch((err) => setLoadError(messageOf(err, "Your profile could not be loaded.")));
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const saved = (u: UserResponse) => {
    setProfile(u);
    const stored: StoredUser = { user_id: u.user_id, name: u.name, email: u.email };
    setUser(stored);
    onSave(stored);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/70 p-0 backdrop-blur-md sm:items-center sm:p-6"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
      role="dialog"
      aria-modal="true"
      aria-labelledby="profile-title"
    >
      <motion.div
        initial={{ opacity: 0, y: 40 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ type: "spring", stiffness: 300, damping: 30 }}
        className="float-panel relative flex max-h-[92svh] w-full max-w-xl flex-col overflow-hidden rounded-t-[28px] sm:max-h-[94svh] sm:rounded-[28px]"
      >
        {/* phones: a grab handle, as on any bottom sheet */}
        <span
          className="absolute left-1/2 top-2 h-1 w-10 -translate-x-1/2 rounded-full bg-white/15 sm:hidden"
          aria-hidden
        />
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="absolute right-3 top-4 z-10 grid h-10 w-10 place-items-center rounded-full text-foreground/50 transition hover:bg-white/[0.06] hover:text-foreground sm:right-4 sm:top-5 sm:h-9 sm:w-9"
        >
          <X className="h-[18px] w-[18px] sm:h-4 sm:w-4" />
        </button>
        {/* the header scrolls with the content, so a form has the whole sheet on a phone */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain sidebar-scrollbar">
          <header className="relative flex flex-col items-center gap-3 border-b border-white/[0.07] px-5 pb-5 pt-8 text-center sm:flex-row sm:gap-4 sm:py-5 sm:pl-6 sm:pr-16 sm:text-left">
            <span
              className="pointer-events-none absolute -top-16 left-1/2 h-40 w-64 -translate-x-1/2 rounded-full bg-[color:var(--signal)]/15 blur-3xl sm:hidden"
              aria-hidden
            />
            <div className="relative grid h-16 w-16 shrink-0 place-items-center rounded-[20px] bg-gradient-to-br from-[color:var(--signal)] to-[color:var(--brass)] font-[family-name:var(--font-heading)] text-xl font-bold text-[color:var(--on-signal)] shadow-[0_12px_30px_-12px_var(--signal)] sm:h-14 sm:w-14 sm:rounded-2xl sm:text-lg">
              {initialsOf(profile?.name)}
            </div>
            <div className="relative w-full min-w-0 sm:flex-1">
              <div className="eyebrow">Identity file</div>
              <h2
                id="profile-title"
                className="mt-2 truncate font-[family-name:var(--font-heading)] text-xl font-semibold tracking-tight"
              >
                {profile?.name ?? "Your profile"}
              </h2>
              {profile && (
                <p className="mt-0.5 truncate text-[12.5px] text-foreground/50">
                  {[profile.role, profile.email].filter(Boolean).join(" · ")}
                </p>
              )}
            </div>
          </header>
          {!profile ? (
            <div className="grid place-items-center px-6 py-16">
              {loadError ? (
                <p className="text-sm text-[color:var(--thread-glow)]">{loadError}</p>
              ) : (
                <CaseLoader label="Pulling your file" />
              )}
            </div>
          ) : (
            <div className="space-y-6 px-4 pb-[max(1.5rem,env(safe-area-inset-bottom))] pt-5 sm:space-y-7 sm:px-6 sm:py-6">
              <Particulars profile={profile} onSaved={saved} />
              <Password profile={profile} onSaved={saved} />
              <Notifications profile={profile} onSaved={saved} />
              <DeleteAccount profile={profile} />
            </div>
          )}
        </div>
      </motion.div>
    </div>,
    document.body,
  );
}

// ── Particulars: read-only until "Edit profile" ──────────────────────────────

function Particulars({ profile, onSaved }: EditorProps) {
  const [form, setForm] = useState<Details | null>(null); // null = viewing
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const set = (key: keyof Details) => (value: string) =>
    setForm((f) => (f ? { ...f, [key]: value } : f));

  const view = detailsOf(profile);
  const country = countryByCode(view.phone_country);
  const phone = joinPhone(countryByCode(profile.phone_country) ?? country, view.phone);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (!form) return;
    setError(null);
    if (!form.name.trim()) return setError("Name cannot be empty.");
    if (form.phone.trim() && !form.phone_country) return setError("Choose the country code.");

    const update: ProfileUpdate = {};
    if (form.name.trim() !== view.name) update.name = form.name.trim();
    if (form.email.trim() !== view.email) update.email = form.email.trim();
    if (form.date_of_birth !== view.date_of_birth)
      update.date_of_birth = form.date_of_birth || null;
    const nextPhone = joinPhone(countryByCode(form.phone_country), form.phone);
    // the country only matters with a number (an empty number has no country to save)
    if (
      nextPhone !== (profile.phone ?? "") ||
      (nextPhone && form.phone_country !== (profile.phone_country ?? ""))
    ) {
      update.phone = nextPhone || null;
      update.phone_country = nextPhone ? form.phone_country : null;
    }
    if (form.role !== view.role) update.role = (form.role || null) as ProfileUpdate["role"];
    if (!Object.keys(update).length) return setForm(null);

    setSaving(true);
    try {
      onSaved(await authApi.updateProfile(update));
      setForm(null);
      toast.success("Profile updated.");
    } catch (err) {
      setError(messageOf(err, "Your profile could not be saved."));
    } finally {
      setSaving(false);
    }
  };

  const cancel = () => {
    setForm(null);
    setError(null);
  };

  return (
    <Section
      title="Particulars"
      action={
        !form && (
          <button type="button" onClick={() => setForm(detailsOf(profile))} className={ROW_BUTTON}>
            <Pencil className="h-3.5 w-3.5" /> Edit
          </button>
        )
      }
    >
      {!form ? (
        <dl className={`${GROUP} divide-y divide-white/[0.06]`}>
          <Readout icon={<UserRound />} label="Full name" value={profile.name} />
          <Readout icon={<Mail />} label="Email" value={profile.email} />
          <Readout
            icon={<CalendarDays />}
            label="Date of birth"
            value={profile.date_of_birth ? longDate(profile.date_of_birth) : ""}
          />
          <Readout
            icon={<Phone />}
            label="Mobile number"
            value={phone ? `${phone}${country ? ` · ${country.name}` : ""}` : ""}
          />
          <Readout icon={<Briefcase />} label="Role" value={profile.role ?? ""} />
        </dl>
      ) : (
        <form onSubmit={save} className={`${GROUP} space-y-4 p-4`}>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field
              label="Full name"
              autoComplete="name"
              value={form.name}
              onChange={(e) => set("name")(e.target.value)}
              required
              autoFocus
            />
            <Field
              label="Email"
              type="email"
              autoComplete="email"
              value={form.email}
              onChange={(e) => set("email")(e.target.value)}
              required
            />
            <DateField
              label="Date of birth"
              max={maxBirthDate()}
              min="1900-01-01"
              placeholder="Choose your birth date"
              value={form.date_of_birth}
              onChange={set("date_of_birth")}
            />
            <SelectField
              label="Role"
              placeholder="Choose your role…"
              options={USER_ROLES}
              value={form.role}
              onChange={set("role")}
            />
          </div>
          <PhoneField
            label="Mobile number"
            country={form.phone_country}
            number={form.phone}
            onCountry={set("phone_country")}
            onNumber={set("phone")}
            hint="Choose the country, then the number without the leading 0."
          />
          <Problem text={error} />
          <Actions onCancel={cancel} busy={saving} submit="Save changes" busyText="Saving…" />
        </form>
      )}
    </Section>
  );
}

// ── Password: set, or change after confirming the current one ─────────────────

function Password({ profile, onSaved }: EditorProps) {
  const hasPassword = profile.has_password !== false;
  // idle → (change) verify → new;  idle → (set) new
  const [step, setStep] = useState<"idle" | "verify" | "new">("idle");
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reset = () => {
    setStep("idle");
    setCurrent("");
    setNext("");
    setAgain("");
    setError(null);
  };

  const verify = async (e: FormEvent) => {
    e.preventDefault();
    if (!current) return;
    setBusy(true);
    setError(null);
    try {
      await authApi.verifyPassword(current);
      setStep("new");
    } catch (err) {
      setError(messageOf(err, "Current password is incorrect."));
    } finally {
      setBusy(false);
    }
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (next.length < 8) return setError("The new password must be at least 8 characters.");
    if (next !== again) return setError("The two passwords do not match.");
    setBusy(true);
    try {
      onSaved(
        await authApi.updateProfile({
          new_password: next,
          ...(hasPassword ? { current_password: current } : {}),
        }),
      );
      toast.success(
        hasPassword
          ? "Password changed."
          : "Password set — you can now sign in with your email too.",
      );
      reset();
    } catch (err) {
      setError(messageOf(err, "The password could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Sign-in & security">
      <div className={GROUP}>
        <SettingRow
          icon={<KeyRound />}
          title="Password"
          note={
            step === "idle"
              ? hasPassword
                ? "Your password is set."
                : "You sign in with Google. Add a password to sign in with your email too."
              : step === "verify"
                ? "First, confirm your current password."
                : hasPassword
                  ? "Verified. Choose your new password."
                  : "Choose a password of at least 8 characters."
          }
          action={
            step === "idle" && (
              <button
                type="button"
                onClick={() => setStep(hasPassword ? "verify" : "new")}
                className={ROW_BUTTON}
              >
                {hasPassword ? "Change" : "Set"}
                <ChevronRight className="-mr-1 h-3.5 w-3.5" />
              </button>
            )
          }
        />
        <AnimatePresence mode="wait" initial={false}>
          {step !== "idle" && (
            <motion.form
              key={step}
              initial={{ opacity: 0, y: -6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18 }}
              onSubmit={step === "verify" ? verify : save}
              className="space-y-4 border-t border-white/[0.06] p-4"
            >
              {step === "verify" ? (
                <PasswordField
                  label="Current password"
                  autoComplete="current-password"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                  autoFocus
                  required
                />
              ) : (
                <>
                  {hasPassword && (
                    <span
                      className="stamp text-[10px] text-[color:var(--clear)] mix-blend-normal"
                      style={{ ["--rot" as string]: "-3deg" }}
                    >
                      Identity verified
                    </span>
                  )}
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <PasswordField
                      label="New password"
                      autoComplete="new-password"
                      placeholder="At least 8 characters"
                      value={next}
                      onChange={(e) => setNext(e.target.value)}
                      autoFocus
                      required
                    />
                    <PasswordField
                      label="Re-enter new password"
                      autoComplete="new-password"
                      value={again}
                      onChange={(e) => setAgain(e.target.value)}
                      required
                    />
                  </div>
                </>
              )}
              <Problem text={error} />
              <Actions
                onCancel={reset}
                busy={busy}
                submit={
                  step === "verify" ? "Continue" : hasPassword ? "Update password" : "Set password"
                }
                busyText={step === "verify" ? "Checking…" : "Saving…"}
              />
            </motion.form>
          )}
        </AnimatePresence>
      </div>
    </Section>
  );
}

// ── Notifications: the optional report-ready email ───────────────────────────

function Notifications({ profile, onSaved }: EditorProps) {
  const on = profile.email_reports !== false;
  const [busy, setBusy] = useState(false);

  const toggle = async () => {
    setBusy(true);
    try {
      onSaved(await authApi.updateProfile({ email_reports: !on }));
      toast.success(on ? "Report emails turned off." : "Report emails turned on.");
    } catch (err) {
      toast.error(messageOf(err, "The setting could not be saved."));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Section title="Notifications">
      <div className={GROUP}>
        <SettingRow
          icon={<BellRing />}
          title="Email me when a report is ready"
          note="Account and security emails are always sent."
          action={
            <button
              type="button"
              role="switch"
              aria-checked={on}
              aria-label="Email me when a report is ready"
              onClick={toggle}
              disabled={busy}
              className={`relative h-7 w-12 shrink-0 rounded-full border transition-colors disabled:opacity-60 ${
                on
                  ? "border-transparent bg-[color:var(--signal)]"
                  : "border-white/12 bg-white/[0.06]"
              }`}
            >
              <span
                className={`absolute left-[3px] top-1/2 h-5 w-5 -translate-y-1/2 rounded-full shadow-[0_2px_6px_oklch(0_0_0/0.4)] transition-transform duration-200 ${
                  on ? "translate-x-5 bg-[color:var(--on-signal)]" : "bg-foreground/70"
                }`}
              />
            </button>
          }
        />
      </div>
    </Section>
  );
}

// ── Delete account: everything, permanently ──────────────────────────────────

const DELETED = [
  "Every case, its evidence files and its search index",
  "Reports, Ask Verito conversations, activity logs and shared links",
  "Your profile and sign-in",
];

function DeleteAccount({ profile }: { profile: UserResponse }) {
  const hasPassword = profile.has_password !== false;
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const matches = confirm.trim().toLowerCase() === profile.email.toLowerCase();

  const close = () => {
    setOpen(false);
    setConfirm("");
    setPassword("");
    setError(null);
  };

  const remove = async (e: FormEvent) => {
    e.preventDefault();
    if (!matches) return setError("Type your email address exactly as shown to confirm.");
    setBusy(true);
    setError(null);
    try {
      await authApi.deleteAccount(confirm.trim(), hasPassword ? password : undefined);
      clearToken();
      toast.success("Your account and all its data have been deleted.");
      window.setTimeout(() => window.location.assign("/"), 1200);
    } catch (err) {
      setError(messageOf(err, "Your account could not be deleted. Please try again."));
      setBusy(false);
    }
  };

  return (
    <Section title="Danger zone">
      <div className={`${GROUP} !border-[color:var(--thread)]/25 !bg-[color:var(--thread)]/[0.04]`}>
        <SettingRow
          danger
          icon={<Trash2 />}
          title="Delete account"
          note={
            open ? "This cannot be undone." : "Removes your account and everything stored for it."
          }
          action={
            !open && (
              <button
                type="button"
                onClick={() => setOpen(true)}
                className={`${ROW_BUTTON} !border-[color:var(--thread)]/45 !text-[color:var(--thread-glow)] hover:!bg-[color:var(--thread)]/10`}
              >
                Delete
                <ChevronRight className="-mr-1 h-3.5 w-3.5" />
              </button>
            )
          }
        />
        {open && (
          <form
            onSubmit={remove}
            className="space-y-4 border-t border-[color:var(--thread)]/20 p-4"
          >
            <div>
              <p className="text-[13px] font-medium text-foreground/85">
                This permanently deletes:
              </p>
              <ul className="mt-1.5 space-y-1 text-[13px] text-foreground/60">
                {DELETED.map((item) => (
                  <li key={item} className="flex gap-2">
                    <span className="mt-[9px] h-px w-2.5 shrink-0 bg-[color:var(--thread-glow)]" />
                    {item}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[12px] text-foreground/45">
                Download any reports you want to keep first.{" "}
                <Link to="/privacy" className="underline underline-offset-2 hover:text-foreground">
                  How we handle your data
                </Link>
              </p>
            </div>
            <Field
              label="Type your email to confirm"
              placeholder={profile.email}
              autoComplete="off"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoFocus
              required
            />
            {hasPassword && (
              <PasswordField
                label="Password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            )}
            <Problem text={error} />
            <Actions
              onCancel={close}
              busy={busy}
              submit="Delete everything permanently"
              busyText="Deleting…"
              danger
            />
          </form>
        )}
      </div>
    </Section>
  );
}

// ── Shared pieces ────────────────────────────────────────────────────────────

/** A card of settings rows, as in a phone's settings app. */
const GROUP = "overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.025]";
const ROW_BUTTON =
  "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1.5 text-xs font-medium text-foreground/85 transition hover:bg-white/[0.09] active:scale-95 max-sm:min-h-9";

function Section({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <section className="space-y-2.5">
      <div className="flex min-h-9 items-center justify-between gap-3 px-1">
        <h3 className="font-mono text-[10.5px] uppercase tracking-[0.24em] text-[color:var(--brass)]">
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function IconTile({ children, danger = false }: { children: ReactNode; danger?: boolean }) {
  return (
    <span
      className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl [&>svg]:h-4 [&>svg]:w-4 ${
        danger
          ? "bg-[color:var(--thread)]/12 text-[color:var(--thread-glow)]"
          : "bg-white/[0.05] text-foreground/55"
      }`}
    >
      {children}
    </span>
  );
}

function SettingRow({
  icon,
  title,
  note,
  action,
  danger = false,
}: {
  icon: ReactNode;
  title: string;
  note: string;
  action?: ReactNode;
  danger?: boolean;
}) {
  return (
    <div className="flex items-center gap-3 p-3.5 sm:px-4">
      <IconTile danger={danger}>{icon}</IconTile>
      <div className="min-w-0 flex-1">
        <p
          className={`text-[14px] font-medium leading-snug ${danger ? "text-[color:var(--thread-glow)]" : "text-foreground"}`}
        >
          {title}
        </p>
        <p className="mt-0.5 text-[12px] leading-snug text-foreground/50">{note}</p>
      </div>
      {action}
    </div>
  );
}

function Readout({ icon, label, value }: { icon: ReactNode; label: string; value: string }) {
  return (
    <div className="flex min-w-0 items-center gap-3 px-3.5 py-3 sm:px-4">
      <IconTile>{icon}</IconTile>
      <div className="min-w-0 flex-1">
        <dt className="text-[11.5px] text-foreground/45">{label}</dt>
        <dd
          className={`mt-0.5 truncate text-[14.5px] ${value ? "text-foreground" : "text-foreground/35"}`}
          title={value || undefined}
        >
          {value || "Not set"}
        </dd>
      </div>
    </div>
  );
}

function Problem({ text }: { text: string | null }) {
  return text ? (
    <p
      role="alert"
      className="rounded-xl border border-[color:var(--thread)]/40 bg-[color:var(--thread)]/10 px-4 py-3 text-sm text-[color:var(--thread-glow)]"
    >
      {text}
    </p>
  ) : null;
}

function Actions({
  onCancel,
  busy,
  submit,
  busyText,
  danger = false,
}: {
  onCancel: () => void;
  busy: boolean;
  submit: string;
  busyText: string;
  /** A destructive action: red instead of the primary style. */
  danger?: boolean;
}) {
  return (
    <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:flex-wrap sm:items-center sm:justify-end max-sm:[&>button]:w-full">
      <button type="button" onClick={onCancel} disabled={busy} className="btn-ghost">
        Cancel
      </button>
      <button
        type="submit"
        disabled={busy}
        className={
          danger
            ? "rounded-full bg-[color:var(--thread)] px-5 py-3 text-sm font-semibold text-white transition hover:bg-[color:var(--thread-glow)] disabled:opacity-50"
            : "btn-primary"
        }
      >
        {busy ? busyText : submit}
      </button>
    </div>
  );
}
