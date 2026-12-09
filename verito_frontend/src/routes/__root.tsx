import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  Outlet,
  Link,
  createRootRouteWithContext,
  useRouter,
  HeadContent,
  Scripts,
  type ErrorComponentProps,
} from "@tanstack/react-router";
import { useEffect, type ReactNode } from "react";

import appCss from "../styles.css?url";
import { reportApplicationError, startErrorReporting } from "../lib/error-reporting";
import { AgentField } from "../components/AgentField";

/** A case-file sheet with a rubber stamp, shared by the 404 and error screens. */
function CaseNotice({
  stamp,
  title,
  text,
  children,
}: {
  stamp: string;
  title: ReactNode;
  text: string;
  children: ReactNode;
}) {
  return (
    <div className="flex min-h-[100svh] items-center justify-center px-4">
      <div className="paper relative w-full max-w-md rotate-[-1deg] rounded-[4px] p-8 md:p-10">
        <span className="pin absolute -top-[7px] left-1/2 -translate-x-1/2" />
        <span
          className="stamp absolute right-6 top-6 text-[11px] text-[oklch(0.48_0.19_27)]"
          style={{ ["--rot" as string]: "9deg" }}
        >
          {stamp}
        </span>
        <div className="font-mono text-[10px] tracking-[0.26em] opacity-55">
          VERITO · CASE NOTICE
        </div>
        <h1 className="headline mt-6 text-5xl">{title}</h1>
        <p className="mt-3 text-sm opacity-70">{text}</p>
        <div className="mt-8 flex flex-wrap gap-2">{children}</div>
      </div>
    </div>
  );
}

const darkButton =
  "inline-flex items-center rounded-full bg-[oklch(0.17_0.01_var(--hue))] px-5 py-2.5 text-sm font-medium text-[color:var(--foreground)] transition hover:-translate-y-0.5";
const outlineButton =
  "inline-flex items-center rounded-full border border-current/25 px-5 py-2.5 text-sm font-medium transition hover:bg-black/5";

function NotFoundComponent() {
  return (
    <CaseNotice
      stamp="No record"
      title="Nothing on file."
      text="No evidence exists at this location."
    >
      <Link to="/" className={darkButton}>
        Return to Verito
      </Link>
    </CaseNotice>
  );
}

function ErrorComponent({ error, reset }: ErrorComponentProps) {
  console.error(error);
  const router = useRouter();
  useEffect(() => {
    reportApplicationError(error, { boundary: "tanstack_root_error_component" });
  }, [error]);

  return (
    <CaseNotice
      stamp="Interrupted"
      title="The trail went cold."
      text="Something failed while loading this page. Try again — your cases are safe."
    >
      <button
        onClick={() => {
          router.invalidate();
          reset();
        }}
        className={darkButton}
      >
        Try again
      </button>
      <a href="/" className={outlineButton}>
        Go home
      </a>
    </CaseNotice>
  );
}

export const Route = createRootRouteWithContext<{ queryClient: QueryClient }>()({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "theme-color", content: "#0f0d0b" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "VERITO — AI Investigation Platform" },
      {
        name: "description",
        content:
          "VERITO connects clues, reconstructs events and reveals the truth. A next-generation AI investigation workspace.",
      },
      { property: "og:title", content: "VERITO — AI Investigation Platform" },
      {
        property: "og:description",
        content:
          "VERITO connects clues, reconstructs events and reveals the truth. A next-generation AI investigation workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: "VERITO — AI Investigation Platform" },
      {
        name: "twitter:description",
        content:
          "VERITO connects clues, reconstructs events and reveals the truth. A next-generation AI investigation workspace.",
      },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "preconnect", href: "https://fonts.googleapis.com" },
      { rel: "preconnect", href: "https://fonts.gstatic.com", crossOrigin: "anonymous" },
      { rel: "icon", href: "/detect.ico", type: "image/x-icon" },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Bricolage+Grotesque:opsz,wght@12..96,500..700&family=Geist:wght@300..700&family=Geist+Mono:wght@400..600&family=Instrument+Serif:ital@0;1&family=Caveat:wght@500;600&display=swap",
      },
    ],
  }),
  shellComponent: RootShell,
  component: RootComponent,
  notFoundComponent: NotFoundComponent,
  errorComponent: ErrorComponent,
});

function RootShell({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className="dark">
      <head>
        <HeadContent />
      </head>
      <body>
        {children}
        <Scripts />
      </body>
    </html>
  );
}

function RootComponent() {
  const { queryClient } = Route.useRouteContext();
  useEffect(startErrorReporting, []);
  return (
    <QueryClientProvider client={queryClient}>
      <AgentField />
      <Outlet />
    </QueryClientProvider>
  );
}
