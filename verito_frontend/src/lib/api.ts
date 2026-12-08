/**
 * lib/api.ts
 * ----------
 * Centralised fetch wrapper for all VERITO backend API calls.
 * Automatically attaches the JWT Authorization header.
 */

import { getToken, clearToken } from "./auth-store";
import type {
  ActivityEntry,
  AgentStatus,
  CaseStatus,
  EvidenceItem,
  FinalReport,
  ReviewDecision,
  RunInfo,
  ShareLink,
  Usage,
} from "./investigation";

export const API_BASE_URL = (
  (import.meta.env.VITE_API_BASE_URL as string | undefined) ?? "http://localhost:8000/api"
).replace(/\/$/, "");

/** The backend origin (without /api), for the health check. */
export const API_ORIGIN = API_BASE_URL.replace(/\/api$/, "");

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

function authHeaders(): Record<string, string> {
  const token = getToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

async function errorDetail(res: Response): Promise<string> {
  let detail = `HTTP ${res.status}`;
  try {
    const err = await res.json();
    // FastAPI validation errors (422) return a list of { msg } objects.
    detail = Array.isArray(err.detail)
      ? err.detail.map((d: { msg?: string }) => d.msg ?? "").join("; ")
      : (err.detail ?? detail);
  } catch {
    // Non-JSON error body — keep the HTTP status text.
  }
  return detail;
}

function handleAuthFailure(res: Response, path: string): void {
  const isLoginAttempt =
    path === "/auth/login" || path === "/auth/signup" || path === "/auth/google";
  if (res.status === 401 && !isLoginAttempt) {
    clearToken();
    window.location.href = "/auth";
  }
}

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  isFormData?: boolean,
  anonymous = false, // public endpoints (the home-page assistant) get no sign-in token
): Promise<T> {
  const headers: Record<string, string> = anonymous ? {} : authHeaders();
  if (body && !isFormData) headers["Content-Type"] = "application/json";

  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}${path}`, {
      method,
      headers,
      body: isFormData ? (body as FormData) : body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError(
      0,
      "The server could not be reached. It may be waking up — try again in a moment.",
    );
  }
  if (!anonymous) handleAuthFailure(res, path);
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res));
  if (res.status === 204) return undefined as T;
  return res.json() as Promise<T>;
}

/** Read a text/event-stream response line by line, calling `onData` with each parsed JSON event. */
export async function readEventStream(
  res: Response,
  onData: (data: Record<string, unknown>, id?: string) => void,
  signal?: AbortSignal,
): Promise<void> {
  if (!res.body) return;
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let lastId: string | undefined;
  while (!signal?.aborted) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    for (const line of lines) {
      if (line.startsWith("id: ")) lastId = line.slice(4).trim();
      if (!line.startsWith("data: ")) continue; // skips ": keep-alive" comments
      try {
        onData(JSON.parse(line.slice(6)), lastId);
      } catch {
        // ignore a malformed event
      }
    }
  }
}

/**
 * POST a question and read the answer as it streams ({"delta"} events, then {"done"} or
 * {"error"}). onDelta receives each text piece; resolves with the final event.
 * Anonymous requests (the home-page assistant) carry no sign-in token.
 */
async function streamAnswer(
  path: string,
  body: unknown,
  onDelta: (piece: string) => void,
  { signal, anonymous = false }: { signal?: AbortSignal; anonymous?: boolean } = {},
): Promise<Record<string, unknown>> {
  const res = await fetch(`${API_BASE_URL}${path}`, {
    method: "POST",
    headers: {
      ...(anonymous ? {} : authHeaders()),
      "Content-Type": "application/json",
      Accept: "text/event-stream",
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!anonymous) handleAuthFailure(res, path);
  if (!res.ok) throw new ApiError(res.status, await errorDetail(res));
  let done: Record<string, unknown> = {};
  let failure = "";
  await readEventStream(
    res,
    (data) => {
      if (typeof data.delta === "string") onDelta(data.delta);
      else if (typeof data.error === "string") failure = data.error;
      else if (data.done) done = data;
    },
    signal,
  );
  if (failure) throw new ApiError(500, failure);
  return done;
}

/** A microphone recording as the form the transcription endpoints expect. */
function voiceForm(audio: Blob): FormData {
  const form = new FormData();
  form.append("audio", audio, "voice.webm");
  return form;
}

// ── Home-page assistant ────────────────────────────────────────────────────────

export interface AssistantTurn {
  role: "user" | "assistant";
  content: string;
}

export const assistantApi = {
  /** Answer the conversation's last question about Verito, streaming the reply into onDelta. */
  stream: (messages: AssistantTurn[], onDelta: (piece: string) => void, signal?: AbortSignal) =>
    streamAnswer("/assistant/stream", { messages }, onDelta, { signal, anonymous: true }),

  /** A spoken question as text. */
  transcribe: (audio: Blob) =>
    request<{ text: string }>("POST", "/assistant/transcribe", voiceForm(audio), true, true),
};

// ── Health ─────────────────────────────────────────────────────────────────────

export interface HealthResponse {
  status: string;
  version: string;
  storage: string;
  parser: string;
  embeddings: string;
  model: string;
  sample_case?: boolean;
}

export const healthApi = {
  /** Wakes a scaled-to-zero backend; resolves null when it is unreachable. */
  ping: async (timeoutMs = 60000): Promise<HealthResponse | null> => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(`${API_ORIGIN}/health`, { signal: controller.signal });
      return res.ok ? ((await res.json()) as HealthResponse) : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  },
};

// ── Auth ───────────────────────────────────────────────────────────────────────

export const authApi = {
  signup: (name: string, email: string, password: string) =>
    request<TokenResponse>("POST", "/auth/signup", { name, email, password }),

  login: (email: string, password: string) =>
    request<TokenResponse>("POST", "/auth/login", { email, password }),

  googleLogin: (id_token: string) => request<TokenResponse>("POST", "/auth/google", { id_token }),

  me: () => request<UserResponse>("GET", "/auth/me"),

  /** Only the fields sent change; null / "" clears date of birth, phone or role. */
  updateProfile: (data: ProfileUpdate) => request<UserResponse>("PATCH", "/auth/me", data),

  /** Resolves when `password` is the current one; rejects with "Current password is incorrect." */
  verifyPassword: (password: string) =>
    request<void>("POST", "/auth/me/verify-password", { password }),

  /** Permanently delete the account and everything stored for it. */
  deleteAccount: (confirm: string, password?: string) =>
    request<void>("DELETE", "/auth/me", { confirm, password }),

  /** Emails a reset link if the address has an account; the reply is the same either way. */
  forgotPassword: (email: string) =>
    request<{ detail: string }>("POST", "/auth/forgot-password", { email }, false, true),

  /** Sets a new password from an emailed link; signs out every existing session. */
  resetPassword: (token: string, password: string) =>
    request<void>("POST", "/auth/reset-password", { token, password }, false, true),
};

// ── Investigations ─────────────────────────────────────────────────────────────

export const investigationsApi = {
  list: () => request<InvestigationListItem[]>("GET", "/investigations"),

  create: (title: string, prompt: string) =>
    request<InvestigationResponse>("POST", "/investigations", { title, prompt }),

  get: (id: string) => request<InvestigationResponse>("GET", `/investigations/${id}`),

  delete: (id: string) => request<void>("DELETE", `/investigations/${id}`),

  update: (id: string, data: { title?: string; pinned?: boolean; prompt?: string }) =>
    request<InvestigationListItem>("PATCH", `/investigations/${id}`, data),

  rename: (id: string, title: string) =>
    request<InvestigationListItem>("PATCH", `/investigations/${id}`, { title }),

  startRun: (id: string, reviewPlan: boolean) =>
    request<RunInfo>("POST", `/investigations/${id}/run`, { review_plan: reviewPlan }),

  resumeRun: (id: string) => request<RunInfo>("POST", `/investigations/${id}/run/resume`),

  cancelRun: (id: string) => request<RunInfo>("POST", `/investigations/${id}/run/cancel`),

  approvePlan: (id: string, hypotheses?: string[], objective?: string) =>
    request<RunInfo>("POST", `/investigations/${id}/plan/approve`, { hypotheses, objective }),

  /** The user's sample case (copied from the published template on first use). */
  openSample: () => request<InvestigationResponse>("POST", "/investigations/sample"),

  activity: (id: string) => request<ActivityEntry[]>("GET", `/investigations/${id}/activity`),

  /** Permanently delete the case's activity log. */
  clearActivity: (id: string) => request<void>("DELETE", `/investigations/${id}/activity`),
};

// ── Usage ──────────────────────────────────────────────────────────────────────

export const usageApi = {
  get: () => request<Usage>("GET", "/usage"),
};

// ── Evidence ───────────────────────────────────────────────────────────────────

export interface EvidenceText {
  id: string;
  name: string;
  kind: string;
  sha256: string;
  status: string;
  text: string;
  truncated: boolean;
  download_url?: string | null;
}

export const evidenceApi = {
  /** Upload with progress (XMLHttpRequest reports upload progress; fetch does not). */
  upload: (
    investigationId: string,
    files: File[],
    onProgress?: (fraction: number) => void,
  ): Promise<EvidenceItem[]> =>
    new Promise((resolve, reject) => {
      const form = new FormData();
      files.forEach((f) => form.append("files", f));
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${API_BASE_URL}/evidence/upload/${investigationId}`);
      const token = getToken();
      if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
      xhr.upload.onprogress = (e) => {
        if (e.lengthComputable) onProgress?.(e.loaded / e.total);
      };
      xhr.onload = () => {
        let body: unknown = null;
        try {
          body = JSON.parse(xhr.responseText);
        } catch {
          body = null;
        }
        if (xhr.status >= 200 && xhr.status < 300) resolve(body as EvidenceItem[]);
        else {
          const detail = (body as { detail?: unknown } | null)?.detail;
          reject(
            new ApiError(
              xhr.status,
              typeof detail === "string" ? detail : `Upload failed (HTTP ${xhr.status})`,
            ),
          );
        }
      };
      xhr.onerror = () =>
        reject(new ApiError(0, "Upload failed — the server could not be reached."));
      xhr.send(form);
    }),

  list: (investigationId: string) => request<EvidenceItem[]>("GET", `/evidence/${investigationId}`),

  view: (investigationId: string, evidenceId: string) =>
    request<EvidenceText>("GET", `/evidence/${investigationId}/${evidenceId}`),

  remove: (investigationId: string, evidenceId: string) =>
    request<{ deleted: boolean }>("DELETE", `/evidence/${investigationId}/${evidenceId}`),

  /** Download the original file (signed storage link when available, else through the API). */
  download: async (
    investigationId: string,
    evidenceId: string,
    name: string,
    signedUrl?: string | null,
  ) => {
    if (signedUrl) {
      window.open(signedUrl, "_blank", "noopener");
      return;
    }
    const res = await fetch(`${API_BASE_URL}/evidence/${investigationId}/${evidenceId}/file`, {
      headers: authHeaders(),
    });
    if (!res.ok) throw new ApiError(res.status, await errorDetail(res));
    saveBlob(await res.blob(), name);
  },
};

// ── Chat ───────────────────────────────────────────────────────────────────────

export const chatApi = {
  send: (investigationId: string, text: string) =>
    request<ChatMessageResponse[]>("POST", `/chat/${investigationId}`, { text }),

  /** Permanently delete the conversation (the case and its report are kept). */
  clear: (investigationId: string) => request<void>("DELETE", `/chat/${investigationId}`),

  /** Stream an answer: onDelta receives text pieces; resolves with the saved [question, answer]. */
  stream: async (
    investigationId: string,
    text: string,
    onDelta: (piece: string) => void,
  ): Promise<ChatMessageResponse[]> => {
    const done = await streamAnswer(`/chat/${investigationId}/stream`, { text }, onDelta);
    return (done.messages as ChatMessageResponse[] | undefined) ?? [];
  },

  history: (investigationId: string) =>
    request<ChatMessageResponse[]>("GET", `/chat/${investigationId}`),

  transcribe: (audio: Blob) =>
    request<{ text: string }>("POST", "/chat/transcribe", voiceForm(audio), true),
};

// ── Reports ────────────────────────────────────────────────────────────────────

export type ReportFormat = "pdf" | "docx" | "json";

function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement("a"), { href: url, download: name });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function downloadFile(path: string, fallbackName: string): Promise<void> {
  const res = await fetch(`${API_BASE_URL}${path}`, { headers: authHeaders() });
  if (!res.ok) throw new ApiError(res.status, "Could not download the report.");
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
  saveBlob(await res.blob(), name ?? fallbackName);
}

export const reportsApi = {
  /** Download the saved report as a file (triggers the browser's save dialog). */
  download: (investigationId: string, format: ReportFormat) =>
    downloadFile(`/reports/${investigationId}/export/${format}`, `report.${format}`),

  review: (investigationId: string, findingId: string, decision: ReviewDecision | "", note = "") =>
    request<{ finding_id: string; review: unknown }>(
      "PUT",
      `/reports/${investigationId}/findings/${findingId}/review`,
      { decision, note },
    ),
};

// ── Read-only links ────────────────────────────────────────────────────────────

export interface SharedReport {
  case_title: string;
  expires_at: string;
  shared_by: string;
  report: FinalReport;
}

export const sharesApi = {
  create: (investigationId: string, days: number) =>
    request<ShareLink>("POST", `/reports/${investigationId}/shares`, { days }),
  list: (investigationId: string) =>
    request<ShareLink[]>("GET", `/reports/${investigationId}/shares`),
  revoke: (investigationId: string, token: string) =>
    request<void>("DELETE", `/reports/${investigationId}/shares/${token}`),
  /** Public: no sign-in needed. */
  open: (token: string) => request<SharedReport>("GET", `/shared/${token}`),
  download: (token: string, format: ReportFormat) =>
    downloadFile(`/shared/${token}/export/${format}`, `report.${format}`),
  url: (token: string) => `${window.location.origin}/shared/${token}`,
};

// ── Types (mirroring backend schemas) ─────────────────────────────────────────

export interface TokenResponse {
  access_token: string;
  token_type: string;
  user_id: string;
  name: string;
  email: string;
}

/** Who uses Verito — the profile's role dropdown (mirrors the backend's Role list). */
export const USER_ROLES = [
  "Fraud investigator",
  "Forensic accountant",
  "Internal auditor",
  "Compliance officer",
  "Risk analyst",
  "Legal counsel",
  "HR investigator",
  "Law enforcement",
  "Journalist or researcher",
  "Student",
  "Other",
] as const;
export type UserRole = (typeof USER_ROLES)[number];

export interface UserResponse {
  user_id: string;
  name: string;
  email: string;
  date_of_birth?: string | null; // YYYY-MM-DD
  phone?: string | null;
  /** ISO 3166 alpha-2 code of the phone number's country, e.g. "MY". */
  phone_country?: string | null;
  role?: UserRole | null;
  /** False for an account made with Google sign-in that has not set a password yet. */
  has_password?: boolean;
  google_linked?: boolean;
  /** Email me when a report is ready (on unless turned off). */
  email_reports?: boolean;
}

export interface ProfileUpdate {
  name?: string;
  email?: string;
  date_of_birth?: string | null;
  phone?: string | null;
  /** ISO 3166 alpha-2 code of the phone number's country, e.g. "MY". */
  phone_country?: string | null;
  role?: UserRole | null;
  current_password?: string;
  new_password?: string;
  email_reports?: boolean;
}

export interface InvestigationListItem {
  id: string;
  title: string;
  status: CaseStatus;
  pinned: boolean;
  sample?: boolean;
  created_at: string;
}

export interface InvestigationResponse {
  id: string;
  title: string;
  prompt: string;
  status: CaseStatus;
  pinned: boolean;
  sample?: boolean;
  created_at: string;
  evidence: EvidenceItem[];
  runs: AgentRunResponse[];
  report?: FinalReport;
  chat: ChatMessageResponse[];
  run: RunInfo;
}

export interface AgentRunResponse {
  id: string;
  status: AgentStatus;
  lines: { kind: string; text: string }[];
  summary: string[];
  reason?: string;
}

export interface ChatMessageResponse {
  id: string;
  role: "user" | "verito";
  text: string;
  refs: string[];
}
