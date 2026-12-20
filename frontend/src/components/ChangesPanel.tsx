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
import { AGENTIC_NODES } from "./AgenticFlowDiagram";
import { GoogleColorBar } from "./BrandPanel";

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
  const setWorkspaceView = useWorkspaceStore((s) => s.setWorkspaceView);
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
      <aside className="w-12 shrink-0 bg-light-surface border-l border-light-border flex flex-col items-center py-3">
        <button
          type="button"
          onClick={toggleRightPanel}
          aria-label="Expand What changed panel"
          className="w-8 h-8 rounded-md border border-light-border-strong bg-light-subtle text-light-muted hover:text-light-text hover:bg-slate-200/60 flex items-center justify-center transition-colors"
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
      className="w-[340px] shrink-0 bg-light-surface border-l border-light-border flex flex-col min-h-0"
      aria-label="What changed panel"
    >
      {/* Header with Google 4-Color Accent */}
      <div className="px-4 py-2.5 border-b border-light-border flex items-center justify-between gap-2 shrink-0">
        <div className="space-y-1">
          <h2 className="text-sm font-bold text-light-text tracking-tight">What changed?</h2>
          <GoogleColorBar className="h-1 w-20" />
        </div>
        <button
          type="button"
          onClick={toggleRightPanel}
          aria-label="Collapse What changed panel"
          className="w-6 h-6 rounded-md text-light-muted hover:text-light-text hover:bg-light-subtle flex items-center justify-center transition-colors"
        >
          ›
        </button>
      </div>

      {/* Tabs */}
      <div
        role="tablist"
        aria-label="Panel views"
        className="px-2.5 bg-light-subtle/70 border-b border-light-border flex items-center gap-0.5 shrink-0 overflow-x-auto"
      >
        {(
          [
            { id: "changes", label: "Changes" },
            { id: "agentic", label: "Agentic flow" },
            { id: "prior_report", label: "Prior report" },
            { id: "details", label: "Details" },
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
              className={`px-2 py-2.5 text-[11px] font-semibold border-b-2 transition-colors whitespace-nowrap ${
                active
                  ? "border-primary text-primary"
                  : "border-transparent text-light-muted hover:text-light-text"
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* Scrollable Body */}
      <div className="flex-1 min-h-0 overflow-y-auto so-scroll p-3.5 space-y-3 bg-light-bg/50">
        {rightTab === "changes" && (
          <>
            {/* Dismissible Ask Answer card */}
            {askResponse && (
              <div
                data-testid="ask-answer-card"
                className="rounded-xl border border-[#AECBFA] bg-[#F4F8FF] p-3.5 space-y-1.5 shadow-card"
              >
                <div className="flex items-start justify-between gap-2">
                  <span className="text-[10px] font-bold text-primary uppercase tracking-wider">
                    Answer
                  </span>
                  <button
                    type="button"
                    onClick={dismissAskResponse}
                    aria-label="Dismiss answer"
                    className="text-light-muted hover:text-light-text text-xs leading-none px-1"
                  >
                    ×
                  </button>
                </div>
                <p className="text-xs text-light-text leading-relaxed">
                  {askResponse.answer || askResponse.message}
                </p>
                {askResponse.refs && askResponse.refs.length > 0 && (
                  <p className="text-[11px] text-light-muted font-medium">
                    Evidence: {askResponse.refs.join(" · ")}
                  </p>
                )}
              </div>
            )}

            {/* Idle State + Inline Agentic Pipeline Overview */}
            {runStatus === "idle" && (
              <div className="space-y-3">
                <div className="rounded-xl border border-light-border bg-white p-5 text-center space-y-3 shadow-card">
                  <p className="text-xs text-light-muted leading-relaxed">
                    Select the current and prior studies on the left, then start a comparison to review findings side by side.
                  </p>
                  <button
                    type="button"
                    onClick={() => void startCompare()}
                    disabled={!selectedCase || !selectedPriorId}
                    className="px-4 py-2 rounded-md bg-primary hover:bg-primary-hover disabled:opacity-45 text-white text-xs font-semibold shadow-sm transition-colors"
                  >
                    Compare
                  </button>
                </div>

                {/* Inline Google 4-Color Agentic Pipeline Card */}
                <div className="rounded-xl border border-light-border bg-white p-3.5 space-y-2.5 shadow-card">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-light-text">
                      Multi-Agent Orchestration Flow
                    </span>
                    <button
                      type="button"
                      onClick={() => setWorkspaceView("agentic")}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      Open diagram →
                    </button>
                  </div>
                  <ol className="space-y-1.5 text-[11px] text-light-muted">
                    <li className="flex items-start gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#4285F4] mt-1 shrink-0" />
                      <span><strong className="text-light-text">Coordinator & Readers:</strong> Parallel Gemini / MedGemma 2 slab & radiograph reads.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#FBBC05] mt-1 shrink-0" />
                      <span><strong className="text-light-text">Comparison Runner:</strong> Z-slice matching + deterministic `mm` pixel calipers.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#EA4335] mt-1 shrink-0" />
                      <span><strong className="text-light-text">QA Verifier Loop:</strong> Slice evidence audit, safety scrub & hold-back loop.</span>
                    </li>
                    <li className="flex items-start gap-2">
                      <span className="w-2 h-2 rounded-full bg-[#34A853] mt-1 shrink-0" />
                      <span><strong className="text-light-text">Human Review Gate:</strong> Clinician Accept / Edit / Reject unlocks PDF report.</span>
                    </li>
                  </ol>
                </div>
              </div>
            )}

            {/* Running State: 5 live steps */}
            {runStatus === "running" && (
              <div className="rounded-xl border border-light-border bg-white p-4 space-y-3.5 shadow-card" data-testid="run-progress">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-light-text">Comparing scans…</span>
                  <span className="w-3.5 h-3.5 rounded-full border-2 border-primary border-t-transparent animate-spin" aria-hidden="true" />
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
                          <span className="w-4 h-4 rounded-full bg-[#E6F4EA] text-[#137333] flex items-center justify-center shrink-0">
                            <svg viewBox="0 0 12 12" className="w-3 h-3" fill="none" aria-hidden="true">
                              <path d="M2.5 6.2L5 8.6L9.5 3.8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                          </span>
                        ) : status === "active" ? (
                          <span
                            className="w-4 h-4 rounded-full border-2 border-primary border-t-transparent animate-spin shrink-0"
                            aria-hidden="true"
                          />
                        ) : (
                          <span className="w-4 h-4 rounded-full border border-light-border-strong bg-light-subtle shrink-0 flex items-center justify-center">
                            <span className="w-1.5 h-1.5 rounded-full bg-slate-400" />
                          </span>
                        )}
                        <span
                          className={
                            status === "complete"
                              ? "text-[#137333] font-medium"
                              : status === "active"
                                ? "text-light-text font-semibold"
                                : "text-light-muted"
                          }
                        >
                          {step.label}
                        </span>
                      </li>
                    );
                  })}
                </ul>
                <button
                  type="button"
                  onClick={() => setWorkspaceView("agentic")}
                  className="w-full py-1.5 rounded-md bg-light-subtle border border-light-border text-[11px] font-semibold text-primary hover:bg-primary-soft transition-colors"
                >
                  Watch live Agentic Flow Graph →
                </button>
              </div>
            )}

            {/* Needs Choice State */}
            {runStatus === "needs_choice" && (
              <div className="rounded-xl border border-[#FDE293] bg-[#FFFDF5] p-4 space-y-3 shadow-card" data-testid="needs-choice-panel">
                <div>
                  <h3 className="text-xs font-bold text-light-text">Choose an earlier scan</h3>
                  <p className="text-xs text-light-muted mt-1">
                    More than one earlier scan is available for this case. Select which one to compare.
                  </p>
                </div>
                <div className="space-y-2">
                  {priorOptions.map((opt) => (
                    <button
                      key={opt.prior_study_id}
                      type="button"
                      onClick={() => void choosePrior(opt.prior_study_id)}
                      className="w-full text-left px-3 py-2 rounded-lg border border-light-border-strong bg-white hover:border-[#137333] hover:bg-[#F2FAF4] text-xs text-light-text font-semibold transition-colors"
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
                className="rounded-xl border border-[#F6AEA9] bg-[#FCE8E6] p-4 space-y-3"
              >
                <p className="text-xs text-[#B31412] font-semibold leading-relaxed">
                  {getFailureText(failureKey)}
                </p>
                <button
                  type="button"
                  onClick={() => void retryCompare()}
                  className="px-3.5 py-1.5 rounded-md bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-sm transition-colors"
                >
                  Try again
                </button>
              </div>
            )}

            {/* Review State */}
            {runStatus === "review" && result && (
              <div className="space-y-3" data-testid="review-panel">
                <div className="rounded-lg bg-white border border-light-border p-2.5 space-y-2 shadow-card">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-[#FEF7E0] text-[#8D4B00] border border-[#FDE293] text-[11px] font-semibold">
                      {AI_DRAFT_LABEL}
                    </span>
                    <span className="text-[11px] font-medium text-light-muted tabular-nums">
                      {decidedCount}/{result.findings.length} reviewed · {result.held_back.length} held back
                    </span>
                  </div>
                  {result.findings.length > 0 && (
                    <div
                      className="h-1.5 w-full rounded-full bg-slate-200 overflow-hidden"
                      aria-hidden="true"
                    >
                      <div
                        className="h-full bg-[#34A853] transition-all duration-200"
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
                      className={`rounded-xl border p-3.5 space-y-2.5 transition-all ${
                        isFocused
                          ? "bg-[#F8FBFF] border-primary ring-2 ring-primary/10 shadow-card"
                          : "bg-white border-light-border hover:border-light-border-strong shadow-card"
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
                            <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${meta.badgeClass}`}>
                              {meta.label}
                            </span>
                            {decision && !isEditing && (
                              <span
                                className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold border ${
                                  decision.action === "reject"
                                    ? "bg-[#FCE8E6] text-[#B31412] border-[#F6AEA9]"
                                    : "bg-[#E6F4EA] text-[#137333] border-[#A8DAB5]"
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
                          <h3 className="text-xs font-bold text-light-text mt-1.5 leading-snug">
                            {finding.title}
                          </h3>
                        </div>
                      </div>

                      {!isEditing ? (
                        <p className="text-xs text-light-muted leading-relaxed">{displayedText}</p>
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
                            className="w-full rounded-md bg-light-subtle border border-light-border-strong p-2.5 text-xs text-light-text focus:bg-white focus:border-primary resize-none"
                          />
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[10px] text-light-muted tabular-nums">
                              {editDraft.length}/300
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={cancelEdit}
                                className="px-2.5 py-1 rounded-md text-[11px] font-semibold text-light-muted hover:text-light-text bg-white border border-light-border-strong"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => confirmEdit(finding.finding_id)}
                                className="px-2.5 py-1 rounded-md text-[11px] font-semibold bg-primary hover:bg-primary-hover text-white"
                              >
                                Save edit
                              </button>
                            </div>
                          </div>
                          {editError && (
                            <p role="alert" className="text-[11px] font-medium text-[#B31412]">
                              {editError}
                            </p>
                          )}
                        </div>
                      )}

                      {sizeLine && (
                        <div className="text-[11px] font-semibold text-light-text bg-light-subtle px-2.5 py-1.5 rounded-md border border-light-border tabular-nums">
                          Size: {sizeLine}
                        </div>
                      )}

                      <div className="text-[11px] text-light-muted flex items-center justify-between gap-2">
                        <span className="truncate font-medium">{formatEvidenceSummary(finding.evidence)}</span>
                        <button
                          type="button"
                          onClick={() => {
                            setWorkspaceView("scans");
                            focusFinding(finding.finding_id);
                          }}
                          className="text-[11px] font-semibold text-primary hover:underline whitespace-nowrap shrink-0"
                        >
                          Show on scan
                        </button>
                      </div>

                      <div className="flex items-center justify-end gap-2 pt-2 border-t border-light-border">
                        <div
                          className="flex items-center gap-1.5"
                          role="group"
                          aria-label={`Decision for finding ${letter}`}
                        >
                          <button
                            type="button"
                            onClick={() => setDecision(finding.finding_id, "reject")}
                            aria-pressed={decision?.action === "reject"}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                              decision?.action === "reject"
                                ? "bg-status-danger text-white border-status-danger"
                                : "bg-white border-light-border-strong text-light-muted hover:text-light-text hover:bg-light-subtle"
                            }`}
                          >
                            Reject
                          </button>
                          <button
                            type="button"
                            onClick={() => startEdit(finding.finding_id)}
                            aria-pressed={decision?.action === "edit" || isEditing}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                              decision?.action === "edit" || isEditing
                                ? "bg-primary text-white border-primary"
                                : "bg-white border-light-border-strong text-light-muted hover:text-light-text hover:bg-light-subtle"
                            }`}
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => setDecision(finding.finding_id, "accept")}
                            aria-pressed={decision?.action === "accept"}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-semibold border transition-colors ${
                              decision?.action === "accept"
                                ? "bg-status-success text-white border-status-success"
                                : "bg-white border-light-border-strong text-light-muted hover:text-light-text hover:bg-light-subtle"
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
                    <h3 className="text-[10px] font-bold text-light-muted uppercase tracking-wider">
                      Not assessed ({result.held_back.length})
                    </h3>
                    {result.held_back.map((item, idx) => (
                      <div
                        key={`${item.title}-${idx}`}
                        data-testid="held-back-card"
                        className="rounded-xl border border-dashed border-light-border-strong bg-white/80 p-3 space-y-1"
                      >
                        <div className="text-xs font-semibold text-light-text">{item.title}</div>
                        <p className="text-[11px] text-light-muted leading-relaxed">{item.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* Saved State (read-only) */}
            {runStatus === "saved" && result && savedReport && (
              <div className="space-y-3" data-testid="saved-panel">
                <div className="rounded-xl border border-[#A8DAB5] bg-[#E6F4EA] p-3.5 space-y-0.5">
                  <div className="text-xs font-bold text-[#137333]">
                    Reviewed by {getFirstName(savedReport.reviewer_name)}
                  </div>
                  <div className="text-[11px] text-[#137333]/85 font-medium">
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
                      className={`rounded-xl border p-3.5 space-y-1.5 shadow-card ${
                        isRejected
                          ? "border-light-border bg-light-subtle/80 opacity-75"
                          : "border-light-border bg-white"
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
                          <span className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${meta.badgeClass}`}>
                            {meta.label}
                          </span>
                        </div>
                        <span
                          className={`text-[11px] font-semibold ${
                            isRejected ? "text-[#B31412]" : "text-[#137333]"
                          }`}
                        >
                          {isRejected ? "Rejected · not in report" : "Included in report"}
                        </span>
                      </div>
                      <div className="text-xs font-bold text-light-text">{finding.title}</div>
                      {!isRejected && (
                        <p className="text-xs text-light-muted leading-relaxed">{finalText}</p>
                      )}
                      {!isRejected && sizeLine && (
                        <div className="text-[11px] font-semibold text-light-text tabular-nums">
                          Size: {sizeLine}
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setWorkspaceView("scans");
                          focusFinding(finding.finding_id);
                        }}
                        className="text-[11px] font-semibold text-primary hover:underline"
                      >
                        Show on scan
                      </button>
                    </div>
                  );
                })}

                {savedReport.held_back.length > 0 && (
                  <div className="space-y-2 pt-1">
                    <h3 className="text-[10px] font-bold text-light-muted uppercase tracking-wider">
                      Not assessed ({savedReport.held_back.length})
                    </h3>
                    {savedReport.held_back.map((item, idx) => (
                      <div
                        key={`${item.title}-${idx}`}
                        className="rounded-xl border border-dashed border-light-border-strong bg-white/80 p-3 space-y-1"
                      >
                        <div className="text-xs font-semibold text-light-text">{item.title}</div>
                        <p className="text-[11px] text-light-muted leading-relaxed">{item.reason}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </>
        )}

        {/* Agentic Flow Tab */}
        {rightTab === "agentic" && (
          <div className="space-y-2.5">
            <div className="rounded-xl border border-light-border bg-white p-3 space-y-2 shadow-card">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-light-text">Google ADK Agent Graph</span>
                <button
                  type="button"
                  onClick={() => setWorkspaceView("agentic")}
                  className="px-2 py-0.5 rounded bg-primary-soft text-primary text-[10px] font-bold hover:bg-[#D2E3FC]"
                >
                  Full diagram ↗
                </button>
              </div>
              <p className="text-[11px] text-light-muted leading-relaxed">
                Hierarchical multi-agent pipeline with parallel multimodal readers, deterministic caliper verification loop, and mandatory human sign-off.
              </p>
            </div>

            {Object.values(AGENTIC_NODES).map((node) => (
              <div
                key={node.id}
                className="rounded-xl border border-light-border bg-white p-3 space-y-1 shadow-card"
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: node.accent }}
                    />
                    <span className="text-[11px] font-bold text-light-text">{node.title}</span>
                  </div>
                  <span className="text-[10px] font-semibold text-light-muted">{node.badge}</span>
                </div>
                <p className="text-[11px] text-light-muted leading-relaxed">{node.roleSummary}</p>
                <div className="text-[10px] font-mono text-slate-600 bg-light-subtle px-2 py-1 rounded border border-light-border truncate">
                  {node.toolsAndGuards}
                </div>
              </div>
            ))}
          </div>
        )}

        {/* Prior Report Tab */}
        {rightTab === "prior_report" && (
          <div className="space-y-3">
            {selectedCase?.prior_report ? (
              <div className="rounded-xl border border-light-border bg-white p-4 space-y-2.5 shadow-card">
                <div className="text-[10px] font-bold text-light-muted uppercase tracking-wider">
                  Earlier written report
                </div>
                <p className="text-xs text-light-text leading-relaxed whitespace-pre-line">
                  {selectedCase.prior_report.text}
                </p>
                <div className="text-[11px] text-light-muted pt-2 border-t border-light-border">
                  Source: {selectedCase.prior_report.source}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-light-border-strong bg-white p-4 text-xs text-light-muted leading-relaxed">
                No earlier written report is attached to this case. Findings are compared directly from the scan images.
              </div>
            )}
          </div>
        )}

        {/* Study Details Tab */}
        {rightTab === "details" && (
          <div className="space-y-3">
            {currentStudy && (
              <div className="rounded-xl border border-[#AECBFA] bg-white p-3.5 space-y-1.5 shadow-card">
                <div className="text-[10px] font-bold text-primary uppercase tracking-wider">
                  Current study
                </div>
                <div className="text-xs font-bold text-light-text">
                  {formatModalityLabel(currentStudy.modality)}
                </div>
                <div className="text-xs text-light-muted">{currentStudy.description}</div>
                <dl className="grid grid-cols-2 gap-y-1 pt-2 border-t border-light-border text-[11px]">
                  <dt className="text-light-muted">Date</dt>
                  <dd className="text-light-text font-medium text-right">{formatStudyDate(currentStudy.date)}</dd>
                  <dt className="text-light-muted">Slices</dt>
                  <dd className="text-light-text font-medium text-right">{currentStudy.slice_count ?? "Single view"}</dd>
                  {currentStudy.slice_thickness_mm && (
                    <>
                      <dt className="text-light-muted">Slice thickness</dt>
                      <dd className="text-light-text font-medium text-right">{currentStudy.slice_thickness_mm} mm</dd>
                    </>
                  )}
                </dl>
              </div>
            )}

            {priorStudy && (
              <div className="rounded-xl border border-[#A8DAB5] bg-white p-3.5 space-y-1.5 shadow-card">
                <div className="text-[10px] font-bold text-[#137333] uppercase tracking-wider">
                  Prior study
                </div>
                <div className="text-xs font-bold text-light-text">
                  {formatModalityLabel(priorStudy.modality)}
                </div>
                <div className="text-xs text-light-muted">{priorStudy.description}</div>
                <dl className="grid grid-cols-2 gap-y-1 pt-2 border-t border-light-border text-[11px]">
                  <dt className="text-light-muted">Date</dt>
                  <dd className="text-light-text font-medium text-right">{formatStudyDate(priorStudy.date)}</dd>
                  <dt className="text-light-muted">Slices</dt>
                  <dd className="text-light-text font-medium text-right">{priorStudy.slice_count ?? "Single view"}</dd>
                </dl>
              </div>
            )}

            {priorStudy?.modality === "XR" && (
              <div className="rounded-lg bg-[#FEF7E0] border border-[#FDE293] text-[#8D4B00] p-3 text-[11px] font-semibold leading-relaxed">
                {CROSS_MODALITY_NOTE}
              </div>
            )}

            {result && result.findings.length > 0 && (
              <div className="rounded-xl border border-light-border bg-white p-3.5 space-y-1.5 shadow-card">
                <div className="text-[10px] font-bold text-light-muted uppercase tracking-wider">
                  Evidence links
                </div>
                <ul className="space-y-1 text-[11px] text-light-muted">
                  {result.findings.map((f, idx) => (
                    <li key={f.finding_id}>
                      <span className="font-bold text-light-text">{findingLetter(idx)}:</span>{" "}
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
