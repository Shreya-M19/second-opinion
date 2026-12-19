import { useEffect } from "react";
import { ChangesPanel } from "../components/ChangesPanel";
import { CommandBar } from "../components/CommandBar";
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
  const result = useWorkspaceStore((s) => s.result);
  const decisions = useWorkspaceStore((s) => s.decisions);
  const activeEditId = useWorkspaceStore((s) => s.activeEditId);
  const saving = useWorkspaceStore((s) => s.saving);
  const savedReport = useWorkspaceStore((s) => s.savedReport);
  const leftRailCollapsed = useWorkspaceStore((s) => s.leftRailCollapsed);
  const previewOpen = useWorkspaceStore((s) => s.previewOpen);
  const shortcutsOpen = useWorkspaceStore((s) => s.shortcutsOpen);
  const statusMessage = useWorkspaceStore((s) => s.statusMessage);

  const loadCases = useWorkspaceStore((s) => s.loadCases);
  const selectCase = useWorkspaceStore((s) => s.selectCase);
  const selectPrior = useWorkspaceStore((s) => s.selectPrior);
  const startCompare = useWorkspaceStore((s) => s.startCompare);
  const saveReport = useWorkspaceStore((s) => s.saveReport);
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

  const canSave = canSaveReview({
    runStatus,
    result,
    decisions,
    activeEditId,
    saving,
  });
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
    <div className="h-screen bg-dark-bg text-dark-text flex flex-col overflow-hidden">
      <TopBar caseTitle={selectedCase?.title ?? "Chest CT · Demo case"} />
      <StepBar runStatus={runStatus} hasDecisions={hasAllDecisions} />

      {/* Main Workspace Grid */}
      <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
        {/* Left Study Rail (220px expanded / 56px collapsed) */}
        {leftRailCollapsed ? (
          <aside
            className="w-14 shrink-0 bg-dark-surface border-r border-dark-border hidden lg:flex flex-col items-center py-3 gap-3"
            aria-label="Study selection rail collapsed"
          >
            <button
              type="button"
              onClick={toggleLeftRail}
              aria-label="Expand study rail"
              className="w-8 h-8 rounded-sm border border-dark-border bg-dark-surface-2 text-dark-muted hover:text-dark-text flex items-center justify-center"
            >
              ›
            </button>
          </aside>
        ) : (
          <aside
            className="w-full lg:w-[220px] shrink-0 bg-dark-surface border-b lg:border-b-0 lg:border-r border-dark-border flex flex-col min-h-0 overflow-y-auto p-3 space-y-3"
            aria-label="Study selection"
          >
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-dark-text">Studies</span>
              <button
                type="button"
                onClick={toggleLeftRail}
                aria-label="Collapse study rail"
                className="hidden lg:flex w-6 h-6 rounded text-dark-muted hover:text-dark-text hover:bg-dark-surface-2 items-center justify-center"
              >
                ‹
              </button>
            </div>

            {cases.length > 1 && (
              <div className="space-y-1">
                <label htmlFor="case-select" className="block text-[11px] font-medium text-dark-muted">
                  Case
                </label>
                <select
                  id="case-select"
                  value={selectedCaseId ?? ""}
                  onChange={(e) => void selectCase(e.target.value)}
                  className="w-full h-8 px-2 rounded-sm bg-dark-bg border border-dark-border text-xs text-dark-text focus:border-google-blue"
                >
                  {cases.map((c) => (
                    <option key={c.case_id} value={c.case_id}>
                      {c.case_id} · {c.title}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Current study card */}
            {currentStudy && (
              <div className="space-y-1">
                <div className="text-[11px] font-bold text-dark-muted uppercase tracking-wide">
                  Current study
                </div>
                <div className="rounded-sm border border-google-blue bg-dark-surface-2 p-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-dark-text">
                      {formatModalityLabel(currentStudy.modality)}
                    </span>
                    <span className="px-1.5 py-0.5 rounded bg-google-blue/20 text-[#8AB4F8] text-[10px] font-medium">
                      Follow-up
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-dark-muted">
                    <span>{formatStudyDate(currentStudy.date)}</span>
                    <span>
                      {currentStudy.slice_count ? `${currentStudy.slice_count} slices` : "Single view"}
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Compare with list */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-dark-muted uppercase tracking-wide">
                Compare with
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
                        className={`w-full text-left rounded-sm p-2.5 border transition-colors space-y-0.5 ${
                          selected
                            ? "border-google-green bg-google-green/10 text-dark-text"
                            : "border-dark-border bg-dark-bg/60 text-dark-muted hover:text-dark-text"
                        }`}
                      >
                        <div className="text-xs font-bold text-dark-text">
                          {formatModalityLabel(prior.modality)}
                        </div>
                        <div className="flex items-center justify-between text-[11px] text-dark-muted">
                          <span>{formatStudyDate(prior.date)}</span>
                          <span>
                            {prior.slice_count ? `${prior.slice_count} slices` : "Single view"}
                          </span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              ) : (
                <div className="text-xs text-dark-muted">No earlier scan listed.</div>
              )}
            </div>

            <button
              type="button"
              onClick={() => void startCompare()}
              disabled={!selectedCase || runStatus === "running"}
              data-testid="left-compare-button"
              className="w-full h-8 rounded-sm bg-primary hover:bg-primary-hover disabled:opacity-45 text-white text-xs font-medium transition-colors"
            >
              {runStatus === "running"
                ? "Comparing…"
                : hasRunBefore
                  ? "Compare again"
                  : "Compare"}
            </button>

            {selectedCase?.reason_for_exam && (
              <div className="pt-2 border-t border-dark-border space-y-1">
                <div className="text-[11px] font-bold text-dark-muted uppercase tracking-wide">
                  Reason for exam
                </div>
                <p className="text-xs text-dark-muted leading-relaxed">
                  {selectedCase.reason_for_exam}
                </p>
              </div>
            )}
          </aside>
        )}

        {/* Center Scan Viewer + Command Bar */}
        <main
          data-testid="viewer-column"
          className="flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden"
        >
          <ScanViewer />
          <CommandBar />
        </main>

        {/* Right Panel: What changed? */}
        <ChangesPanel />
      </div>

      {/* Bottom Footer Bar (48px) */}
      <footer className="h-12 shrink-0 px-4 bg-dark-surface border-t border-dark-border flex items-center justify-between gap-4">
        <div
          role="status"
          aria-live="polite"
          className="text-xs text-dark-muted truncate"
          data-testid="workspace-status"
        >
          {statusMessage}
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            disabled={!hasSavedReport}
            title={hasSavedReport ? undefined : "Save the report first."}
            onClick={() => setPreviewOpen(true)}
            className="h-8 px-3 rounded-sm border border-dark-border bg-dark-surface-2 text-dark-text hover:bg-dark-border/40 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium transition-colors"
          >
            Preview report
          </button>
          <button
            type="button"
            disabled={!hasSavedReport}
            title={hasSavedReport ? undefined : "Save the report first."}
            onClick={handleDownload}
            className="h-8 px-3 rounded-sm border border-dark-border bg-dark-surface-2 text-dark-text hover:bg-dark-border/40 disabled:opacity-45 disabled:cursor-not-allowed text-xs font-medium transition-colors"
          >
            Download report
          </button>
          <button
            type="button"
            disabled={!canSave}
            onClick={() => void saveReport()}
            data-testid="save-report-button"
            className="h-8 px-3.5 rounded-sm bg-primary hover:bg-primary-hover disabled:opacity-45 disabled:cursor-not-allowed text-white text-xs font-medium transition-colors"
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
          className="fixed inset-0 z-50 bg-black/70 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="shortcuts-title"
          onClick={() => setShortcutsOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-lg bg-dark-surface border border-dark-border p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="shortcuts-title" className="text-sm font-bold text-dark-text">
                Viewer controls & shortcuts
              </h2>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                aria-label="Close shortcuts"
                className="text-dark-muted hover:text-dark-text text-lg leading-none px-1"
              >
                ×
              </button>
            </div>
            <dl className="divide-y divide-dark-border text-xs">
              {SHORTCUTS_LIST.map((item) => (
                <div key={item.key} className="py-2 flex items-center justify-between gap-4">
                  <dt className="text-dark-muted">{item.action}</dt>
                  <dd className="px-2 py-0.5 rounded bg-dark-surface-2 border border-dark-border text-dark-text font-medium whitespace-nowrap">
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
