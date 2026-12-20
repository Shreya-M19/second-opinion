import { create } from "zustand";
import { api } from "../api";
import type {
  AskResponse,
  Case,
  CaseSummary,
  ComparisonResult,
  FailureMessageKey,
  PriorChoiceOption,
  ReviewDecision,
  RunEvent,
  RunStepKey,
  SavedReport,
  UploadCaseInput,
  WindowPreset,
} from "../api/types";
import { AppFailureError } from "../api/types";
import { authAdapter, type AuthUser } from "../auth";
import type { RegisterAccountInput } from "../auth/types";
import { getFailureText, RUN_STEPS } from "../utils/copy";

export type RunStatus = "idle" | "running" | "needs_choice" | "review" | "saved" | "failed";
export type StepStatus = "pending" | "active" | "complete";
export type RightTab = "changes" | "agentic" | "prior_report" | "details";
export type WorkspaceCenterView = "scans" | "agentic";
export type DecisionAction = "accept" | "edit" | "reject";

export interface CardDecisionState {
  action: DecisionAction;
  editedText: string;
}

function initialSteps(): Record<RunStepKey, StepStatus> {
  return {
    received: "pending",
    prior_found: "pending",
    scans_read: "pending",
    compared: "pending",
    evidence_checked: "pending",
  };
}

let activeUnsubscribe: (() => void) | null = null;

function clearRunSubscription() {
  if (activeUnsubscribe) {
    activeUnsubscribe();
    activeUnsubscribe = null;
  }
}

export function canSaveReview(state: {
  runStatus: RunStatus;
  result: ComparisonResult | null;
  decisions: Record<string, CardDecisionState>;
  activeEditId: string | null;
  saving: boolean;
}): boolean {
  if (state.runStatus !== "review" || !state.result) return false;
  if (state.activeEditId !== null || state.saving) return false;
  if (state.result.findings.length === 0) return true;
  return state.result.findings.every((finding) => {
    const dec = state.decisions[finding.finding_id];
    if (!dec) return false;
    if (dec.action === "edit") {
      return dec.editedText.trim().length > 0;
    }
    return true;
  });
}

function mapPriorSlice(caseObj: Case | null, currentSlice: number, priorStudyId: string | null): number {
  if (!caseObj || !priorStudyId) return currentSlice;
  const prior = caseObj.studies.find((s) => s.study_id === priorStudyId);
  if (!prior || prior.modality === "XR") return 0;
  const priorMap = caseObj.slice_map?.[priorStudyId];
  const maxIdx = Math.max(0, (prior.slice_count ?? 1) - 1);
  if (priorMap && typeof priorMap[currentSlice] === "number") {
    return Math.min(maxIdx, Math.max(0, priorMap[currentSlice]));
  }
  return Math.min(maxIdx, Math.max(0, currentSlice));
}

export interface WorkspaceState {
  // Auth
  user: AuthUser | null;
  authReady: boolean;
  authLoading: boolean;
  authError: string | null;

  // Cases
  cases: CaseSummary[];
  casesLoading: boolean;
  selectedCaseId: string | null;
  selectedCase: Case | null;
  selectedPriorId: string | null;

  // Run
  runId: string | null;
  runStatus: RunStatus;
  steps: Record<RunStepKey, StepStatus>;
  priorOptions: PriorChoiceOption[];
  failureKey: FailureMessageKey | null;

  // Review
  result: ComparisonResult | null;
  decisions: Record<string, CardDecisionState>;
  activeEditId: string | null;
  editDraft: string;
  editError: string | null;
  activeFindingId: string | null;
  saving: boolean;
  savedReport: SavedReport | null;

  // Viewer
  currentSlice: number;
  priorSlice: number;
  windowPreset: WindowPreset;
  zoom: number;
  panX: number;
  panY: number;
  invert: boolean;
  showMarks: boolean;
  currentOnly: boolean;

  // Layout / Panels
  workspaceView: WorkspaceCenterView;
  leftRailCollapsed: boolean;
  rightPanelCollapsed: boolean;
  rightTab: RightTab;
  previewOpen: boolean;
  shortcutsOpen: boolean;

  // Ask & Voice
  askInput: string;
  askLoading: boolean;
  askResponse: AskResponse | null;
  isRecording: boolean;
  isSpeaking: boolean;
  isMuted: boolean;

  // Status line (aria-live)
  statusMessage: string;

  // Actions
  initAuth: () => Promise<void>;
  signInWithEmail: (email: string, password: string) => Promise<boolean>;
  registerWithEmail: (input: RegisterAccountInput) => Promise<boolean>;
  signInWithGoogle: () => Promise<boolean>;
  signInDemo: () => Promise<boolean>;
  signOut: () => Promise<void>;
  clearAuthError: () => void;

  loadCases: (preferredCaseId?: string) => Promise<void>;
  selectCase: (caseId: string) => Promise<void>;
  selectPrior: (priorStudyId: string) => void;
  uploadCase: (input: UploadCaseInput) => Promise<Case>;

  startCompare: () => Promise<void>;
  choosePrior: (priorStudyId: string) => Promise<void>;
  retryCompare: () => Promise<void>;
  cleanupSubscriptions: () => void;

  setDecision: (findingId: string, action: "accept" | "reject") => void;
  startEdit: (findingId: string) => void;
  updateEditDraft: (text: string) => void;
  confirmEdit: (findingId: string) => boolean;
  cancelEdit: () => void;
  focusFinding: (findingId: string) => void;
  saveReport: () => Promise<void>;

  setSlice: (sliceIndex: number) => void;
  stepSlice: (delta: number) => void;
  setWindowPreset: (preset: WindowPreset) => void;
  zoomIn: () => void;
  zoomOut: () => void;
  panBy: (dx: number, dy: number) => void;
  toggleInvert: () => void;
  resetViewer: () => void;
  toggleMarks: () => void;
  toggleCurrentOnly: () => void;

  setWorkspaceView: (view: WorkspaceCenterView) => void;
  toggleLeftRail: () => void;
  toggleRightPanel: () => void;
  setRightTab: (tab: RightTab) => void;
  setPreviewOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;

  setAskInput: (value: string) => void;
  submitAsk: (question?: string) => Promise<void>;
  dismissAskResponse: () => void;
  setRecording: (recording: boolean) => void;
  setSpeaking: (speaking: boolean) => void;
  toggleMute: () => void;
  setStatusMessage: (message: string) => void;

  resetForTests: () => void;
}

const DEFAULT_DATA_STATE = {
  cases: [] as CaseSummary[],
  casesLoading: false,
  selectedCaseId: null as string | null,
  selectedCase: null as Case | null,
  selectedPriorId: null as string | null,
  runId: null as string | null,
  runStatus: "idle" as RunStatus,
  steps: initialSteps(),
  priorOptions: [] as PriorChoiceOption[],
  failureKey: null as FailureMessageKey | null,
  result: null as ComparisonResult | null,
  decisions: {} as Record<string, CardDecisionState>,
  activeEditId: null as string | null,
  editDraft: "",
  editError: null as string | null,
  activeFindingId: null as string | null,
  saving: false,
  savedReport: null as SavedReport | null,
  currentSlice: 0,
  priorSlice: 0,
  windowPreset: "lung" as WindowPreset,
  zoom: 1,
  panX: 0,
  panY: 0,
  invert: false,
  showMarks: true,
  currentOnly: false,
  workspaceView: "scans" as WorkspaceCenterView,
  leftRailCollapsed: false,
  rightPanelCollapsed: false,
  rightTab: "changes" as RightTab,
  previewOpen: false,
  shortcutsOpen: false,
  askInput: "",
  askLoading: false,
  askResponse: null as AskResponse | null,
  isRecording: false,
  isSpeaking: false,
  isMuted: false,
  statusMessage: "Select studies and choose Compare to begin.",
};

function attachEventStream(
  runId: string,
  set: (partial: Partial<WorkspaceState> | ((s: WorkspaceState) => Partial<WorkspaceState>)) => void,
  get: () => WorkspaceState,
) {
  clearRunSubscription();
  activeUnsubscribe = api.subscribeRunEvents(
    runId,
    (event: RunEvent) => {
      if (get().runId !== runId) return;

      if (event.type === "step" && event.step_key && event.status) {
        const stepKey = event.step_key;
        const stepMeta = RUN_STEPS.find((s) => s.key === stepKey);
        set((state) => ({
          steps: {
            ...state.steps,
            [stepKey]: event.status === "complete" ? "complete" : "active",
          },
          statusMessage: stepMeta ? stepMeta.label : state.statusMessage,
        }));
        return;
      }

      if (event.type === "needs_choice") {
        set({
          runStatus: "needs_choice",
          priorOptions: event.options ?? [],
          statusMessage: "Choose which earlier scan to compare.",
        });
        return;
      }

      if (event.type === "failed") {
        const key: FailureMessageKey = event.message_key ?? "internal";
        set({
          runStatus: "failed",
          failureKey: key,
          statusMessage: getFailureText(key),
        });
        return;
      }

      if (event.type === "done") {
        void (async () => {
          try {
            const comparison = await api.getRunResult(runId);
            if (get().runId !== runId) return;
            const firstFinding = comparison.findings[0] ?? null;
            const currentEvidence = firstFinding?.evidence.find((e) => e.study_role === "current");
            const nextSlice =
              typeof currentEvidence?.slice_index === "number"
                ? currentEvidence.slice_index
                : get().currentSlice;

            set({
              runStatus: "review",
              result: comparison,
              selectedPriorId: comparison.prior_study_id,
              decisions: {},
              activeEditId: null,
              editDraft: "",
              editError: null,
              activeFindingId: firstFinding?.finding_id ?? null,
              currentSlice: nextSlice,
              priorSlice: mapPriorSlice(get().selectedCase, nextSlice, comparison.prior_study_id),
              steps: {
                received: "complete",
                prior_found: "complete",
                scans_read: "complete",
                compared: "complete",
                evidence_checked: "complete",
              },
              statusMessage: `${comparison.findings.length} changes ready for your review.`,
            });
          } catch (err) {
            const key = err instanceof AppFailureError ? err.messageKey : "internal";
            set({
              runStatus: "failed",
              failureKey: key,
              statusMessage: getFailureText(key),
            });
          }
        })();
      }
    },
    (err) => {
      if (get().runId !== runId) return;
      set({
        runStatus: "failed",
        failureKey: err.messageKey,
        statusMessage: getFailureText(err.messageKey),
      });
    },
  );
}

export const useWorkspaceStore = create<WorkspaceState>((set, get) => ({
  user: null,
  authReady: false,
  authLoading: false,
  authError: null,
  ...DEFAULT_DATA_STATE,

  async initAuth() {
    if (get().authReady) return;
    try {
      const restored = await authAdapter.restoreSession();
      set({ user: restored, authReady: true });
    } catch {
      set({ user: null, authReady: true });
    }
  },

  async signInWithEmail(email: string, password: string) {
    set({ authLoading: true, authError: null });
    try {
      const user = await authAdapter.signInWithEmail(email, password);
      set({ user, authLoading: false, authReady: true, authError: null });
      return true;
    } catch (err) {
      set({
        authLoading: false,
        authError: err instanceof Error ? err.message : "Could not sign in. Try again.",
      });
      return false;
    }
  },

  async registerWithEmail(input: RegisterAccountInput) {
    set({ authLoading: true, authError: null });
    try {
      const user = await authAdapter.registerWithEmail(input);
      set({ user, authLoading: false, authReady: true, authError: null });
      return true;
    } catch (err) {
      set({
        authLoading: false,
        authError: err instanceof Error ? err.message : "Could not create account. Try again.",
      });
      return false;
    }
  },

  async signInWithGoogle() {
    set({ authLoading: true, authError: null });
    try {
      const user = await authAdapter.signInWithGoogle();
      set({ user, authLoading: false, authReady: true, authError: null });
      return true;
    } catch (err) {
      set({
        authLoading: false,
        authError: err instanceof Error ? err.message : "Google sign-in could not be completed. Try again.",
      });
      return false;
    }
  },

  async signInDemo() {
    set({ authLoading: true, authError: null });
    try {
      const user = await authAdapter.signInDemo();
      set({ user, authLoading: false, authReady: true, authError: null });
      return true;
    } catch (err) {
      set({
        authLoading: false,
        authError: err instanceof Error ? err.message : "Demo sign-in could not be completed. Try again.",
      });
      return false;
    }
  },

  async signOut() {
    clearRunSubscription();
    await authAdapter.signOut();
    set({
      user: null,
      authError: null,
      ...DEFAULT_DATA_STATE,
    });
  },

  clearAuthError() {
    set({ authError: null });
  },

  async loadCases(preferredCaseId?: string) {
    set({ casesLoading: true });
    try {
      const list = await api.listCases();
      set({ cases: list, casesLoading: false });
      const targetId =
        preferredCaseId ??
        get().selectedCaseId ??
        list[0]?.case_id ??
        null;
      if (targetId) {
        await get().selectCase(targetId);
      }
    } catch (err) {
      const key = err instanceof AppFailureError ? err.messageKey : "internal";
      set({
        casesLoading: false,
        statusMessage: getFailureText(key),
      });
    }
  },

  async selectCase(caseId: string) {
    clearRunSubscription();
    try {
      const details = await api.getCase(caseId);
      const current = details.studies.find((s) => s.study_id === details.current_study_id);
      const priorId = details.prior_study_ids[0] ?? null;
      const midSlice = current?.slice_count ? Math.floor(current.slice_count / 2) : 0;
      set({
        selectedCaseId: details.case_id,
        selectedCase: details,
        selectedPriorId: priorId,
        runId: null,
        runStatus: "idle",
        steps: initialSteps(),
        priorOptions: [],
        failureKey: null,
        result: null,
        decisions: {},
        activeEditId: null,
        editDraft: "",
        editError: null,
        activeFindingId: null,
        saving: false,
        savedReport: null,
        previewOpen: false,
        askResponse: null,
        currentSlice: midSlice,
        priorSlice: mapPriorSlice(details, midSlice, priorId),
        zoom: 1,
        panX: 0,
        panY: 0,
        invert: false,
        rightTab: "changes",
        statusMessage: `${details.title} loaded. Choose Compare to review changes.`,
      });
    } catch (err) {
      const key = err instanceof AppFailureError ? err.messageKey : "internal";
      set({
        runStatus: "failed",
        failureKey: key,
        statusMessage: getFailureText(key),
      });
    }
  },

  selectPrior(priorStudyId: string) {
    const { selectedCase, currentSlice } = get();
    set({
      selectedPriorId: priorStudyId,
      priorSlice: mapPriorSlice(selectedCase, currentSlice, priorStudyId),
      statusMessage: "Prior scan updated. Choose Compare to run.",
    });
  },

  async uploadCase(input: UploadCaseInput) {
    const created = await api.uploadCase(input);
    const list = await api.listCases();
    set({ cases: list });
    await get().selectCase(created.case_id);
    set({
      statusMessage: `Uploaded ${created.title}. Ready to compare.`,
    });
    return created;
  },

  async startCompare() {
    const { selectedCaseId, selectedPriorId } = get();
    if (!selectedCaseId) return;
    clearRunSubscription();
    set({
      runStatus: "running",
      steps: initialSteps(),
      priorOptions: [],
      failureKey: null,
      result: null,
      decisions: {},
      activeEditId: null,
      editDraft: "",
      editError: null,
      activeFindingId: null,
      savedReport: null,
      previewOpen: false,
      rightTab: "changes",
      rightPanelCollapsed: false,
      statusMessage: "Starting comparison…",
    });
    try {
      const started = await api.startRun(selectedCaseId, selectedPriorId ?? undefined);
      set({ runId: started.run_id });
      attachEventStream(started.run_id, set, get);
    } catch (err) {
      const key = err instanceof AppFailureError ? err.messageKey : "internal";
      set({
        runStatus: "failed",
        failureKey: key,
        statusMessage: getFailureText(key),
      });
    }
  },

  async choosePrior(priorStudyId: string) {
    const { runId, selectedCase, currentSlice } = get();
    if (!runId) return;
    set({
      selectedPriorId: priorStudyId,
      priorSlice: mapPriorSlice(selectedCase, currentSlice, priorStudyId),
      priorOptions: [],
      runStatus: "running",
      statusMessage: "Comparing with selected prior scan…",
    });
    try {
      await api.choosePrior(runId, priorStudyId);
    } catch (err) {
      const key = err instanceof AppFailureError ? err.messageKey : "internal";
      set({
        runStatus: "failed",
        failureKey: key,
        statusMessage: getFailureText(key),
      });
    }
  },

  async retryCompare() {
    await get().startCompare();
  },

  cleanupSubscriptions() {
    clearRunSubscription();
  },

  setDecision(findingId: string, action: "accept" | "reject") {
    set((state) => {
      const existing = state.decisions[findingId];
      const closingEdit = state.activeEditId === findingId;
      return {
        decisions: {
          ...state.decisions,
          [findingId]: {
            action,
            editedText: existing?.editedText ?? "",
          },
        },
        activeEditId: closingEdit ? null : state.activeEditId,
        editDraft: closingEdit ? "" : state.editDraft,
        editError: closingEdit ? null : state.editError,
        statusMessage:
          action === "accept" ? "Finding accepted." : "Finding marked as rejected.",
      };
    });
  },

  startEdit(findingId: string) {
    const { result, decisions } = get();
    const finding = result?.findings.find((f) => f.finding_id === findingId);
    if (!finding) return;
    const existing = decisions[findingId];
    const initialText =
      existing?.action === "edit" && existing.editedText.trim().length > 0
        ? existing.editedText
        : finding.detail;
    set({
      activeEditId: findingId,
      editDraft: initialText,
      editError: null,
      activeFindingId: findingId,
    });
  },

  updateEditDraft(text: string) {
    set({
      editDraft: text.slice(0, 300),
      editError: null,
    });
  },

  confirmEdit(findingId: string) {
    const trimmed = get().editDraft.trim();
    if (!trimmed) {
      set({ editError: "Enter finding text before saving your edit." });
      return false;
    }
    set((state) => ({
      decisions: {
        ...state.decisions,
        [findingId]: {
          action: "edit",
          editedText: trimmed,
        },
      },
      activeEditId: null,
      editDraft: "",
      editError: null,
      statusMessage: "Finding edit saved.",
    }));
    return true;
  },

  cancelEdit() {
    set({
      activeEditId: null,
      editDraft: "",
      editError: null,
    });
  },

  focusFinding(findingId: string) {
    const { result, selectedCase, selectedPriorId } = get();
    const finding = result?.findings.find((f) => f.finding_id === findingId);
    if (!finding) return;
    const currentRef = finding.evidence.find((e) => e.study_role === "current");
    const priorRef = finding.evidence.find((e) => e.study_role === "prior");
    const nextCurrent =
      typeof currentRef?.slice_index === "number" ? currentRef.slice_index : get().currentSlice;
    const nextPrior =
      typeof priorRef?.slice_index === "number"
        ? priorRef.slice_index
        : mapPriorSlice(selectedCase, nextCurrent, selectedPriorId);
    set({
      activeFindingId: findingId,
      currentSlice: nextCurrent,
      priorSlice: nextPrior,
      showMarks: true,
      statusMessage: `Showing ${finding.title} on scan.`,
    });
  },

  async saveReport() {
    const state = get();
    if (!canSaveReview(state) || !state.runId || !state.result) return;
    set({ saving: true, statusMessage: "Saving report…" });
    const decisions: ReviewDecision[] = state.result.findings.map((f) => {
      const dec = state.decisions[f.finding_id];
      if (dec.action === "edit") {
        return {
          finding_id: f.finding_id,
          action: "edit",
          edited_text: dec.editedText.trim(),
        };
      }
      return {
        finding_id: f.finding_id,
        action: dec.action,
      };
    });
    try {
      const report = await api.submitReview(state.runId, decisions);
      set({
        saving: false,
        savedReport: report,
        runStatus: "saved",
        statusMessage: "Report saved. You can preview or download it now.",
      });
    } catch (err) {
      const key = err instanceof AppFailureError ? err.messageKey : "internal";
      set({
        saving: false,
        statusMessage: getFailureText(key),
      });
    }
  },

  setSlice(sliceIndex: number) {
    const { selectedCase, selectedPriorId } = get();
    const current = selectedCase?.studies.find((s) => s.study_id === selectedCase.current_study_id);
    const maxIdx = Math.max(0, (current?.slice_count ?? 1) - 1);
    const clamped = Math.max(0, Math.min(maxIdx, sliceIndex));
    set({
      currentSlice: clamped,
      priorSlice: mapPriorSlice(selectedCase, clamped, selectedPriorId),
    });
  },

  stepSlice(delta: number) {
    get().setSlice(get().currentSlice + delta);
  },

  setWindowPreset(preset: WindowPreset) {
    set({
      windowPreset: preset,
      statusMessage: preset === "lung" ? "Window set to Lung." : "Window set to Soft tissue.",
    });
  },

  zoomIn() {
    set((state) => ({ zoom: Math.min(2.5, Number((state.zoom + 0.25).toFixed(2))) }));
  },

  zoomOut() {
    set((state) => {
      const next = Math.max(0.75, Number((state.zoom - 0.25).toFixed(2)));
      return {
        zoom: next,
        panX: next <= 1 ? 0 : state.panX,
        panY: next <= 1 ? 0 : state.panY,
      };
    });
  },

  panBy(dx: number, dy: number) {
    set((state) => ({
      panX: Math.max(-240, Math.min(240, state.panX + dx)),
      panY: Math.max(-240, Math.min(240, state.panY + dy)),
    }));
  },

  toggleInvert() {
    set((state) => ({
      invert: !state.invert,
      statusMessage: !state.invert ? "Greyscale inverted." : "Standard greyscale restored.",
    }));
  },

  resetViewer() {
    set({
      zoom: 1,
      panX: 0,
      panY: 0,
      invert: false,
      windowPreset: "lung",
      statusMessage: "View reset.",
    });
  },

  toggleMarks() {
    set((state) => ({ showMarks: !state.showMarks }));
  },

  toggleCurrentOnly() {
    set((state) => ({ currentOnly: !state.currentOnly }));
  },

  setWorkspaceView(view: WorkspaceCenterView) {
    set({ workspaceView: view });
  },

  toggleLeftRail() {
    set((state) => ({ leftRailCollapsed: !state.leftRailCollapsed }));
  },

  toggleRightPanel() {
    set((state) => ({ rightPanelCollapsed: !state.rightPanelCollapsed }));
  },

  setRightTab(tab: RightTab) {
    set({ rightTab: tab, rightPanelCollapsed: false });
  },

  setPreviewOpen(open: boolean) {
    set({ previewOpen: open });
  },

  setShortcutsOpen(open: boolean) {
    set({ shortcutsOpen: open });
  },

  setAskInput(value: string) {
    set({ askInput: value.slice(0, 200) });
  },

  async submitAsk(questionOverride?: string) {
    const question = (questionOverride ?? get().askInput).trim();
    const { selectedCaseId, runId } = get();
    if (!question || !selectedCaseId) return;
    set({ askLoading: true, rightTab: "changes", rightPanelCollapsed: false });
    try {
      const response = await api.ask({
        case_id: selectedCaseId,
        run_id: runId ?? null,
        question: question.slice(0, 200),
      });
      if (response.kind === "run_started" && response.run_id) {
        set({
          askLoading: false,
          askInput: "",
          askResponse: response,
          runId: response.run_id,
          runStatus: "running",
          steps: initialSteps(),
          priorOptions: [],
          failureKey: null,
          result: null,
          decisions: {},
          savedReport: null,
          statusMessage: "Starting a new comparison…",
        });
        attachEventStream(response.run_id, set, get);
        return;
      }
      set({
        askLoading: false,
        askInput: "",
        askResponse: response,
        statusMessage: "Answer ready.",
      });
    } catch (err) {
      const key = err instanceof AppFailureError ? err.messageKey : "internal";
      set({
        askLoading: false,
        askResponse: {
          kind: "rephrase",
          message: getFailureText(key),
        },
        statusMessage: getFailureText(key),
      });
    }
  },

  dismissAskResponse() {
    set({ askResponse: null });
  },

  setRecording(recording: boolean) {
    set({ isRecording: recording });
  },

  setSpeaking(speaking: boolean) {
    set({ isSpeaking: speaking });
  },

  toggleMute() {
    set((state) => ({ isMuted: !state.isMuted }));
  },

  setStatusMessage(message: string) {
    set({ statusMessage: message });
  },

  resetForTests() {
    clearRunSubscription();
    set({
      user: null,
      authReady: false,
      authLoading: false,
      authError: null,
      ...DEFAULT_DATA_STATE,
    });
  },
}));
