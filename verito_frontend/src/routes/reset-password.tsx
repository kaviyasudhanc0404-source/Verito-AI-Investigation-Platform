import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, ArrowRight, KeyRound, Loader2, MailCheck, ShieldCheck } from "lucide-react";
import { VeritoWordmark } from "@/components/VeritoWordmark";
import { Field, PasswordField } from "@/components/Field";
import { authApi } from "@/lib/api";
import { clearToken } from "@/lib/auth-store";

/**
 * Forgot / reset password. Without a token it asks for the account email and sends a link;
 * the emailed link opens it as /reset-password#token=… (a fragment, so the token never
 * reaches a server log or a Referer header) to choose a new password.
 */
export const Route = createFileRoute("/reset-password")({
  validateSearch: (search: Record<string, unknown>): { email?: string } =>
    typeof search.email === "string" ? { email: search.email } : {},
  component: ResetPasswordPage,
  head: () => ({
    meta: [
      { title: "VERITO — Reset your password" },
      { name: "description", content: "Get a link to choose a new Verito password." },
      { name: "referrer", content: "no-referrer" },
    ],
  }),
});

type Step = "loading" | "request" | "sent" | "choose" | "done";

function ResetPasswordPage() {
  const search = Route.useSearch();
  const [step, setStep] = useState<Step>("loading");
  const [token, setTokenValue] = useState("");
  const [email, setEmail] = useState(search.email ?? "");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Take the token from the link once, then drop it from the address bar and history.
  useEffect(() => {
    const found = new URLSearchParams(window.location.hash.slice(1)).get("token");
    if (found) {
      setTokenValue(found);
      window.history.replaceState(null, "", window.location.pathname + window.location.search);
    }
    setStep(found ? "choose" : "request");
  }, []);

  const go = (next: Step) => {
    setError(null);
    setStep(next);
  };

  const run = async (action: () => Promise<void>) => {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const requestLink = (e: FormEvent) => {
    e.preventDefault();
    void run(async () => {
      await authApi.forgotPassword(email.trim());
      setStep("sent");
    });
  };

  const choosePassword = (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirm) return setError("Passwords do not match.");
    void run(async () => {
      await authApi.resetPassword(token, password);
      clearToken(); // every session was signed out, this one included
      setStep("done");
    });
  };

  const expired = error?.includes("expired") ?? false;

  return (
    <main className="relative flex min-h-[100svh] flex-col items-center px-4 pb-10 pt-4 sm:pt-6">
      <div className="flex w-full max-w-[440px] items-center justify-between">
        <Link to="/" aria-label="Verito home">
          <VeritoWordmark />
        </Link>
        <Link
          to="/auth"
          className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.03] px-3 py-1.5 text-[12px] text-foreground/65 transition hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Sign in
        </Link>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}
        className="float-panel relative my-auto w-full max-w-[440px] rounded-[28px] px-5 pb-7 pt-8 sm:px-8"
      >
        {step === "loading" ? (
          <div className="grid h-48 place-items-center text-foreground/40">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : (
          <>
            <Header step={step} />

            <AnimatePresence>
              {error && (
                <motion.div
                  initial={{ opacity: 0, height: 0 }}
                  animate={{ opacity: 1, height: "auto" }}
                  exit={{ opacity: 0, height: 0 }}
                  role="alert"
                  className="mt-5 rounded-xl border border-[color:var(--thread)]/40 bg-[color:var(--thread)]/10 px-4 py-2.5 text-sm text-[color:var(--thread-glow)]"
                >
                  {error}
                  {expired && (
                    <button
                      type="button"
                      onClick={() => go("request")}
                      className="mt-1 block font-medium text-foreground underline underline-offset-2"
                    >
                      Request a new link
                    </button>
                  )}
                </motion.div>
              )}
            </AnimatePresence>

            {step === "request" && (
              <form onSubmit={requestLink} className="mt-6 space-y-3">
                <Field
                  label="Account email"
                  type="email"
                  inputMode="email"
                  autoComplete="email"
                  autoCapitalize="none"
                  spellCheck={false}
                  enterKeyHint="send"
                  placeholder="you@agency.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  autoFocus={!email}
                  required
                />
                <Submit busy={busy} busyLabel="Sending…">
                  Email me a reset link
                </Submit>
              </form>
            )}

            {step === "sent" && (
              <div className="mt-6 space-y-4">
                <p className="rounded-xl border border-white/[0.08] bg-white/[0.03] px-4 py-3 text-[13.5px] leading-relaxed text-foreground/65">
                  If <b className="break-all font-medium text-foreground">{email.trim()}</b> has a
                  Verito account, a link is on its way. It works once and expires in 30 minutes. Not
                  there in a few minutes? Check spam or promotions.
                </p>
                <button
                  type="button"
                  onClick={() => go("request")}
                  className="btn-ghost w-full !py-3.5"
                >
                  Use a different email or send again
                </button>
              </div>
            )}

            {step === "choose" && (
              <form onSubmit={choosePassword} className="mt-6 space-y-3">
                <PasswordField
                  label="New password"
                  autoComplete="new-password"
                  enterKeyHint="next"
                  placeholder="••••••••"
                  hint="At least 8 characters."
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoFocus
                  required
                />
                <PasswordField
                  label="Confirm new password"
                  autoComplete="new-password"
                  enterKeyHint="go"
                  placeholder="••••••••"
                  value={confirm}
                  onChange={(e) => setConfirm(e.target.value)}
                  required
                />
                <Submit busy={busy} busyLabel="Saving…">
                  Set new password
                </Submit>
              </form>
            )}

            {step === "done" && (
              <div className="mt-6">
                <Link to="/auth" className="btn-primary group w-full !py-3.5">
                  Sign in
                  <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
                </Link>
              </div>
            )}
          </>
        )}
      </motion.div>

      <p className="mt-6 text-center text-xs text-foreground/40">
        Remembered it?{" "}
        <Link to="/auth" className="underline underline-offset-2 hover:text-foreground">
          Back to sign in
        </Link>
      </p>
    </main>
  );
}

const HEADERS: Record<Exclude<Step, "loading">, [ReactNode, string, string, string]> = {
  request: [
    <KeyRound key="i" className="h-6 w-6" />,
    "Account recovery",
    "Forgot your password?",
    "Enter the email you sign in with and we will send you a link to choose a new one.",
  ],
  sent: [
    <MailCheck key="i" className="h-6 w-6" />,
    "Link sent",
    "Check your inbox.",
    "Open the email from Verito and follow the link on this device or any other.",
  ],
  choose: [
    <KeyRound key="i" className="h-6 w-6" />,
    "Account recovery",
    "Choose a new password.",
    "Pick one you do not use anywhere else. Every device signed in to your account will be signed out.",
  ],
  done: [
    <ShieldCheck key="i" className="h-6 w-6" />,
    "All set",
    "Password updated.",
    "We have emailed you a confirmation. Sign in with your new password to continue.",
  ],
};

function Header({ step }: { step: Exclude<Step, "loading"> }) {
  const [icon, eyebrow, title, text] = HEADERS[step];
  return (
    <>
      <div className="flex items-center gap-3 sm:gap-4">
        <div
          className={`grid h-12 w-12 shrink-0 place-items-center rounded-2xl border border-white/10 bg-white/[0.03] sm:h-14 sm:w-14 ${
            step === "done" ? "text-[color:var(--clear)]" : "text-[color:var(--signal)]"
          }`}
        >
          {icon}
        </div>
        <div>
          <div className="eyebrow">{eyebrow}</div>
          <h1 className="headline mt-1 text-[clamp(1.5rem,6.6vw,2rem)]">{title}</h1>
        </div>
      </div>
      <p className="mt-4 text-sm leading-relaxed text-foreground/55">{text}</p>
    </>
  );
}

function Submit({
  busy,
  busyLabel,
  children,
}: {
  busy: boolean;
  busyLabel: string;
  children: ReactNode;
}) {
  return (
    <button type="submit" disabled={busy} className="btn-primary group !mt-6 w-full !py-3.5">
      {busy ? busyLabel : children}
      {busy ? (
        <Loader2 className="h-4 w-4 animate-spin" />
      ) : (
        <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
      )}
    </button>
  );
}
