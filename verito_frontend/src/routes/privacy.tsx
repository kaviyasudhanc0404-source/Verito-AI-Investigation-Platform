import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { HomeLogo } from "@/components/VeritoWordmark";

export const Route = createFileRoute("/privacy")({
  head: () => ({
    meta: [
      { title: "Privacy — VERITO" },
      {
        name: "description",
        content: "What Verito stores, where, for how long, and how to delete it.",
      },
    ],
  }),
  component: Privacy,
});

const CONTACT = (import.meta.env.VITE_CONTACT_EMAIL as string | undefined)?.trim();

const SECTIONS: { title: string; body: ReactNode }[] = [
  {
    title: "What Verito stores",
    body: (
      <ul>
        <li>
          <b>Your account:</b> name, email, and your password only as a one-way hash. Optionally
          your date of birth, mobile number and role. If you sign in with Google, its account
          identifier.
        </li>
        <li>
          <b>Your cases:</b> the brief, the evidence files you upload, the text read from them, the
          reports, Ask Verito conversations, the activity log and any read-only links you create.
        </li>
        <li>
          <b>Usage:</b> how many investigations and questions you used and the AI tokens spent (kept
          for two days, for the daily limits), and failed sign-in attempts (kept two days, to stop
          password guessing).
        </li>
      </ul>
    ),
  },
  {
    title: "Where it is kept and who processes it",
    body: (
      <ul>
        <li>
          Records in MongoDB Atlas; evidence files in a private Backblaze B2 bucket; the search
          index in Qdrant Cloud. The app runs on FastAPI Cloud and Vercel.
        </li>
        <li>
          To analyse a case, text and images from its evidence are sent to Groq (the language model)
          and Google Gemini (reading images and building the search index). They are used to answer
          for you, never sold or used for advertising.
        </li>
        <li>Google sign-in is handled by Firebase Authentication.</li>
        <li>
          Account emails (welcome, password reset and changes, account deletion, report ready) are
          sent through Brevo, which receives your name and email address for that purpose only.
        </li>
        <li>
          Crash reports, when enabled, go to Sentry. They describe the error, not your files or
          reports.
        </li>
      </ul>
    ),
  },
  {
    title: "Who can see it",
    body: (
      <p>
        Only you. A read-only link shows one report to whoever has the link until it expires or you
        revoke it. Every case is sealed to its owner, and Ask Verito answers from one case at a
        time.
      </p>
    ),
  },
  {
    title: "How long it is kept",
    body: (
      <p>
        Until you delete it. Read-only links expire after at most 30 days. Database backups are kept
        for up to eight weeks, so deleted data disappears from them as old backups are removed.
      </p>
    ),
  },
  {
    title: "Your choices",
    body: (
      <ul>
        <li>Download any report as PDF, Word or JSON.</li>
        <li>
          Turn off &ldquo;report ready&rdquo; emails (Profile → Notifications). Security emails,
          such as a password change, are always sent.
        </li>
        <li>Delete a case, clear its activity log or its Ask Verito conversation at any time.</li>
        <li>
          Delete your account (Profile → Delete account): every case, file, report and record is
          removed at once.
        </li>
      </ul>
    ),
  },
];

function Privacy() {
  return (
    <main className="mx-auto max-w-3xl px-4 py-10 md:px-6 md:py-16">
      <div>
        <HomeLogo />
      </div>
      <div className="eyebrow mt-10">Privacy notice</div>
      <h1 className="headline mt-4 text-[clamp(2.2rem,5vw,3.4rem)]">
        Your data, <em className="signal-text">plainly.</em>
      </h1>
      <p className="mt-4 max-w-xl text-[15px] leading-relaxed text-foreground/60">
        What Verito stores, where it lives, who can see it and how to delete it.
      </p>

      <div className="mt-10 space-y-4">
        {SECTIONS.map(({ title, body }) => (
          <section
            key={title}
            className="float-panel rounded-3xl p-5 md:p-7 [&_li]:relative [&_li]:pl-4 [&_li]:before:absolute [&_li]:before:left-0 [&_li]:before:top-[0.7em] [&_li]:before:h-px [&_li]:before:w-2 [&_li]:before:bg-[color:var(--signal)] [&_b]:font-semibold [&_b]:text-foreground [&_ul]:space-y-2"
          >
            <h2 className="font-[family-name:var(--font-heading)] text-lg font-semibold tracking-tight">
              {title}
            </h2>
            <div className="mt-3 text-[14.5px] leading-relaxed text-foreground/70">{body}</div>
          </section>
        ))}
      </div>

      <p className="mt-8 text-[13px] text-foreground/45">
        {CONTACT ? (
          <>
            Questions or requests:{" "}
            <a
              href={`mailto:${CONTACT}`}
              className="text-foreground/75 underline underline-offset-2"
            >
              {CONTACT}
            </a>
            .{" "}
          </>
        ) : null}
        Last updated December 2026. ·{" "}
        <Link to="/" className="underline underline-offset-2 hover:text-foreground">
          Back to Verito
        </Link>
      </p>
    </main>
  );
}
