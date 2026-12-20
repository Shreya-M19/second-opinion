import type { components } from "../../../shared/contracts/api";

export type AskRequest = components["schemas"]["AskRequest"];
export type AskResponse = components["schemas"]["AskResponse"];
export type Case = components["schemas"]["Case"];
export type CaseSummary = components["schemas"]["CaseSummary"];
export type ChangeType = components["schemas"]["ChangeType"];
export type ComparisonResult = components["schemas"]["ComparisonResult"];
export type ComparisonType = components["schemas"]["ComparisonType"];
export type EvidenceRef = components["schemas"]["EvidenceRef"];
export type FailureMessageKey = components["schemas"]["FailureMessageKey"];
export type Finding = components["schemas"]["Finding"];
export type HealthResponse = components["schemas"]["HealthResponse"];
export type HeldBackItem = components["schemas"]["HeldBackItem"];
export type IncludedFinding = components["schemas"]["IncludedFinding"];
export type Laterality = components["schemas"]["Laterality"];
export type LoginRequest = components["schemas"]["LoginRequest"];
export type Measurement = components["schemas"]["Measurement"];
export type Modality = components["schemas"]["Modality"];
export type PatientSummary = components["schemas"]["PatientSummary"];
export type Point = components["schemas"]["Point"];
export type PriorChoice = components["schemas"]["PriorChoice"];
export type PriorChoiceOption = components["schemas"]["PriorChoiceOption"];
export type PriorReport = components["schemas"]["PriorReport"];
export type RegisterRequest = components["schemas"]["RegisterRequest"];
export type ReviewDecision = components["schemas"]["ReviewDecision"];
export type ReviewRequest = components["schemas"]["ReviewRequest"];
export type RunCreateRequest = components["schemas"]["RunCreateRequest"];
export type RunEvent = components["schemas"]["RunEvent"];
export type RunStarted = components["schemas"]["RunStarted"];
export type RunStepKey = components["schemas"]["RunStepKey"];
export type SavedReport = components["schemas"]["SavedReport"];
export type SavedReportStudies = components["schemas"]["SavedReportStudies"];
export type SavedReportStudy = components["schemas"]["SavedReportStudy"];
export type SessionRequest = components["schemas"]["SessionRequest"];
export type SessionResponse = components["schemas"]["SessionResponse"];
export type Study = components["schemas"]["Study"];
export type StudyRole = components["schemas"]["StudyRole"];
export type Transcript = components["schemas"]["Transcript"];

export type WindowPreset = "lung" | "soft";

export interface UploadCaseInput {
  title: string;
  patientDisplayId: string;
  patientLabel?: string;
  patientAgeSex?: string;
  reasonForExam: string;
  priorModality: "CT" | "XR";
  currentModality: "CT";
  priorDate?: string;
  currentDate?: string;
  priorDescription?: string;
  currentDescription?: string;
  priorReportText?: string;
  pixelSpacingMm?: number;
  sliceThicknessMm?: number;
  priorFiles: File[];
  currentFiles: File[];
}

export class AppFailureError extends Error {
  readonly status: number;
  readonly messageKey: FailureMessageKey;

  constructor(status: number, messageKey: FailureMessageKey, debugLabel?: string) {
    super(debugLabel ?? messageKey);
    this.name = "AppFailureError";
    this.status = status;
    this.messageKey = messageKey;
  }
}
