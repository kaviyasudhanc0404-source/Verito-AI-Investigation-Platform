/**
 * The site's security headers, defined once.
 *
 *  - STATIC_HEADERS go on every response, pages and files alike (vite.config.ts → Nitro route
 *    rules, which the Vercel build turns into Vercel's own header config).
 *  - contentSecurityPolicy(nonce) goes on each server-rendered page (src/server.ts) with a fresh
 *    random nonce, so the only inline scripts that run are the framework's own, which carry it.
 *    Everything else must come from this site or from a service the app really uses: the API,
 *    Google sign-in (Firebase), Google Fonts and, when configured, Sentry.
 */

export const STATIC_HEADERS: Record<string, string> = {
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "strict-origin-when-cross-origin",
  "X-Frame-Options": "DENY",
  "Permissions-Policy": "camera=(), geolocation=(), microphone=(self)",
  // Google sign-in opens a popup that reports back to this window.
  "Cross-Origin-Opener-Policy": "same-origin-allow-popups",
};

const originOf = (url: string | undefined) => {
  try {
    return url ? new URL(url).origin : "";
  } catch {
    return "";
  }
};

export function createNonce(): string {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(16))));
}

export function contentSecurityPolicy(nonce: string): string {
  const env = import.meta.env;
  const authDomain = env.VITE_FIREBASE_AUTH_DOMAIN
    ? `https://${env.VITE_FIREBASE_AUTH_DOMAIN}`
    : "";
  const directives: Record<string, string[]> = {
    "default-src": ["'self'"],
    "script-src": ["'self'", `'nonce-${nonce}'`, "https://apis.google.com"],
    // React renders style attributes, and the error page has its own <style>.
    "style-src": ["'self'", "'unsafe-inline'", "https://fonts.googleapis.com"],
    "font-src": ["'self'", "https://fonts.gstatic.com"],
    "img-src": ["'self'", "data:", "blob:"],
    "connect-src": [
      "'self'",
      originOf(env.VITE_API_BASE_URL) || "http://localhost:8000",
      originOf(env.VITE_SENTRY_DSN),
      "https://identitytoolkit.googleapis.com",
      "https://securetoken.googleapis.com",
      "https://www.googleapis.com",
    ],
    "frame-src": [authDomain || "'none'"],
    "object-src": ["'none'"],
    "base-uri": ["'self'"],
    "form-action": ["'self'"],
    "frame-ancestors": ["'none'"],
  };
  return Object.entries(directives)
    .map(([name, sources]) => [name, ...sources.filter(Boolean)].join(" "))
    .join("; ");
}
