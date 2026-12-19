import { isFailureMessageKey } from "../utils/copy";
import type { ApiClient } from "./client";
import type {
  AskRequest,
  AskResponse,
  Case,
  CaseSummary,
  ComparisonResult,
  FailureMessageKey,
  HealthResponse,
  ReviewDecision,
  RunEvent,
  RunStarted,
  SavedReport,
  SessionRequest,
  SessionResponse,
  Transcript,
  WindowPreset,
} from "./types";
import { AppFailureError } from "./types";

const CSRF_HEADER = { "X-Requested-With": "SecondOpinion" };
const MAX_SSE_RECONNECTS = 3;

function mapStatusToFailureKey(status: number, url: string): FailureMessageKey {
  if (status === 408 || status === 504) return "timeout";
  if (status === 503 || status === 502) return "analysis_unavailable";
  if (status === 404 && url.includes("prior")) return "no_prior";
  return "internal";
}

async function extractFailureKey(res: Response, url: string): Promise<FailureMessageKey> {
  try {
    const contentType = res.headers.get("content-type") ?? "";
    if (contentType.includes("application/json")) {
      const body = (await res.json()) as Record<string, unknown>;
      if (isFailureMessageKey(body.message_key)) return body.message_key;
      const detail = body.detail;
      if (typeof detail === "object" && detail !== null) {
        const nested = (detail as Record<string, unknown>).message_key;
        if (isFailureMessageKey(nested)) return nested;
      }
    }
  } catch {
    // Ignore parse error and fall back to status mapping
  }
  return mapStatusToFailureKey(res.status, url);
}

async function requestJson<T>(
  url: string,
  init: RequestInit = {},
): Promise<T> {
  const method = (init.method ?? "GET").toUpperCase();
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (method === "POST" || method === "DELETE") {
    headers["X-Requested-With"] = CSRF_HEADER["X-Requested-With"];
  }
  if (init.body && !(init.body instanceof Blob) && !headers["Content-Type"]) {
    headers["Content-Type"] = "application/json";
  }

  let res: Response;
  try {
    res = await fetch(url, {
      ...init,
      credentials: "same-origin",
      headers,
    });
  } catch {
    throw new AppFailureError(0, "analysis_unavailable");
  }

  if (!res.ok) {
    const key = await extractFailureKey(res, url);
    throw new AppFailureError(res.status, key);
  }

  return (await res.json()) as T;
}

export function createLiveClient(): ApiClient {
  return {
    health(): Promise<HealthResponse> {
      return requestJson<HealthResponse>("/api/health");
    },

    createSession(input: SessionRequest): Promise<SessionResponse> {
      return requestJson<SessionResponse>("/api/session", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },

    async deleteSession(): Promise<void> {
      const res = await fetch("/api/session", {
        method: "DELETE",
        credentials: "same-origin",
        headers: CSRF_HEADER,
      });
      if (!res.ok && res.status !== 401) {
        const key = await extractFailureKey(res, "/api/session");
        throw new AppFailureError(res.status, key);
      }
    },

    listCases(): Promise<CaseSummary[]> {
      return requestJson<CaseSummary[]>("/api/cases");
    },

    getCase(caseId: string): Promise<Case> {
      return requestJson<Case>(`/api/cases/${encodeURIComponent(caseId)}`);
    },

    sliceUrl(studyId: string, index: number, window: WindowPreset): string {
      return `/api/studies/${encodeURIComponent(studyId)}/slices/${encodeURIComponent(String(index))}?window=${encodeURIComponent(window)}`;
    },

    xrayUrl(studyId: string): string {
      return `/api/studies/${encodeURIComponent(studyId)}/image`;
    },

    startRun(caseId: string, priorStudyId?: string): Promise<RunStarted> {
      return requestJson<RunStarted>("/api/runs", {
        method: "POST",
        body: JSON.stringify({
          case_id: caseId,
          prior_study_id: priorStudyId ?? null,
        }),
      });
    },

    subscribeRunEvents(
      runId: string,
      onEvent: (event: RunEvent) => void,
      onError?: (err: AppFailureError) => void,
    ): () => void {
      let closed = false;
      let terminal = false;
      let attempts = 0;
      let source: EventSource | null = null;
      let reconnectTimer: ReturnType<typeof setTimeout> | null = null;

      const cleanup = () => {
        closed = true;
        if (reconnectTimer) {
          clearTimeout(reconnectTimer);
          reconnectTimer = null;
        }
        if (source) {
          source.close();
          source = null;
        }
      };

      const connect = () => {
        if (closed || terminal) return;
        source = new EventSource(`/api/runs/${encodeURIComponent(runId)}/events`, {
          withCredentials: true,
        });

        source.onmessage = (msg) => {
          attempts = 0;
          try {
            const event = JSON.parse(msg.data) as RunEvent;
            onEvent(event);
            if (event.type === "done" || event.type === "failed") {
              terminal = true;
              cleanup();
            }
          } catch {
            // Ignore malformed event chunk
          }
        };

        source.onerror = () => {
          if (closed || terminal) return;
          if (source) {
            source.close();
            source = null;
          }
          if (attempts >= MAX_SSE_RECONNECTS) {
            terminal = true;
            onError?.(new AppFailureError(0, "analysis_unavailable"));
            return;
          }
          attempts += 1;
          reconnectTimer = setTimeout(connect, 500 * attempts);
        };
      };

      connect();
      return cleanup;
    },

    choosePrior(runId: string, priorStudyId: string): Promise<RunStarted> {
      return requestJson<RunStarted>(`/api/runs/${encodeURIComponent(runId)}/prior-choice`, {
        method: "POST",
        body: JSON.stringify({ prior_study_id: priorStudyId }),
      });
    },

    getRunResult(runId: string): Promise<ComparisonResult> {
      return requestJson<ComparisonResult>(`/api/runs/${encodeURIComponent(runId)}/result`);
    },

    submitReview(runId: string, decisions: ReviewDecision[]): Promise<SavedReport> {
      return requestJson<SavedReport>(`/api/runs/${encodeURIComponent(runId)}/review`, {
        method: "POST",
        body: JSON.stringify({ decisions }),
      });
    },

    async speakRun(runId: string): Promise<Blob> {
      let res: Response;
      try {
        res = await fetch(`/api/runs/${encodeURIComponent(runId)}/speak`, {
          method: "POST",
          credentials: "same-origin",
          headers: CSRF_HEADER,
        });
      } catch {
        throw new AppFailureError(0, "analysis_unavailable");
      }
      if (!res.ok) {
        const key = await extractFailureKey(res, `/api/runs/${runId}/speak`);
        throw new AppFailureError(res.status, key);
      }
      return res.blob();
    },

    getReport(reportId: string): Promise<SavedReport> {
      return requestJson<SavedReport>(`/api/reports/${encodeURIComponent(reportId)}`);
    },

    ask(input: AskRequest): Promise<AskResponse> {
      return requestJson<AskResponse>("/api/ask", {
        method: "POST",
        body: JSON.stringify(input),
      });
    },

    transcribeVoice(audioBlob: Blob): Promise<Transcript> {
      return requestJson<Transcript>("/api/voice/transcribe", {
        method: "POST",
        headers: { "Content-Type": audioBlob.type || "audio/wav" },
        body: audioBlob,
      });
    },
  };
}
