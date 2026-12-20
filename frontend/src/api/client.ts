import type {
  AskRequest,
  AskResponse,
  Case,
  CaseSummary,
  ComparisonResult,
  HealthResponse,
  LoginRequest,
  RegisterRequest,
  ReviewDecision,
  RunEvent,
  RunStarted,
  SavedReport,
  SessionRequest,
  SessionResponse,
  Transcript,
  UploadCaseInput,
  WindowPreset,
} from "./types";
import { AppFailureError } from "./types";

export interface ApiClient {
  health(): Promise<HealthResponse>;
  getSession(): Promise<SessionResponse | null>;
  createSession(input: SessionRequest): Promise<SessionResponse>;
  loginWithPassword(input: LoginRequest): Promise<SessionResponse>;
  registerAccount(input: RegisterRequest): Promise<SessionResponse>;
  deleteSession(): Promise<void>;
  listCases(): Promise<CaseSummary[]>;
  getCase(caseId: string): Promise<Case>;
  uploadCase(input: UploadCaseInput): Promise<Case>;
  sliceUrl(studyId: string, index: number, window: WindowPreset): string;
  xrayUrl(studyId: string): string;
  startRun(caseId: string, priorStudyId?: string): Promise<RunStarted>;
  subscribeRunEvents(
    runId: string,
    onEvent: (event: RunEvent) => void,
    onError?: (err: AppFailureError) => void,
  ): () => void;
  choosePrior(runId: string, priorStudyId: string): Promise<RunStarted>;
  getRunResult(runId: string): Promise<ComparisonResult>;
  submitReview(runId: string, decisions: ReviewDecision[]): Promise<SavedReport>;
  speakRun(runId: string): Promise<Blob>;
  getReport(reportId: string): Promise<SavedReport>;
  ask(input: AskRequest): Promise<AskResponse>;
  transcribeVoice(audioBlob: Blob): Promise<Transcript>;
}
