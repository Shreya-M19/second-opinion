import { useEffect } from "react";
import { AgenticFlowDiagram } from "../components/AgenticFlowDiagram";
import { GoogleColorBar } from "../components/BrandPanel";
import { ChangesPanel } from "../components/ChangesPanel";
import { CommandBar } from "../components/CommandBar";
import { PatientBanner } from "../components/PatientBanner";
import { ReportPreviewModal } from "../components/ReportPreviewModal";
import { ScanViewer } from "../components/ScanViewer";
import { StepBar } from "../components/StepBar";
import { TopBar } from "../components/TopBar";
import { canSaveReview, useWorkspaceStore } from "../store/useWorkspaceStore";
import { formatModalityLabel, formatStudyDate, SHORTCUTS_LIST } from "../utils/copy";
import { downloadReportPdf } from "../utils/pdf";

export function WorkspacePage() {
  const cases = useWorkspaceStore((s) => s.cases);
  const selectedCaseId = useWorkspaceStore((s) => s.selectedCaseId);
  const selectedCase = useWorkspaceStore((s) => s.selectedCase);
  const selectedPriorId = useWorkspaceStore((s) => s.selectedPriorId);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const steps = useWorkspaceStore((s) => s.steps);
  const result = useWorkspaceStore((s) => s.result);
  const decisions = useWorkspaceStore((s) => s.decisions);
  const activeEditId = useWorkspaceStore((s) => s.activeEditId);
  const saving = useWorkspaceStore((s) => s.saving);
  const savedReport = useWorkspaceStore((s) => s.savedReport);
  const workspaceView = useWorkspaceStore((s) => s.workspaceView);
  const leftRailCollapsed = useWorkspaceStore((s) => s.leftRailCollapsed);
  const previewOpen = useWorkspaceStore((s) => s.previewOpen);
  const shortcutsOpen = useWorkspaceStore((s) => s.shortcutsOpen);
  const statusMessage = useWorkspaceStore((s) => s.statusMessage);

  const loadCases = useWorkspaceStore((s) => s.loadCases);
  const selectCase = useWorkspaceStore((s) => s.selectCase);
  const selectPrior = useWorkspaceStore((s) => s.selectPrior);
  const startCompare = useWorkspaceStore((s) => s.startCompare);
  const saveReport = useWorkspaceStore((s) => s.saveReport);
  const setWorkspaceView = useWorkspaceStore((s) => s.setWorkspaceView);
  const toggleLeftRail = useWorkspaceStore((s) => s.toggleLeftRail);
  const setPreviewOpen = useWorkspaceStore((s) => s.setPreviewOpen);
  const setShortcutsOpen = useWorkspaceStore((s) => s.setShortcutsOpen);
  const setStatusMessage = useWorkspaceStore((s) => s.setStatusMessage);
  const cleanupSubscriptions = useWorkspaceStore((s) => s.cleanupSubscriptions);

  const stepSlice = useWorkspaceStore((s) => s.stepSlice);
  const setWindowPreset = useWorkspaceStore((s) => s.setWindowPreset);
  const zoomIn = useWorkspaceStore((s) => s.zoomIn);
  const zoomOut = useWorkspaceStore((s) => s.zoomOut);
  const toggleInvert = useWorkspaceStore((s) => s.toggleInvert);
  const resetViewer = useWorkspaceStore((s) => s.resetViewer);
  const toggleMarks = useWorkspaceStore((s) => s.toggleMarks);
  const toggleCurrentOnly = useWorkspaceStore((s) => s.toggleCurrentOnly);

  useEffect(() => {
    void loadCases();
    return () => {
      cleanupSubscriptions();
    };
  }, [loadCases, cleanupSubscriptions]);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;

      switch (e.key) {
        case "ArrowUp":
        case "k":
        case "K":
          e.preventDefault();
          stepSlice(-1);
          break;
        case "ArrowDown":
        case "j":
        case "J":
          e.preventDefault();
          stepSlice(1);
          break;
        case "1":
          setWindowPreset("lung");
          break;
        case "2":
          setWindowPreset("soft");
          break;
        case "+":
        case "=":
          zoomIn();
          break;
        case "-":
        case "_":
          zoomOut();
          break;
        case "0":
          resetViewer();
          break;
        case "m":
        case "M":
          toggleMarks();
          break;
        case "l":
        case "L":
          toggleCurrentOnly();
          break;
        case "i":
        case "I":
          toggleInvert();
          break;
        case "?":
          setShortcutsOpen(true);
          break;
        case "Escape":
          setShortcutsOpen(false);
          break;
        default:
          break;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    stepSlice,
    setWindowPreset,
    zoomIn,
    zoomOut,
    toggleInvert,
    resetViewer,
    toggleMarks,
    toggleCurrentOnly,
    setShortcutsOpen,
  ]);

  const currentStudy = selectedCase?.studies.find(
    (s) => s.study_id === selectedCase.current_study_id,
  );
  const priorStudies =
    selectedCase?.studies.filter((s) => s.role === "prior") ?? [];
  const activePriorStudy =
    priorStudies.find((s) => s.study_id === selectedPriorId) ?? priorStudies[0];

  const canSave = canSaveReview({
    runStatus,
    result,
    decisions,
    activeEditId,
    saving,
  });
  const decidedCount =
    result?.findings.filter((f) => Boolean(decisions[f.finding_id])).length ?? 0;
  const hasAllDecisions =
    Boolean(result) &&
    (result?.findings.every((f) => Boolean(decisions[f.finding_id])) ?? false);
  const hasSavedReport = savedReport !== null;
  const hasRunBefore = runStatus === "review" || runStatus === "saved" || runStatus === "failed";

  const handleDownload = () => {
    if (!savedReport) return;
    const filename = downloadReportPdf(savedReport);
    setStatusMessage(`Downloaded ${filename}.`);
  };

  return (
    <div className="h-screen bg-light-bg text-light-text flex flex-col overflow-hidden">
      <TopBar caseTitle={selectedCase?.title ?? "Chest CT · Demo case"} />
      <PatientBanner
        caseId={selectedCase?.case_id}
        patient={selectedCase?.patient}
        priorModality={activePriorStudy?.modality}
        priorDate={activePriorStudy?.date}
        currentModality={currentStudy?.modality}
        currentDate={currentStudy?.date}
        reasonForExam={selectedCase?.reason_for_exam}
        mode="workspace"
      />
      <StepBar runStatus={runStatus} hasDecisions={hasAllDecisions} />

      {/* Main Workspace Grid */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Study Rail (220px expanded / 56px collapsed) */}
        {leftRailCollapsed ? (
          <aside
            className="w-14 shrink-0 bg-light-surface border-r border-light-border hidden lg:flex flex-col items-center py-3 gap-3"
            aria-label="Study selection rail collapsed"
          >
            <button
              type="button"
              onClick={toggleLeftRail}
              aria-label="Expand study rail"
              className="w-8 h-8 rounded-md border border-light-border-strong bg-light-subtle text-light-muted hover:text-light-text hover:bg-slate-200/60 flex items-center justify-center transition-colors"
            >
              ›
            </button>
          </aside>
        ) : (
          <aside
            className="w-full lg:w-[220px] shrink-0 bg-light-surface border-b lg:border-b-0 lg:border-r border-light-border flex flex-col min-h-0 overflow-y-auto so-scroll p-3.5 space-y-3.5"
            aria-label="Study selection"
          >
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-light-text tracking-tight">Studies</span>
                <button
                  type="button"
                  onClick={toggleLeftRail}
                  aria-label="Collapse study rail"
                  className="hidden lg:flex w-6 h-6 rounded-md text-light-muted hover:text-light-text hover:bg-light-subtle items-center justify-center transition-colors"
                >
                  ‹
                </button>
              </div>
              <GoogleColorBar className="h-1 w-16" />
            </div>

            {cases.length > 1 && (
              <div className="space-y-1">
                <label htmlFor="case-select" className="block text-[11px] font-semibold text-light-muted">
                  Case
                </label>
                <select
                  id="case-select"
                  value={selectedCaseId ?? ""}
                  onChange={(e) => void selectCase(e.target.value)}
                  className="w-full h-8.5 py-1.5 px-2.5 rounded-md bg-light-subtle border border-light-border-strong text-xs font-medium text-light-text focus:bg-white focus:border-primary transition-colors"
                >
                  {cases.map((c) => (
                    <option key={c.case_id} value={c.case_id}>
                      {c.case_id} · {c.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Current study card (Google Blue accent) */}
            {currentStudy && (
              <div className="space-y-1.5">
                <div className="text-[10px] font-bold text-[#185ABC] uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#4285F4]" aria-hidden="true" />
                  <span>Current study</span>
                </div>
                <div className="rounded-lg border-l-4 border-l-[#4285F4] border border-[#AECBFA] bg-[#F4F8FF] p-2.5 space-y-1 shadow-card">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-light-text">
                      {formatModalityLabel(currentStudy.modality)}
                    </span>
                    <span className="px-1.5 py-0.5 rounded-full bg-primary-soft text-primary border border-[#AECBFA] text-[10px] font-semibold">
                      Follow-up
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-light-muted">
                    <span>{formatStudyDate(currentStudy.date)}</span>
                    <span className="font-medium">
                      {currentStudy.slice_count ? `${currentStudy.slice_count} slices` : "Single view"}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Compare with list (Google Green accent) */}
            <div className="space-y-1.5">
              <div className="text-[10px] font-bold text-[#137333] uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#34A853]" aria-hidden="true" />
                <span>Compare with</span>
              </div>
              {priorStudies.length > 0 ? (
                <div className="space-y-1.5">
                  {priorStudies.map((prior) => {
                    const selected = prior.study_id === selectedPriorId;
                    return (
                      <button
                        key={prior.study_id}
                        type="button"
                        onClick={() => selectPrior(prior.study_id)}
                        aria-pressed={selected}
                        className={`w-full text-left rounded-lg p-2.5 border transition-all space-y-1 ${
                          selected
                            ? "border-l-4 border-l-[#34A853] border-[#A8DAB5] bg-[#F2FAF4] text-light-text shadow-card"
                            : "border-light-border bg-light-subtle text-light-muted hover:text-light-text hover:bg-white"
                        }`}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-xs font-bold text-light-text">
                            {formatModalityLabel(prior.modality)}
                          </span>
                          {selected && (
                            <span className="px-1.5 py-0.5 rounded-full bg-[#E6F4EA] text-[#137333] text-[10px] font-semibold">
                              Prior
                            </span>
                          )}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-light-muted">
                          <span>{formatStudyDate(prior.date)}</span>
                          <span className="font-medium">
                            {prior.slice_count ? `${prior.slice_count} slices` : "Single view"}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-light-muted">No earlier scan listed.</div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void startCompare()}
              disabled={!selectedCase || runStatus === "running"}
              data-testid="left-compare-button"
              className="w-full h-9 rounded-md bg-primary hover:bg-primary-hover disabled:opacity-45 text-white text-xs font-semibold shadow-sm transition-colors"
            >
              {runStatus === "running"
                ? "Comparing…"
                : hasRunBefore
                  ? "Compare again"
                  : "Compare"}
            </button>

            {selectedCase?.reason_for_exam && (
              <div className="pt-3 border-t border-light-border space-y-1">
                <div className="text-[10px] font-bold text-[#8D4B00] uppercase tracking-wider flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-[#FBBC05]" aria-hidden="true" />
                  <span>Reason for exam</span>
                </div>
                <p className="text-xs text-light-muted leading-relaxed bg-[#FFFDF5] rounded-md p-2.5 border border-[#FDE293]">
                  {selectedCase.reason_for_exam}
                </p>
              </div>
            )}

            {/* Agentic Orchestration Quick Card in Left Rail */}
            <div className="pt-3 border-t border-light-border space-y-1.5">
              <div className="text-[10px] font-bold text-[#B31412] uppercase tracking-wider flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-[#EA4335]" aria-hidden="true" />
                <span>Agentic pipeline</span>
              </div>
              <div className="rounded-lg border border-light-border bg-light-subtle p-2.5 space-y-1.5 text-[11px] text-light-muted">
                <p className="leading-snug">
                  Google ADK Coordinator delegates Parallel Scan Readers, Caliper Runner, QA Verifier Loop & Human Gate.
                </p>
                <button
                  type="button"
                  onClick={() => setWorkspaceView(workspaceView === "agentic" ? "scans" : "agentic")}
                  className="text-primary font-semibold hover:underline"
                >
                  {workspaceView === "agentic" ? "← Back to scan viewer" : "Inspect live flow graph →"}
                </button>
              </div>
            </div>
          </aside>
        )}

        {/* Center Scan Viewer OR Live Agentic Flow Diagram + Command Bar */}
        <main
          data-testid="viewer-column"
          className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
        >
          {workspaceView === "scans" ? (
            <ScanViewer />
          ) : (
            <div className="flex-1 min-h-0 overflow-y-auto so-scroll p-4 sm:p-5 bg-light-bg space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-bold text-light-text">
                    Live Multi-Agent Comparison & Safety Verification Architecture
                  </h2>
                  <p className="text-xs text-light-muted">
                    Real-time Google ADK execution graph for {selectedCase?.case_id ?? "active study"} — click any agent node to inspect its tools and deterministic guardrails.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setWorkspaceView("scans")}
                  className="px-3 py-1.5 rounded-md bg-white border border-light-border-strong text-xs font-semibold text-light-text hover:bg-light-subtle shadow-sm"
                >
                  ← Return to side-by-side scans
                </button>
              </div>

              <AgenticFlowDiagram
                runStatus={runStatus}
                steps={steps}
                findingsCount={result?.findings.length ?? 0}
                heldBackCount={result?.held_back.length ?? 0}
                decidedCount={decidedCount}
              />
            </div>
          )}
          <CommandBar />
        </main>

        {/* Right Panel: What changed? + Agentic Flow Tab */}
        <ChangesPanel />
      </div>

      {/* Bottom Footer Bar with Google 4-Color Status Indicator */}
      <footer className="h-12 shrink-0 px-4 bg-light-surface border-t border-light-border flex items-center justify-between gap-4">
        <div
          role="status"
          aria-live="polite"
          className="text-xs text-light-muted font-medium truncate flex items-center gap-2"
          data-testid="workspace-status"
        >
          <span className="inline-flex items-center gap-0.5 shrink-0" aria-hidden="true">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4285F4]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#EA4335]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#FBBC05]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#34A853]" />
          </span>
          <span className="truncate">{statusMessage}</span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!hasSavedReport}
            title={hasSavedReport ? undefined : "Save the report first."}
            onClick={() => setPreviewOpen(true)}
            className="h-8 px-3 rounded-md border border-light-border-strong bg-white text-light-text hover:bg-light-subtle disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold transition-colors"
          >
            Preview report
          </button>
          <button
            type="button"
            disabled={!hasSavedReport}
            title={hasSavedReport ? undefined : "Save the report first."}
            onClick={handleDownload}
            className="h-8 px-3 rounded-md border border-light-border-strong bg-white text-light-text hover:bg-light-subtle disabled:opacity-45 disabled:cursor-not-allowed text-xs font-semibold transition-colors"
          >
            Download report
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={() => void saveReport()}
            data-testid="save-report-button"
            className="h-8 px-4 rounded-md bg-primary hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-semibold shadow-sm transition-colors"
          >
            {saving ? "Saving…" : hasSavedReport ? "Report saved" : "Save report"}
          </button>
        </div>
      </footer>

      {previewOpen && savedReport && (
        <ReportPreviewModal
          report={savedReport}
          onClose={() => setPreviewOpen(false)}
          onDownloaded={(filename) => setStatusMessage(`Downloaded ${filename}.`)}
        />
      )}

      {shortcutsOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shortcuts-title"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-xl bg-light-surface border border-light-border p-5 space-y-4 shadow-elevated"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="shortcuts-title" className="text-sm font-bold text-light-text">
                Viewer controls & shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Close shortcuts"
                className="text-light-muted hover:text-light-text text-lg leading-none px-1.5 py-0.5 rounded hover:bg-light-subtle"
              >
                ×
              </button>
            </div>
            <dl className="divide-y divide-light-border text-xs">
              {SHORTCUTS_LIST.map((item) => (
                <div key={item.key} className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-light-muted font-medium">{item.action}</dt>
                  <dd className="px-2 py-0.5 rounded-md bg-light-subtle border border-light-border-strong text-light-text font-semibold whitespace-nowrap">
                    {item.key}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </div>
      )}
    </div>
  );
}
