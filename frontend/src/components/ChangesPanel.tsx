import { useWorkspaceStore } from "../store/useWorkspaceStore";
import {
  AI_DRAFT_LABEL,
  CHANGE_META,
  CROSS_MODALITY_NOTE,
  findingLetter,
  formatEvidenceSummary,
  formatIstDateTime,
  formatMeasurementLine,
  formatModalityLabel,
  formatStudyDate,
  getFailureText,
  getFirstName,
  RUN_STEPS,
} from "../utils/copy";

export function ChangesPanel() {
  const rightTab = useWorkspaceStore((s) => s.rightTab);
  const rightPanelCollapsed = useWorkspaceStore((s) => s.rightPanelCollapsed);
  const selectedCase = useWorkspaceStore((s) => s.selectedCase);
  const selectedPriorId = useWorkspaceStore((s) => s.selectedPriorId);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const steps = useWorkspaceStore((s) => s.steps);
  const priorOptions = useWorkspaceStore((s) => s.priorOptions);
  const failureKey = useWorkspaceStore((s) => s.failureKey);
  const result = useWorkspaceStore((s) => s.result);
  const decisions = useWorkspaceStore((s) => s.decisions);
  const activeEditId = useWorkspaceStore((s) => s.activeEditId);
  const editDraft = useWorkspaceStore((s) => s.editDraft);
  const editError = useWorkspaceStore((s) => s.editError);
  const activeFindingId = useWorkspaceStore((s) => s.activeFindingId);
  const savedReport = useWorkspaceStore((s) => s.savedReport);
  const askResponse = useWorkspaceStore((s) => s.askResponse);

  const setRightTab = useWorkspaceStore((s) => s.setRightTab);
  const toggleRightPanel = useWorkspaceStore((s) => s.toggleRightPanel);
  const startCompare = useWorkspaceStore((s) => s.startCompare);
  const choosePrior = useWorkspaceStore((s) => s.choosePrior);
  const retryCompare = useWorkspaceStore((s) => s.retryCompare);
  const setDecision = useWorkspaceStore((s) => s.setDecision);
  const startEdit = useWorkspaceStore((s) => s.startEdit);
  const updateEditDraft = useWorkspaceStore((s) => s.updateEditDraft);
  const confirmEdit = useWorkspaceStore((s) => s.confirmEdit);
  const cancelEdit = useWorkspaceStore((s) => s.cancelEdit);
  const focusFinding = useWorkspaceStore((s) => s.focusFinding);
  const dismissAskResponse = useWorkspaceStore((s) => s.dismissAskResponse);

  if (rightPanelCollapsed) {
    return (
      <aside className="w-12 shrink-0 bg-dark-surface border-l border-dark-border flex flex-col items-center py-3">
        <button
          type="button"
          onClick={toggleRightPanel}
          aria-label="Expand What changed panel"
          className="w-8 h-8 rounded-sm border border-dark-border bg-dark-surface-2 text-dark-muted hover:text-dark-text flex items-center justify-center"
        >
          ‹
        </button>
      </aside>
    );
  }

  const currentStudy = selectedCase?.studies.find((s) => s.study_id === selectedCase.current_study_id);
  const priorStudy = selectedCase?.studies.find((s) => s.study_id === selectedPriorId);
  const decidedCount =
    result?.findings.filter((f) => Boolean(decisions[f.finding_id])).length ?? 0;

  return (
    <aside
      className="w-[340px] shrink-0 bg-dark-surface border-l border-dark-border flex flex-col min-h-0"
      aria-label="What changed panel"
    >
      {/* Header */}
      <div className="px-4 py-2.5 border-b border-dark-border flex items-center justify-between gap-2 shrink-0">
        <h2 className="text-sm font-bold text-dark-text">What changed?</h2>
        <button
          type="button"
          onClick={toggleRightPanel}
          aria-label="Collapse What changed panel"
          className="w-6 h-6 rounded text-dark-muted hover:text-dark-text hover:bg-dark-surface-2 flex items-center justify-center"
        >
          ›
        </button>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Panel views"
        className="px-3 border-b border-dark-border flex items-center gap-1 shrink-0"
      >
        {(
          [
            { id: "changes", label: "Changes" },
            { id: "prior_report", label: "Prior report" },
            { id: "details", label: "Study details" },
          ] as const
        ).map((tab) => {
          const active = rightTab === tab.id;
          return (
            <button
              key={tab.id}
              role="tab"
              type="button"
              aria-selected={active}
              onClick={() => setRightTab(tab.id)}
              className={`px-2.5 py-2 text-xs font-medium border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? "border-google-blue text-[#8AB4F8]"
                  : "border-transparent text-dark-muted hover:text-dark-text"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto so-scroll p-3 space-y-3">
        {rightTab === "changes" && (
          <>
            {/* Dismissible Ask Answer card */}
            {askResponse && (
              <div
                data-testid="ask-answer-card"
                className="rounded-md border border-google-blue/40 bg-dark-surface-2 p-3 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[11px] font-bold text-[#8AB4F8] uppercase tracking-wide">
                    Answer
                  </span>
                  <button
                    type="button"
                    onClick={dismissAskResponse}
                    aria-label="Dismiss answer"
                    className="text-dark-muted hover:text-dark-text text-xs leading-none px-1"
                  >
                    ×
                  </button>
                </div>
                <p className="text-xs text-dark-text leading-relaxed">
                  {askResponse.answer || askResponse.message}
                </p>
                {askResponse.refs && askResponse.refs.length > 0 && (
                  <p className="text-[11px] text-dark-muted">
                    Evidence: {askResponse.refs.join(" · ")}
                  </p>
                )}
              </div>
            )}

            {/* Idle State */}
            {runStatus === "idle" && (
              <div className="rounded-md border border-dark-border bg-dark-bg/60 p-4 text-center space-y-3">
                <p className="text-xs text-dark-muted leading-relaxed">
                  Select the current and prior studies on the left, then start a comparison to review findings side by side.
                </p>
                <button
                  type="button"
                  onClick={() => void startCompare()}
                  disabled={!selectedCase || !selectedPriorId}
                  className="px-4 py-1.5 rounded-sm bg-primary hover:bg-primary-hover disabled:opacity-45 text-white text-xs font-medium transition-colors"
                >
                  Compare
                </button>
              </div>
            )}

            {/* Running State: 5 live steps */}
            {runStatus === "running" && (
              <div className="rounded-md border border-dark-border bg-dark-bg/60 p-3.5 space-y-3" data-testid="run-progress">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-dark-text">Comparing scans…</span>
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-google-blue border-t-transparent animate-spin" aria-hidden="true" />
                </div>
                <ul className="space-y-2.5">
                  {RUN_STEPS.map((step) => {
                    const status = steps[step.key];
                    return (
                      <li
                        key={step.key}
                        className="flex items-center gap-2.5 text-xs"
                        data-step-status={status}
                      >
                        {status === "complete" ? (
                          <span className="w-4 h-4 rounded-full bg-google-green/20 text-google-green flex items-center justify-center shrink-0">
                            <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" aria-hidden="true">
                              <path d="M2.5 6.2L5 8.6L9.5 3.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>
                        ) : status === "active" ? (
                          <span
                            className="w-4 h-4 rounded-full border-2 border-google-blue border-t-transparent animate-spin shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <span className="w-4 h-4 rounded-full border border-dark-border bg-dark-surface shrink-0 flex items-center justify-center">
                            <span className="w-1.5 h-1.5 rounded-full bg-dark-muted/60" />
                          </span>
                        )}
                        <span
                          className={
                            status === "complete"
                              ? "text-[#81C995]"
                              : status === "active"
                                ? "text-dark-text font-medium"
                                : "text-dark-muted"
                          }
                        >
                          {step.label}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {/* Needs Choice State */}
            {runStatus === "needs_choice" && (
              <div className="rounded-md border border-status-warning/60 bg-dark-bg/80 p-3.5 space-y-3" data-testid="needs-choice-panel">
                <div>
                  <h3 className="text-xs font-bold text-dark-text">Choose an earlier scan</h3>
                  <p className="text-xs text-dark-muted mt-1">
                    More than one earlier scan is available for this case. Select which one to compare.
                  </p>
                </div>
                <div className="space-y-2">
                  {priorOptions.map((opt) => (
                    <button
                      key={opt.prior_study_id}
                      type="button"
                      onClick={() => void choosePrior(opt.prior_study_id)}
                      className="w-full text-left px-3 py-2 rounded-sm border border-dark-border bg-dark-surface-2 hover:border-google-green text-xs text-dark-text font-medium transition-colors"
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Failed State */}
            {runStatus === "failed" && (
              <div
                role="alert"
                data-testid="failure-panel"
                className="rounded-md border border-status-danger/60 bg-status-danger/10 p-3.5 space-y-3"
              >
                <p className="text-xs text-[#FF8A80] font-medium leading-relaxed">
                  {getFailureText(failureKey)}
                </p>
                <button
                  type="button"
                  onClick={() => void retryCompare()}
                  className="px-3 py-1.5 rounded-sm bg-primary hover:bg-primary-hover text-white text-xs font-medium transition-colors"
                >
                  Try again
                </button>
              </div>
            )}

            {/* Review State */}
            {runStatus === "review" && result && (
              <div className="space-y-3" data-testid="review-panel">
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center px-2 py-0.5 rounded bg-status-warning/20 text-[#FDD663] border border-status-warning/40 text-[11px] font-medium">
                      {AI_DRAFT_LABEL}
                    </span>
                    <span className="text-[11px] text-dark-muted tabular-nums">
                      {decidedCount}/{result.findings.length} reviewed · {result.held_back.length} held back
                    </span>
                  </div>
                  {result.findings.length > 0 && (
                    <div
                      className="h-1.5 w-full rounded-full bg-dark-bg overflow-hidden border border-dark-border"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full bg-google-green transition-all duration-200"
                        style={{
                          width: `${Math.round((decidedCount / result.findings.length) * 100)}%`,
                        }}
                      />
                    </div>
                  )}
                </div>

                {result.findings.map((finding, idx) => {
                  const letter = findingLetter(idx);
                  const meta = CHANGE_META[finding.change_type];
                  const decision = decisions[finding.finding_id];
                  const isEditing = activeEditId === finding.finding_id;
                  const isFocused = activeFindingId === finding.finding_id;
                  const sizeLine =
                    result.comparison_type === "xr_ct"
                      ? null
                      : formatMeasurementLine(finding.measurement);
                  const displayedText =
                    decision?.action === "edit" ? decision.editedText : finding.detail;

                  return (
                    <article
                      key={finding.finding_id}
                      data-testid={`finding-card-${letter}`}
                      className={`rounded-md border p-3 space-y-2.5 transition-colors ${
                        isFocused
                          ? "bg-dark-surface-2 border-google-blue"
                          : "bg-dark-bg/70 border-dark-border hover:border-dark-muted/60"
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5 flex-wrap">
                            <span
                              className="w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0"
                              style={{
                                backgroundColor: meta.markStroke,
                                color: meta.tone === "yellow" ? "#202124" : "#FFFFFF",
                              }}
                            >
                              {letter}
                            </span>
                            <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                            {decision && !isEditing && (
                              <span
                                className={`px-1.5 py-0.5 rounded text-[10px] font-medium border ${
                                  decision.action === "reject"
                                    ? "bg-status-danger/15 text-[#FF8A80] border-status-danger/40"
                                    : "bg-status-success/15 text-[#81C995] border-status-success/40"
                                }`}
                              >
                                {decision.action === "accept"
                                  ? "Accepted"
                                  : decision.action === "edit"
                                    ? "Edited"
                                    : "Rejected"}
                              </span>
                            )}
                          </div>
                          <h3 className="text-xs font-bold text-dark-text mt-1.5 leading-snug">
                            {finding.title}
                          </h3>
                        </div>
                      </div>

                      {!isEditing ? (
                        <p className="text-xs text-dark-muted leading-relaxed">{displayedText}</p>
                      ) : (
                        <div className="space-y-1.5">
                          <label htmlFor={`edit-${finding.finding_id}`} className="sr-only">
                            Edit finding {letter}
                          </label>
                          <textarea
                            id={`edit-${finding.finding_id}`}
                            rows={3}
                            maxLength={300}
                            value={editDraft}
                            onChange={(e) => updateEditDraft(e.target.value)}
                            className="w-full rounded-sm bg-dark-bg border border-dark-border p-2 text-xs text-dark-text focus:border-google-blue resize-none"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] text-dark-muted tabular-nums">
                              {editDraft.length}/300
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={cancelEdit}
                                className="px-2 py-1 rounded-sm text-[11px] text-dark-muted hover:text-dark-text border border-dark-border"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => confirmEdit(finding.finding_id)}
                                className="px-2.5 py-1 rounded-sm text-[11px] font-medium bg-primary hover:bg-primary-hover text-white"
                              >
                                Save edit
                              </button>
                            </div>
                          </div>
                          {editError && (
                            <p role="alert" className="text-[11px] text-[#FF8A80]">
                              {editError}
                            </p>
                          )}
                        </div>
                      )}

                      {sizeLine && (
                        <div className="text-[11px] font-medium text-dark-text bg-dark-surface px-2 py-1 rounded border border-dark-border tabular-nums">
                          Size: {sizeLine}
                        </div>
                      )}

                      <div className="text-[11px] text-dark-muted flex items-center justify-between gap-2">
                        <span className="truncate">{formatEvidenceSummary(finding.evidence)}</span>
                        <button
                          type="button"
                          onClick={() => focusFinding(finding.finding_id)}
                          className="text-[11px] font-medium text-[#8AB4F8] hover:underline whitespace-nowrap shrink-0"
                        >
                          Show on scan
                        </button>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-1.5 border-t border-dark-border/60">

                        <div
                          className="flex items-center gap-1"
                          role="group"
                          aria-label={`Decision for finding ${letter}`}
                        >
                          <button
                            type="button"
                            onClick={() => setDecision(finding.finding_id, "reject")}
                            aria-pressed={decision?.action === "reject"}
                            className={`px-2 py-1 rounded-sm text-[11px] font-medium border transition-colors ${
                              decision?.action === "reject"
                                ? "bg-status-danger text-white border-status-danger"
                                : "bg-dark-surface border-dark-border text-dark-muted hover:text-dark-text"
                            }`}
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(finding.finding_id)}
                            aria-pressed={decision?.action === "edit" || isEditing}
                            className={`px-2 py-1 rounded-sm text-[11px] font-medium border transition-colors ${
                              decision?.action === "edit" || isEditing
                                ? "bg-primary text-white border-primary"
                                : "bg-dark-surface border-dark-border text-dark-muted hover:text-dark-text"
                            }`}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDecision(finding.finding_id, "accept")}
                            aria-pressed={decision?.action === "accept"}
                            className={`px-2 py-1 rounded-sm text-[11px] font-medium border transition-colors ${
                              decision?.action === "accept"
                                ? "bg-status-success text-white border-status-success"
                                : "bg-dark-surface border-dark-border text-dark-muted hover:text-dark-text"
                            }`}
                          >
                            Accept
                          </button>
                        </div>
                      </div>
                    </article>
                  );
                })}

                {/* Held-back cards (dashed border) */}
                {result.held_back.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <h3 className="text-[11px] font-bold text-dark-muted uppercase tracking-wide">
                      Not assessed ({result.held_back.length})
                    </h3>
                    {result.held_back.map((item, idx) => (
                      <div
                        key={`${item.title}-${idx}`}
                        data-testid="held-back-card"
                        className="rounded-md border border-dashed border-dark-muted/60 bg-dark-bg/40 p-3 space-y-1"
                      >
                        <div className="text-xs font-medium text-dark-text">{item.title}</div>
                        <p className="text-[11px] text-dark-muted leading-relaxed">{item.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Saved State (read-only) */}
            {runStatus === "saved" && result && savedReport && (
              <div className="space-y-3" data-testid="saved-panel">
                <div className="rounded-md border border-status-success/50 bg-status-success/10 p-3 space-y-1">
                  <div className="text-xs font-bold text-[#81C995]">
                    Reviewed by {getFirstName(savedReport.reviewer_name)}
                  </div>
                  <div className="text-[11px] text-dark-muted">
                    Saved {formatIstDateTime(savedReport.saved_at)}
                  </div>
                </div>

                {result.findings.map((finding, idx) => {
                  const letter = findingLetter(idx);
                  const meta = CHANGE_META[finding.change_type];
                  const decision = decisions[finding.finding_id];
                  const isRejected = decision?.action === "reject";
                  const finalText =
                    decision?.action === "edit" ? decision.editedText : finding.detail;
                  const sizeLine =
                    result.comparison_type === "xr_ct"
                      ? null
                      : formatMeasurementLine(finding.measurement);

                  return (
                    <div
                      key={finding.finding_id}
                      className={`rounded-md border p-3 space-y-1.5 ${
                        isRejected
                          ? "border-dark-border/60 bg-dark-bg/40 opacity-75"
                          : "border-dark-border bg-dark-bg/70"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span
                            className="w-5 h-5 rounded-full text-[11px] font-bold flex items-center justify-center shrink-0"
                            style={{
                              backgroundColor: meta.markStroke,
                              color: meta.tone === "yellow" ? "#202124" : "#FFFFFF",
                            }}
                          >
                            {letter}
                          </span>
                          <span className={`px-2 py-0.5 rounded text-[11px] font-medium ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                        </div>
                        <span
                          className={`text-[11px] font-medium ${
                            isRejected ? "text-[#FF8A80]" : "text-[#81C995]"
                          }`}
                        >
                          {isRejected ? "Rejected · not in report" : "Included in report"}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-dark-text">{finding.title}</div>
                      {!isRejected && (
                        <p className="text-xs text-dark-muted leading-relaxed">{finalText}</p>
                      )}
                      {!isRejected && sizeLine && (
                        <div className="text-[11px] text-dark-text tabular-nums">Size: {sizeLine}</div>
                      )}
                      <button
                        type="button"
                        onClick={() => focusFinding(finding.finding_id)}
                        className="text-[11px] font-medium text-[#8AB4F8] hover:underline"
                      >
                        Show on scan
                      </button>
                    </div>
                  );
                })}

                {savedReport.held_back.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <h3 className="text-[11px] font-bold text-dark-muted uppercase tracking-wide">
                      Not assessed ({savedReport.held_back.length})
                    </h3>
                    {savedReport.held_back.map((item, idx) => (
                      <div
                        key={`${item.title}-${idx}`}
                        className="rounded-md border border-dashed border-dark-muted/60 bg-dark-bg/40 p-3 space-y-1"
                      >
                        <div className="text-xs font-medium text-dark-text">{item.title}</div>
                        <p className="text-[11px] text-dark-muted leading-relaxed">{item.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Prior Report Tab */}
        {rightTab === "prior_report" && (
          <div className="space-y-3">
            {selectedCase?.prior_report ? (
              <div className="rounded-md border border-dark-border bg-dark-bg/70 p-3.5 space-y-2">
                <div className="text-[11px] font-bold text-dark-muted uppercase tracking-wide">
                  Earlier written report
                </div>
                <p className="text-xs text-dark-text leading-relaxed whitespace-pre-line">
                  {selectedCase.prior_report.text}
                </p>
                <div className="text-[11px] text-dark-muted pt-1 border-t border-dark-border">
                  Source: {selectedCase.prior_report.source}
                </div>
              </div>
            ) : (
              <div className="rounded-md border border-dashed border-dark-border bg-dark-bg/40 p-4 text-xs text-dark-muted leading-relaxed">
                No earlier written report is attached to this case. Findings are compared directly from the scan images.
              </div>
            )}
          </div>
        )}

        {/* Study Details Tab */}
        {rightTab === "details" && (
          <div className="space-y-3">
            {currentStudy && (
              <div className="rounded-md border border-google-blue/50 bg-dark-bg/70 p-3 space-y-1.5">
                <div className="text-[11px] font-bold text-[#8AB4F8] uppercase tracking-wide">
                  Current study
                </div>
                <div className="text-xs font-bold text-dark-text">
                  {formatModalityLabel(currentStudy.modality)}
                </div>
                <div className="text-xs text-dark-muted">{currentStudy.description}</div>
                <dl className="grid grid-cols-2 gap-y-1 pt-2 border-t border-dark-border text-[11px]">
                  <dt className="text-dark-muted">Date</dt>
                  <dd className="text-dark-text text-right">{formatStudyDate(currentStudy.date)}</dd>
                  <dt className="text-dark-muted">Slices</dt>
                  <dd className="text-dark-text text-right">{currentStudy.slice_count ?? "Single view"}</dd>
                  {currentStudy.slice_thickness_mm && (
                    <>
                      <dt className="text-dark-muted">Slice thickness</dt>
                      <dd className="text-dark-text text-right">{currentStudy.slice_thickness_mm} mm</dd>
                    </>
                  )}
                </dl>
              </div>
            )}

            {priorStudy && (
              <div className="rounded-md border border-google-green/50 bg-dark-bg/70 p-3 space-y-1.5">
                <div className="text-[11px] font-bold text-[#81C995] uppercase tracking-wide">
                  Prior study
                </div>
                <div className="text-xs font-bold text-dark-text">
                  {formatModalityLabel(priorStudy.modality)}
                </div>
                <div className="text-xs text-dark-muted">{priorStudy.description}</div>
                <dl className="grid grid-cols-2 gap-y-1 pt-2 border-t border-dark-border text-[11px]">
                  <dt className="text-dark-muted">Date</dt>
                  <dd className="text-dark-text text-right">{formatStudyDate(priorStudy.date)}</dd>
                  <dt className="text-dark-muted">Slices</dt>
                  <dd className="text-dark-text text-right">{priorStudy.slice_count ?? "Single view"}</dd>
                </dl>
              </div>
            )}

            {priorStudy?.modality === "XR" && (
              <div className="rounded-sm bg-status-warning text-[#202124] p-2.5 text-[11px] font-medium leading-relaxed">
                {CROSS_MODALITY_NOTE}
              </div>
            )}

            {result && result.findings.length > 0 && (
              <div className="rounded-md border border-dark-border bg-dark-bg/50 p-3 space-y-1.5">
                <div className="text-[11px] font-bold text-dark-muted uppercase tracking-wide">
                  Evidence links
                </div>
                <ul className="space-y-1 text-[11px] text-dark-muted">
                  {result.findings.map((f, idx) => (
                    <li key={f.finding_id}>
                      <span className="font-bold text-dark-text">{findingLetter(idx)}:</span>{" "}
                      {formatEvidenceSummary(f.evidence)}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </aside>
  );
}
