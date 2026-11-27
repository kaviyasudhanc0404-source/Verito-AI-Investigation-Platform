/**
 * lib/sse.ts
 * ----------
 * Live run stream: GET /api/investigations/{id}/stream?after=<seq>
 * (Server-Sent Events over fetch, because EventSource cannot send the Authorization header).
 *
 * The backend persists every event with a sequence number, so a dropped connection
 * reconnects with ?after=<last seq seen> — no gaps, no duplicates. Opening the stream
 * never starts a run; it only attaches to the one in progress.
 */

import { getToken } from "./auth-store";
import { API_BASE_URL, readEventStream } from "./api";
import {
  makeEmptyRuns,
  type AgentRun,
  type AgentStatus,
  type CasePlan,
  type CaseRecord,
  type Decision,
  type RunBudget,
} from "./investigation";

type CaseUpdater = (updater: (prev: CaseRecord) => CaseRecord) => void;

export interface StreamCallbacks {
  /** The run finished, paused for plan approval, failed or was cancelled. */
  onFinished: (status: string) => void;
  /** The server running the investigation stopped responding (offer Resume). */
  onStalled?: (reason: string) => void;
}

const MAX_RECONNECTS = 6;

const STATUS_BY_EVENT: Record<string, AgentStatus> = {
  agent_started: "running",
  agent_completed: "done",
  agent_completed_with_warnings: "completed_with_warnings",
  agent_completed_with_fallback: "completed_with_fallback",
  agent_blocked: "blocked",
  agent_skipped: "skipped",
  agent_failed: "failed",
};

export function subscribeToRun(
  investigationId: string,
  after: number,
  onUpdate: CaseUpdater,
  callbacks: StreamCallbacks,
): () => void {
  const controller = new AbortController();
  let lastSeq = after;
  let finished = false;

  const finish = (status: string) => {
    if (!finished) {
      finished = true;
      callbacks.onFinished(status);
    }
  };

  async function connect(attempt: number): Promise<void> {
    let ended = false;
    try {
      const response = await fetch(
        `${API_BASE_URL}/investigations/${investigationId}/stream?after=${lastSeq}`,
        {
          headers: { Authorization: `Bearer ${getToken() ?? ""}`, Accept: "text/event-stream" },
          signal: controller.signal,
        },
      );
      if (!response.ok || !response.body) throw new Error(`Stream failed (${response.status})`);
      await readEventStream(
        response,
        (data) => {
          if (typeof data.seq === "number") lastSeq = Math.max(lastSeq, data.seq);
          const event = String(data.event ?? "");
          if (event === "stream_end") {
            ended = true;
            return;
          }
          if (event === "run_finished") {
            finish(String(data.status ?? "completed"));
            return;
          }
          if (event === "run_stalled") {
            callbacks.onStalled?.(String(data.reason ?? "The investigation stopped responding."));
            finish("stalled");
            return;
          }
          handleEvent(event, data, onUpdate);
        },
        controller.signal,
      );
    } catch (err) {
      if (controller.signal.aborted) return;
      console.error("Live stream error:", err);
    }
    if (finished || controller.signal.aborted) return;
    if (ended) {
      finish("ended");
      return;
    }
    if (attempt < MAX_RECONNECTS) {
      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * 2 ** attempt, 15000)));
      return connect(attempt + 1);
    }
    finish("disconnected");
  }

  void connect(0);
  return () => controller.abort();
}

function updateRun(
  runs: AgentRun[],
  agentId: string,
  change: (run: AgentRun) => AgentRun,
): AgentRun[] {
  return runs.map((run) => (run.id === agentId ? change(run) : run));
}

function handleEvent(event: string, data: Record<string, unknown>, onUpdate: CaseUpdater): void {
  const agentId = String(data.agent_id ?? "");
  onUpdate((prev) => {
    switch (event) {
      case "run_started":
        return {
          ...prev,
          status: "processing",
          runs: makeEmptyRuns(),
          run: {
            ...prev.run,
            run_id: String(data.run_id ?? ""),
            status: "running",
            decisions: data.reason === "approved" ? prev.run.decisions : [],
            budget: {},
          },
        };
      case "orchestrator_decision":
        return {
          ...prev,
          run: { ...prev.run, decisions: [...prev.run.decisions, data as unknown as Decision] },
        };
      case "plan_ready":
        return {
          ...prev,
          run: {
            ...prev.run,
            plan: (data.plan as CasePlan) ?? {},
            status: data.review ? "awaiting_approval" : prev.run.status,
          },
        };
      case "budget":
        return { ...prev, run: { ...prev.run, budget: data as RunBudget } };
      case "investigation_completed": {
        const status = String(data.status ?? "complete");
        return {
          ...prev,
          status:
            status === "awaiting_approval"
              ? "awaiting_approval"
              : status === "complete"
                ? "complete"
                : "failed",
        };
      }
      case "agent_activity":
        return {
          ...prev,
          runs: updateRun(prev.runs, agentId, (run) => ({
            ...run,
            lines: [...run.lines, data.line as AgentRun["lines"][number]],
          })),
        };
      case "agent_started":
        return {
          ...prev,
          runs: updateRun(prev.runs, agentId, (run) => ({
            ...run,
            status: "running",
            lines: [],
            reason: "",
          })),
        };
      case "agent_blocked":
      case "agent_skipped":
      case "agent_failed": {
        const reason = String(data.reason ?? data.error ?? "");
        return {
          ...prev,
          runs: updateRun(prev.runs, agentId, (run) => ({
            ...run,
            status: STATUS_BY_EVENT[event],
            reason,
            lines:
              event === "agent_failed" && reason
                ? [...run.lines, { kind: "error" as const, text: reason }]
                : run.lines,
          })),
        };
      }
      default:
        if (event in STATUS_BY_EVENT) {
          return {
            ...prev,
            runs: updateRun(prev.runs, agentId, (run) => ({
              ...run,
              status: STATUS_BY_EVENT[event],
            })),
          };
        }
        return prev;
    }
  });
}
