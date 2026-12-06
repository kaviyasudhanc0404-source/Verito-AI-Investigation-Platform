/**
 * Crash reports to Sentry: off unless VITE_SENTRY_DSN is set. The SDK is then loaded after the
 * app starts (never part of the first download) and sends only the error: no user details,
 * cookies, headers, request bodies, query strings or console output, and the access token in
 * a read-only share link (/shared/<token>) is masked everywhere it could appear.
 */
import type { Breadcrumb, ErrorEvent } from "@sentry/react";

type Sentry = typeof import("@sentry/react");

const DSN = (import.meta.env.VITE_SENTRY_DSN as string | undefined)?.trim();
let sentry: Promise<Sentry> | undefined;

export const maskUrl = (url: string) => url.replace(/(\/shared\/)[^/?#]+/g, "$1[token]");

function scrubEvent(event: ErrorEvent): ErrorEvent {
  if (event.request?.url) event.request.url = maskUrl(event.request.url);
  if (event.transaction) event.transaction = maskUrl(event.transaction);
  return event;
}

function scrubBreadcrumb(crumb: Breadcrumb): Breadcrumb {
  for (const key of ["url", "from", "to"]) {
    const value = crumb.data?.[key];
    if (typeof value === "string") crumb.data![key] = maskUrl(value);
  }
  return crumb;
}

function load(): Promise<Sentry> | undefined {
  if (!DSN || typeof window === "undefined") return undefined;
  sentry ??= import("@sentry/react").then((Sentry) => {
    Sentry.init({
      dsn: DSN,
      environment: import.meta.env.MODE,
      dataCollection: {
        userInfo: false,
        cookies: false,
        httpHeaders: false,
        httpBodies: [],
        urlQueryParams: false,
      },
      // console output can quote case text, so it is never recorded
      integrations: (defaults) => defaults.filter((integration) => integration.name !== "Console"),
      beforeSend: scrubEvent,
      beforeBreadcrumb: scrubBreadcrumb,
    });
    return Sentry;
  });
  return sentry;
}

/** Start catching uncaught errors (called once, when the app mounts). */
export function startErrorReporting() {
  void load();
}

/** Report an error that a React error boundary caught. */
export function reportApplicationError(error: unknown, context: Record<string, unknown> = {}) {
  void load()?.then((Sentry) =>
    Sentry.captureException(error, {
      tags: { route: maskUrl(window.location.pathname) },
      extra: context,
    }),
  );
}
