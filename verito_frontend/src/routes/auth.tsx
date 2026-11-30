import { createFileRoute, Link, redirect, useNavigate } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { motion, AnimatePresence } from "framer-motion";
import { ArrowRight } from "lucide-react";
import { Glyph } from "@/components/brand/Glyph";
import { HeroBoard } from "@/components/HeroBoard";
import { VeritoWordmark } from "@/components/VeritoWordmark";
import { authApi, healthApi, type TokenResponse } from "@/lib/api";
import { isAuthenticated, setToken, setUser } from "@/lib/auth-store";
import { signInWithGoogle } from "@/lib/firebase";
import { AGENTS } from "@/lib/investigation";

export const Route = createFileRoute("/auth")({
  beforeLoad: () => {
    if (isAuthenticated()) {
      throw redirect({ to: "/app" });
    }
  },
  component: AuthPage,
  head: () => ({
    meta: [
      { title: "VERITO — Sign in" },
      {
        name: "description",
        content: "Sign in or create an account to enter the VERITO investigation workspace.",
      },
    ],
  }),
});

function AuthPage() {
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const navigate = useNavigate();
  // Wake the API while the user types, so sign-in does not wait for a cold start.
  useEffect(() => {
    void healthApi.ping();
  }, []);

  const saveAndNavigate = (tokenRes: TokenResponse) => {
    setToken(tokenRes.access_token);
    setUser({ user_id: tokenRes.user_id, name: tokenRes.name, email: tokenRes.email });
    navigate({ to: "/app" });
  };

  const switchMode = (next: "login" | "signup") => {
    setMode(next);
    setError(null);
  };

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (mode === "signup") {
      if (!name.trim()) {
        setError("Please enter your name.");
        return;
      }
      if (password.length < 8) {
        setError("Password must be at least 8 characters.");
        return;
      }
      if (password !== confirmPassword) {
        setError("Passwords do not match.");
        return;
      }
    }

    setLoading(true);
    try {
      const res =
        mode === "signup"
          ? await authApi.signup(name.trim(), email.trim(), password)
          : await authApi.login(email.trim(), password);
      saveAndNavigate(res);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Authentication failed.");
    } finally {
      setLoading(false);
    }
  };

  const onGoogleLogin = async () => {
    setError(null);
    setLoading(true);
    try {
      const idToken = await signInWithGoogle();
      saveAndNavigate(await authApi.googleLogin(idToken));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Google login failed.");
    } finally {
      setLoading(false);
    }
  };

  const reveal = {
    initial: { opacity: 0, height: 0 },
    animate: { opacity: 1, height: "auto" },
    exit: { opacity: 0, height: 0 },
  };

  return (
    <div className="relative grid min-h-[100svh] w-full lg:grid-cols-[1.1fr_1fr]">
      {/* Left: the case board */}
      <aside className="relative hidden flex-col justify-between gap-10 overflow-hidden border-r border-white/[0.06] p-10 lg:flex xl:p-14">
        <div className="grid-bg pointer-events-none absolute inset-0" aria-hidden />
        <Link to="/" className="relative w-fit" aria-label="Verito home">
          <VeritoWordmark />
        </Link>
        <div className="relative mx-auto w-full max-w-xl">
          <HeroBoard compact />
        </div>
        <figure className="relative max-w-lg">
          <blockquote className="headline text-[34px] leading-[1.1] text-foreground/90">
            “Every file tells part of the story. <em className="signal-text">Verito</em> finds where
            the parts disagree.”
          </blockquote>
          <figcaption className="mt-4 font-mono text-[10.5px] tracking-[0.24em] text-foreground/40">
            {AGENTS.length} AGENTS · CITED FINDINGS · SHA-256 CUSTODY
          </figcaption>
        </figure>
      </aside>

      {/* Right: access card */}
      <main className="relative flex items-center justify-center px-4 py-24 lg:py-12">
        <Link to="/" className="absolute left-5 top-5 lg:hidden" aria-label="Verito home">
          <VeritoWordmark />
        </Link>

        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.6, ease: [0.2, 0.7, 0.2, 1] }}
          className="w-full max-w-[420px]"
        >
          <div className="flex items-center gap-4">
            <div className="relative grid h-14 w-14 shrink-0 place-items-center overflow-hidden rounded-2xl border border-white/10 bg-white/[0.03] text-[color:var(--signal)]">
              <Glyph name="fingerprint" className="h-8 w-8" />
              <span className="absolute inset-x-0 top-0 h-px animate-scan-y bg-[color:var(--signal)] shadow-[0_0_8px_var(--signal)]" />
            </div>
            <div>
              <div className="eyebrow">{mode === "login" ? "Access card" : "New investigator"}</div>
              <h1 className="headline mt-1 text-4xl">
                {mode === "login" ? "Resume the case." : "Open your file."}
              </h1>
            </div>
          </div>
          <p className="mt-4 text-sm text-foreground/55">
            {mode === "login"
              ? "Sign in to return to your investigations."
              : "Create an account to start connecting clues."}
          </p>

          {/* Mode switch */}
          <div className="mt-8 grid grid-cols-2 rounded-full border border-white/10 bg-white/[0.03] p-1 text-sm">
            {(["login", "signup"] as const).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => switchMode(m)}
                className={`relative rounded-full px-4 py-2 font-medium transition ${
                  mode === m
                    ? "text-[color:var(--on-signal)]"
                    : "text-foreground/60 hover:text-foreground"
                }`}
              >
                {mode === m && (
                  <motion.span
                    layoutId="auth-pill"
                    className="absolute inset-0 rounded-full bg-[color:var(--signal)]"
                    transition={{ type: "spring", stiffness: 400, damping: 32 }}
                  />
                )}
                <span className="relative">{m === "login" ? "Sign in" : "Sign up"}</span>
              </button>
            ))}
          </div>

          <AnimatePresence>
            {error && (
              <motion.div
                {...reveal}
                role="alert"
                className="mt-4 rounded-xl border border-[color:var(--thread)]/40 bg-[color:var(--thread)]/10 px-4 py-2.5 text-sm text-[color:var(--thread-glow)]"
              >
                {error}
              </motion.div>
            )}
          </AnimatePresence>

          <form onSubmit={onSubmit} className="mt-6 space-y-3">
            <AnimatePresence initial={false}>
              {mode === "signup" && (
                <motion.div key="name" {...reveal}>
                  <Field
                    label="Full name"
                    type="text"
                    autoComplete="name"
                    placeholder="Your name"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    required
                  />
                </motion.div>
              )}
            </AnimatePresence>

            <Field
              label="Email"
              type="email"
              autoComplete="email"
              placeholder="you@agency.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
            />
            <Field
              label="Password"
              type="password"
              autoComplete={mode === "login" ? "current-password" : "new-password"}
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />

            <AnimatePresence initial={false}>
              {mode === "signup" && (
                <motion.div key="confirm" {...reveal}>
                  <Field
                    label="Confirm password"
                    type="password"
                    autoComplete="new-password"
                    placeholder="••••••••"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    required
                  />
                </motion.div>
              )}
            </AnimatePresence>

            <button
              type="submit"
              disabled={loading}
              className="btn-primary group !mt-6 w-full !py-3.5"
            >
              {loading ? "Verifying…" : mode === "login" ? "Enter the workspace" : "Create account"}
              <ArrowRight className="h-4 w-4 transition group-hover:translate-x-0.5" />
            </button>

            <div className="flex items-center gap-3 py-2 font-mono text-[10px] tracking-[0.3em] text-foreground/35">
              <span className="h-px flex-1 bg-white/10" />
              OR
              <span className="h-px flex-1 bg-white/10" />
            </div>

            <button
              type="button"
              onClick={onGoogleLogin}
              disabled={loading}
              className="btn-ghost w-full !py-3.5"
            >
              <svg className="h-4 w-4" viewBox="0 0 48 48" aria-hidden>
                <path
                  fill="#EA4335"
                  d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                />
                <path
                  fill="#4285F4"
                  d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                />
                <path
                  fill="#FBBC05"
                  d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                />
                <path
                  fill="#34A853"
                  d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                />
              </svg>
              Continue with Google
            </button>
          </form>

          <p className="mt-8 text-center text-sm text-foreground/50">
            {mode === "login" ? "New to Verito?" : "Already have an account?"}
            <button
              type="button"
              onClick={() => switchMode(mode === "login" ? "signup" : "login")}
              className="ml-1.5 font-medium text-[color:var(--signal)] hover:underline"
            >
              {mode === "login" ? "Create an account" : "Sign in"}
            </button>
          </p>
        </motion.div>
      </main>
    </div>
  );
}

function Field({
  label,
  ...rest
}: React.InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 block font-mono text-[10px] uppercase tracking-[0.24em] text-foreground/45">
        {label}
      </span>
      <input
        {...rest}
        className="w-full rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-[15px] text-foreground transition placeholder:text-foreground/30 focus:border-[color:var(--signal)]/60 focus:bg-white/[0.05] focus:outline-none"
      />
    </label>
  );
}
