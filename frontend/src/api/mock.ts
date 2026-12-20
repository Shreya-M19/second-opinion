import {
  buildReportDisclaimer,
  CHANGE_META,
  CROSS_MODALITY_NOTE,
  RUN_STEPS,
} from "../utils/copy";
import type { ApiClient } from "./client";
import type {
  AskRequest,
  AskResponse,
  Case,
  CaseSummary,
  ComparisonResult,
  FailureMessageKey,
  IncludedFinding,
  LoginRequest,
  PriorChoiceOption,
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

export type MockFailMode = "analysis_unavailable" | "no_prior" | "timeout" | "two_priors" | null;

export interface MockClientOptions {
  stepDelayMs?: number;
  mockFail?: MockFailMode;
}

const DEFAULT_DEMO_REVIEWER = "Dr. Meera Patel";

export function readMockFailFromUrl(): MockFailMode {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const value = params.get("mockFail");
  if (
    value === "analysis_unavailable" ||
    value === "no_prior" ||
    value === "timeout" ||
    value === "two_priors"
  ) {
    return value;
  }
  return null;
}

function createPlaceholderSvgDataUrl(label = "Image placeholder"): string {
  const safe = label.replace(/[<>&"']/g, "");
  const svg = [
    '<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">',
    '<rect width="512" height="512" fill="#1F242D"/>',
    '<rect x="24" y="24" width="464" height="464" rx="10" fill="#2A303B" stroke="#3D4656" stroke-width="1.5"/>',
    `<text x="256" y="256" text-anchor="middle" dominant-baseline="middle" fill="#9AA0A6" font-family="Roboto, Arial, sans-serif" font-size="20" font-weight="500">${safe}</text>`,
    "</svg>",
  ].join("");
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

const PLACEHOLDER_LUNG_URL = createPlaceholderSvgDataUrl("Image placeholder");
const PLACEHOLDER_SOFT_URL = createPlaceholderSvgDataUrl("Image placeholder");
const PLACEHOLDER_XRAY_URL = createPlaceholderSvgDataUrl("Image placeholder");

function buildSliceMap(priorIds: string[], count: number): Record<string, number[]> {
  const indices = Array.from({ length: count }, (_, idx) => idx);
  const map: Record<string, number[]> = {};
  for (const pid of priorIds) {
    map[pid] = indices;
  }
  return map;
}

function createBaseCases(includeSecondPrior: boolean): Case[] {
  const ctPriorStudies: Case["studies"] = [
    {
      study_id: "STD-CT-01-PRI",
      case_id: "DEMO-CT-01",
      role: "prior",
      modality: "CT",
      date: "2024-10-03",
      description: "Baseline chest CT",
      slice_count: 24,
      pixel_spacing_mm: [0.7, 0.7],
      slice_thickness_mm: 1.25,
    },
  ];
  const ctPriorIds = ["STD-CT-01-PRI"];

  if (includeSecondPrior) {
    ctPriorStudies.push({
      study_id: "STD-CT-01-PRI-2",
      case_id: "DEMO-CT-01",
      role: "prior",
      modality: "CT",
      date: "2023-08-19",
      description: "Earlier chest CT",
      slice_count: 24,
      pixel_spacing_mm: [0.7, 0.7],
      slice_thickness_mm: 1.25,
    });
    ctPriorIds.push("STD-CT-01-PRI-2");
  }

  return [
    {
      case_id: "DEMO-CT-01",
      title: "Chest CT · Demo case",
      current_study_id: "STD-CT-01-CUR",
      prior_study_ids: ctPriorIds,
      reason_for_exam: "Follow-up chest CT for comparison with earlier scan.",
      patient: {
        display_id: "NLST-205235",
        label: "TCIA Participant 205235",
        age_sex: "Adult · De-identified",
        cohort: "NLST Longitudinal Chest CT",
        clinical_note: "Serial low-dose thoracic CT follow-up.",
      },
      studies: [
        {
          study_id: "STD-CT-01-CUR",
          case_id: "DEMO-CT-01",
          role: "current",
          modality: "CT",
          date: "2025-11-12",
          description: "Follow-up chest CT",
          slice_count: 24,
          pixel_spacing_mm: [0.7, 0.7],
          slice_thickness_mm: 1.25,
        },
        ...ctPriorStudies,
      ],
      prior_report: null,
      slice_map: buildSliceMap(ctPriorIds, 24),
    },
    {
      case_id: "DEMO-MX-01",
      title: "Chest CT vs X-ray · Demo case",
      current_study_id: "STD-MX-01-CUR",
      prior_study_ids: ["STD-MX-01-PRI"],
      reason_for_exam: "Follow-up chest CT compared with earlier chest X-ray.",
      patient: {
        display_id: "LIDC-0004",
        label: "TCIA Subject LIDC-IDRI-0004",
        age_sex: "Adult · De-identified",
        cohort: "LIDC-IDRI Cross-Modality (XR → CT)",
        clinical_note: "Frontal chest radiograph followed by thin-section chest CT.",
      },
      studies: [
        {
          study_id: "STD-MX-01-CUR",
          case_id: "DEMO-MX-01",
          role: "current",
          modality: "CT",
          date: "2025-11-20",
          description: "Follow-up chest CT",
          slice_count: 24,
          pixel_spacing_mm: [0.72, 0.72],
          slice_thickness_mm: 1.25,
        },
        {
          study_id: "STD-MX-01-PRI",
          case_id: "DEMO-MX-01",
          role: "prior",
          modality: "XR",
          date: "2024-06-15",
          description: "Chest X-ray (PA view)",
          slice_count: null,
          pixel_spacing_mm: null,
          slice_thickness_mm: null,
        },
      ],
      prior_report: null,
      slice_map: {},
    },
  ];
}

function buildComparisonResult(runId: string, caseObj: Case, priorStudyId: string): ComparisonResult {
  if (caseObj.case_id === "DEMO-MX-01") {
    return {
      run_id: runId,
      case_id: "DEMO-MX-01",
      comparison_type: "xr_ct",
      current_study_id: caseObj.current_study_id,
      prior_study_id: priorStudyId,
      comparability_note: CROSS_MODALITY_NOTE,
      spoken_summary:
        "Three location-matched findings are ready for your review. One item was not seen before on the earlier X-ray, one is still present, and one has resolved. One region is held back because overlapping structures limit clear comparison.",
      findings: [
        {
          finding_id: "MX-A",
          title: "Right upper zone focal opacity",
          region: "Right upper zone",
          laterality: "right",
          change_type: "not_seen_before",
          detail:
            "Focal opacity seen on the current chest CT was not clearly visible on the earlier chest X-ray.",
          evidence: [
            {
              study_role: "current",
              study_id: caseObj.current_study_id,
              slice_index: 6,
              point: { x: 0.34, y: 0.37 },
            },
            {
              study_role: "prior",
              study_id: priorStudyId,
              slice_index: null,
              point: { x: 0.34, y: 0.36 },
            },
          ],
          measurement: null,
        },
        {
          finding_id: "MX-B",
          title: "Left lower zone opacity",
          region: "Left lower zone",
          laterality: "left",
          change_type: "still_present",
          detail:
            "Opacity remains visible in the left lower zone on both the earlier chest X-ray and the current chest CT.",
          evidence: [
            {
              study_role: "current",
              study_id: caseObj.current_study_id,
              slice_index: 14,
              point: { x: 0.66, y: 0.58 },
            },
            {
              study_role: "prior",
              study_id: priorStudyId,
              slice_index: null,
              point: { x: 0.65, y: 0.6 },
            },
          ],
          measurement: null,
        },
        {
          finding_id: "MX-C",
          title: "Right lower zone patchy shadow",
          region: "Right lower zone",
          laterality: "right",
          change_type: "resolved",
          detail:
            "Patchy shadow seen on the earlier chest X-ray is not seen on the current chest CT.",
          evidence: [
            {
              study_role: "prior",
              study_id: priorStudyId,
              slice_index: null,
              point: { x: 0.36, y: 0.64 },
            },
            {
              study_role: "current",
              study_id: caseObj.current_study_id,
              slice_index: 18,
              point: { x: 0.36, y: 0.62 },
            },
          ],
          measurement: null,
        },
      ],
      held_back: [
        {
          title: "Retrocardiac region",
          reason: "Overlapping structures on the earlier chest X-ray limit clear comparison.",
        },
      ],
    };
  }

  return {
    run_id: runId,
    case_id: "DEMO-CT-01",
    comparison_type: "ct_ct",
    current_study_id: caseObj.current_study_id,
    prior_study_id: priorStudyId,
    comparability_note: "Same scan type (chest CT vs chest CT). Matched slices can be reviewed side by side.",
    spoken_summary:
      "Three findings are ready for your review. One right upper lobe opacity is new, one left lower lobe opacity is larger from 5.1 to 8.0 millimetres, and one right middle lobe opacity has resolved. One item is held back because motion artifact limits comparison.",
    findings: [
      {
        finding_id: "CT-A",
        title: "Right upper lobe focal opacity",
        region: "Right upper lobe",
        laterality: "right",
        change_type: "new",
        detail:
          "Focal rounded opacity visible on the current chest CT and not seen on the earlier scan.",
        evidence: [
          {
            study_role: "current",
            study_id: caseObj.current_study_id,
            slice_index: 6,
            point: { x: 0.34, y: 0.38 },
          },
          {
            study_role: "prior",
            study_id: priorStudyId,
            slice_index: 6,
            point: { x: 0.34, y: 0.38 },
          },
        ],
        measurement: null,
      },
      {
        finding_id: "CT-B",
        title: "Left lower lobe nodular opacity",
        region: "Left lower lobe",
        laterality: "left",
        change_type: "larger",
        detail:
          "Rounded opacity present on both studies with increased diameter on the follow-up scan.",
        evidence: [
          {
            study_role: "current",
            study_id: caseObj.current_study_id,
            slice_index: 14,
            point: { x: 0.66, y: 0.56 },
          },
          {
            study_role: "prior",
            study_id: priorStudyId,
            slice_index: 14,
            point: { x: 0.66, y: 0.56 },
          },
        ],
        measurement: {
          prior_mm: 5.1,
          current_mm: 8.0,
          source: "measure_tool",
        },
      },
      {
        finding_id: "CT-C",
        title: "Right middle lobe patchy opacity",
        region: "Right middle lobe",
        laterality: "right",
        change_type: "resolved",
        detail:
          "Patchy opacity seen on the earlier scan is no longer visible on the current chest CT.",
        evidence: [
          {
            study_role: "prior",
            study_id: priorStudyId,
            slice_index: 18,
            point: { x: 0.37, y: 0.62 },
          },
          {
            study_role: "current",
            study_id: caseObj.current_study_id,
            slice_index: 18,
            point: { x: 0.37, y: 0.62 },
          },
        ],
        measurement: null,
      },
    ],
    held_back: [
      {
        title: "Left apical linear band",
        reason: "Motion artifact limits reliable comparison on the earlier study.",
      },
    ],
  };
}

interface MockRunState {
  runId: string;
  caseId: string;
  priorStudyId: string | null;
  awaitingPriorChoice: boolean;
  result: ComparisonResult | null;
  listeners: Set<(event: RunEvent) => void>;
}

export function createMockClient(options: MockClientOptions = {}): ApiClient {
  const stepDelayMs = options.stepDelayMs ?? 260;
  let reviewerName = DEFAULT_DEMO_REVIEWER;
  let reviewerEmail: string | null = "demo@secondopinion.local";
  let runSeq = 1;
  let reportSeq = 1;

  const runs = new Map<string, MockRunState>();
  const reports = new Map<string, SavedReport>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  const uploadedCases: Case[] = [];

  function getActiveFailMode(): MockFailMode {
    return options.mockFail !== undefined ? options.mockFail : readMockFailFromUrl();
  }

  function getCases(): Case[] {
    return [...uploadedCases, ...createBaseCases(getActiveFailMode() === "two_priors")];
  }

  function schedule(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function emit(run: MockRunState, event: RunEvent) {
    for (const listener of run.listeners) {
      listener(event);
    }
  }

  function runFullSequence(run: MockRunState, startStepIndex = 0) {
    const failMode = getActiveFailMode();
    const failAtMap: Record<Exclude<MockFailMode, null | "two_priors">, { idx: number; key: FailureMessageKey }> = {
      analysis_unavailable: { idx: 1, key: "analysis_unavailable" },
      no_prior: { idx: 1, key: "no_prior" },
      timeout: { idx: 2, key: "timeout" },
    };

    const failSpec =
      failMode && failMode !== "two_priors" ? failAtMap[failMode] : null;

    let elapsed = 0;

    for (let i = startStepIndex; i < RUN_STEPS.length; i += 1) {
      const step = RUN_STEPS[i];

      schedule(() => {
        emit(run, { type: "step", step_key: step.key, status: "active" });
      }, elapsed);

      elapsed += Math.round(stepDelayMs * 0.5);

      if (failSpec && failSpec.idx === i) {
        schedule(() => {
          emit(run, { type: "failed", message_key: failSpec.key });
        }, elapsed);
        return;
      }

      if (failMode === "two_priors" && run.awaitingPriorChoice && i === 1) {
        const caseObj = getCases().find((c) => c.case_id === run.caseId);
        const optionsList: PriorChoiceOption[] = (caseObj?.studies ?? [])
          .filter((s) => s.role === "prior")
          .map((s) => ({
            prior_study_id: s.study_id,
            label: `${s.description} (${s.date})`,
          }));
        schedule(() => {
          emit(run, { type: "needs_choice", options: optionsList });
        }, elapsed);
        return;
      }

      schedule(() => {
        emit(run, { type: "step", step_key: step.key, status: "complete" });
      }, elapsed);

      elapsed += Math.round(stepDelayMs * 0.5);
    }

    schedule(() => {
      const caseObj = getCases().find((c) => c.case_id === run.caseId);
      if (!caseObj) {
        emit(run, { type: "failed", message_key: "internal" });
        return;
      }
      const chosenPrior = run.priorStudyId ?? caseObj.prior_study_ids[0];
      if (!chosenPrior) {
        emit(run, { type: "failed", message_key: "no_prior" });
        return;
      }
      run.priorStudyId = chosenPrior;
      run.result = buildComparisonResult(run.runId, caseObj, chosenPrior);
      emit(run, { type: "done" });
    }, elapsed);
  }

  return {
    async health() {
      return { status: "ok" };
    },

    async getSession(): Promise<SessionResponse | null> {
      if (!reviewerEmail) return null;
      return {
        reviewer_name: reviewerName,
        email: reviewerEmail,
        role: "Thoracic Radiologist",
        institution: "BioImAgent Thoracic Center",
        auth_method: "mock",
      };
    },

    async createSession(input: SessionRequest): Promise<SessionResponse> {
      reviewerName = input.dev_user?.trim() || DEFAULT_DEMO_REVIEWER;
      reviewerEmail = input.dev_user ? `${input.dev_user.toLowerCase().replace(/\s+/g, ".")}@bioimagent.local` : "demo@bioimagent.local";
      return {
        reviewer_name: reviewerName,
        email: reviewerEmail,
        role: "Demo Clinician",
        institution: "BioImAgent Sandbox",
        auth_method: "demo",
      };
    },

    async loginWithPassword(input: LoginRequest): Promise<SessionResponse> {
      if (input.password.length < 6) {
        throw new AppFailureError(401, "internal", "Invalid email or password.");
      }
      reviewerEmail = input.email.trim().toLowerCase();
      reviewerName = DEFAULT_DEMO_REVIEWER;
      return {
        reviewer_name: reviewerName,
        email: reviewerEmail,
        role: "Thoracic Radiologist",
        institution: "BioImAgent Thoracic Center",
        auth_method: "password",
      };
    },

    async registerAccount(input: RegisterRequest): Promise<SessionResponse> {
      reviewerEmail = input.email.trim().toLowerCase();
      reviewerName = input.reviewer_name.trim() || DEFAULT_DEMO_REVIEWER;
      return {
        reviewer_name: reviewerName,
        email: reviewerEmail,
        role: input.role || "Thoracic Radiologist",
        institution: input.institution || "Clinical Imaging",
        auth_method: "password",
      };
    },

    async deleteSession(): Promise<void> {
      reviewerName = DEFAULT_DEMO_REVIEWER;
      reviewerEmail = null;
    },

    async listCases(): Promise<CaseSummary[]> {
      return getCases().map((c) => ({
        case_id: c.case_id,
        title: c.title,
        current_study_id: c.current_study_id,
        prior_study_ids: c.prior_study_ids,
        reason_for_exam: c.reason_for_exam,
        patient: c.patient ?? null,
      }));
    },

    async getCase(caseId: string): Promise<Case> {
      const found = getCases().find((c) => c.case_id === caseId);
      if (!found) {
        throw new AppFailureError(404, "internal", "Case not found");
      }
      return found;
    },

    async uploadCase(input: UploadCaseInput): Promise<Case> {
      if (input.priorFiles.length === 0 || input.currentFiles.length === 0) {
        throw new AppFailureError(400, "not_comparable", "Select both prior and current study files.");
      }
      const pDate = input.priorDate || "2024-06-01";
      const cDate = input.currentDate || "2025-11-15";
      if (pDate >= cDate && !(pDate === cDate && input.priorModality === "XR")) {
        throw new AppFailureError(
          400,
          "not_comparable",
          "Prior study date must be earlier than current study date.",
        );
      }
      const nextNum = uploadedCases.length + 1;
      const caseId = `UPLOAD-DEMO-0${nextNum}`;
      const priorId = `${caseId.toLowerCase()}-pri`;
      const currentId = `${caseId.toLowerCase()}-cur`;
      const currentSlices = Math.max(1, input.currentFiles.length);
      const priorSlices = input.priorModality === "XR" ? null : Math.max(1, input.priorFiles.length);
      const displayId = input.patientDisplayId.trim() || `PT-0${nextNum}`;

      const created: Case = {
        case_id: caseId,
        title: input.title.trim() || `Uploaded Chest Follow-up (${displayId})`,
        current_study_id: currentId,
        prior_study_ids: [priorId],
        reason_for_exam:
          input.reasonForExam.trim() || "Follow-up chest scan uploaded for longitudinal comparison.",
        patient: {
          display_id: displayId,
          label: input.patientLabel?.trim() || `Patient ${displayId}`,
          age_sex: input.patientAgeSex?.trim() || "De-identified",
          cohort: "Uploaded Study Pair",
          clinical_note: input.reasonForExam.trim() || null,
        },
        studies: [
          {
            study_id: priorId,
            case_id: caseId,
            role: "prior",
            modality: input.priorModality,
            date: pDate,
            description:
              input.priorDescription?.trim() ||
              (input.priorModality === "XR" ? "Prior Chest X-ray" : "Prior Chest CT"),
            slice_count: priorSlices,
            pixel_spacing_mm:
              input.priorModality === "XR"
                ? null
                : [input.pixelSpacingMm ?? 0.7, input.pixelSpacingMm ?? 0.7],
            slice_thickness_mm: input.priorModality === "XR" ? null : (input.sliceThicknessMm ?? 2.5),
          },
          {
            study_id: currentId,
            case_id: caseId,
            role: "current",
            modality: "CT",
            date: cDate,
            description: input.currentDescription?.trim() || "Follow-up Chest CT",
            slice_count: currentSlices,
            pixel_spacing_mm: [input.pixelSpacingMm ?? 0.7, input.pixelSpacingMm ?? 0.7],
            slice_thickness_mm: input.sliceThicknessMm ?? 2.5,
          },
        ],
        prior_report: input.priorReportText?.trim()
          ? {
              study_id: priorId,
              text: input.priorReportText.trim(),
              source: "Uploaded prior report",
            }
          : null,
        slice_map: input.priorModality === "CT" ? buildSliceMap([priorId], currentSlices) : {},
      };
      uploadedCases.unshift(created);
      return created;
    },

    sliceUrl(_studyId: string, _index: number, window: WindowPreset): string {
      return window === "soft" ? PLACEHOLDER_SOFT_URL : PLACEHOLDER_LUNG_URL;
    },

    xrayUrl(_studyId: string): string {
      return PLACEHOLDER_XRAY_URL;
    },

    async startRun(caseId: string, priorStudyId?: string): Promise<RunStarted> {
      const caseObj = getCases().find((c) => c.case_id === caseId);
      if (!caseObj) {
        throw new AppFailureError(404, "internal", "Case not found");
      }
      const runId = `run-mock-${runSeq}`;
      runSeq += 1;
      const failMode = getActiveFailMode();
      const shouldAskChoice = failMode === "two_priors" && caseObj.prior_study_ids.length >= 2;
      const state: MockRunState = {
        runId,
        caseId,
        priorStudyId: shouldAskChoice ? null : (priorStudyId ?? caseObj.prior_study_ids[0] ?? null),
        awaitingPriorChoice: shouldAskChoice,
        result: null,
        listeners: new Set(),
      };
      runs.set(runId, state);
      return { run_id: runId };
    },

    subscribeRunEvents(
      runId: string,
      onEvent: (event: RunEvent) => void,
      onError?: (err: AppFailureError) => void,
    ): () => void {
      const run = runs.get(runId);
      if (!run) {
        schedule(() => onError?.(new AppFailureError(404, "internal")), 10);
        return () => {};
      }
      run.listeners.add(onEvent);
      runFullSequence(run, 0);
      return () => {
        run.listeners.delete(onEvent);
      };
    },

    async choosePrior(runId: string, priorStudyId: string): Promise<RunStarted> {
      const run = runs.get(runId);
      if (!run) {
        throw new AppFailureError(404, "internal");
      }
      run.priorStudyId = priorStudyId;
      run.awaitingPriorChoice = false;
      schedule(() => {
        emit(run, { type: "step", step_key: "prior_found", status: "complete" });
        runFullSequence(run, 2);
      }, 40);
      return { run_id: runId };
    },

    async getRunResult(runId: string): Promise<ComparisonResult> {
      const run = runs.get(runId);
      if (!run || !run.result) {
        throw new AppFailureError(404, "internal");
      }
      return run.result;
    },

    async submitReview(runId: string, decisions: ReviewDecision[]): Promise<SavedReport> {
      const run = runs.get(runId);
      if (!run || !run.result) {
        throw new AppFailureError(404, "internal");
      }
      const res = run.result;
      const decisionMap = new Map(decisions.map((d) => [d.finding_id, d]));

      const included: IncludedFinding[] = [];
      let rejectedCount = 0;

      for (const finding of res.findings) {
        const dec = decisionMap.get(finding.finding_id);
        if (!dec) {
          throw new AppFailureError(422, "internal", "Missing decision");
        }
        if (dec.action === "reject") {
          rejectedCount += 1;
          continue;
        }
        const finalText =
          dec.action === "edit" ? (dec.edited_text ?? "").trim() : finding.detail;
        if (!finalText) {
          throw new AppFailureError(422, "internal", "Empty text");
        }
        included.push({
          finding_id: finding.finding_id,
          title: finding.title,
          change_type: finding.change_type,
          change_label: CHANGE_META[finding.change_type].label,
          action: dec.action === "edit" ? "edited" : "accepted",
          final_text: finalText,
          evidence: finding.evidence,
          measurement: res.comparison_type === "xr_ct" ? null : finding.measurement ?? null,
        });
      }

      const caseObj = getCases().find((c) => c.case_id === res.case_id);
      const currentStudy = caseObj?.studies.find((s) => s.study_id === res.current_study_id);
      const priorStudy = caseObj?.studies.find((s) => s.study_id === res.prior_study_id);

      const reportId = `rpt-mock-${reportSeq}`;
      reportSeq += 1;
      const report: SavedReport = {
        report_id: reportId,
        run_id: res.run_id,
        case_id: res.case_id,
        saved_at: new Date().toISOString(),
        reviewer_name: reviewerName,
        comparison_type: res.comparison_type,
        studies: {
          current: {
            type: currentStudy?.modality === "XR" ? "Chest X-ray" : "Chest CT",
            date: currentStudy?.date ?? "",
          },
          prior: {
            type: priorStudy?.modality === "XR" ? "Chest X-ray" : "Chest CT",
            date: priorStudy?.date ?? "",
          },
        },
        comparability_note: res.comparability_note,
        included,
        rejected_count: rejectedCount,
        held_back: res.held_back,
        disclaimer: buildReportDisclaimer(reviewerName),
      };
      reports.set(reportId, report);
      return report;
    },

    async speakRun(_runId: string): Promise<Blob> {
      // Trigger clean browser speechSynthesis fallback in mock mode
      throw new AppFailureError(503, "analysis_unavailable");
    },

    async getReport(reportId: string): Promise<SavedReport> {
      const report = reports.get(reportId);
      if (!report) {
        throw new AppFailureError(404, "internal");
      }
      return report;
    },

    async ask(input: AskRequest): Promise<AskResponse> {
      const q = input.question.trim().toLowerCase();
      if (!q) {
        return {
          kind: "rephrase",
          message: "Ask a short question about these scans or changes.",
        };
      }
      if (q.includes("compare again") || q.includes("run again") || q.includes("re-run")) {
        const started = await this.startRun(input.case_id);
        return {
          kind: "run_started",
          run_id: started.run_id,
          answer: "Starting a fresh comparison now.",
        };
      }
      const run = input.run_id ? runs.get(input.run_id) : undefined;
      if (run?.result) {
        if (q.includes("held") || q.includes("not assessed") || q.includes("unclear")) {
          const item = run.result.held_back[0];
          return {
            kind: "answer",
            answer: item
              ? `${item.title} was held back: ${item.reason}`
              : "No items were held back in this comparison.",
            refs: [],
          };
        }
        const matchB = q.includes("finding b") || q.includes("left lower") || q.includes("b ");
        if (matchB && run.result.findings[1]) {
          const f = run.result.findings[1];
          const refLabel = f.evidence
            .map((e) =>
              typeof e.slice_index === "number"
                ? `${e.study_role === "current" ? "Current" : "Prior"} slice ${e.slice_index + 1}`
                : `${e.study_role === "current" ? "Current" : "Prior"} image`,
            )
            .join(", ");
          return {
            kind: "answer",
            answer: `${f.title} (${CHANGE_META[f.change_type].label}): ${f.detail}`,
            refs: [refLabel],
          };
        }
        const summary = run.result.findings
          .map((f, idx) => `${String.fromCharCode(65 + idx)}: ${CHANGE_META[f.change_type].label} (${f.region})`)
          .join(" · ");
        return {
          kind: "answer",
          answer: `Current review lists ${run.result.findings.length} changes — ${summary}. Select any card to jump to its linked image.`,
          refs: [],
        };
      }
      return {
        kind: "rephrase",
        message: "Select Compare first to generate findings, then ask about a specific item or region.",
      };
    },

    async transcribeVoice(_audioBlob: Blob): Promise<Transcript> {
      return {
        text: "Where is finding B located?",
      };
    },
  };
}
