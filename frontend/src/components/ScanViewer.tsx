import { useEffect, type WheelEvent } from "react";
import { api } from "../api";
import type { EvidenceRef, Finding } from "../api/types";
import { useWorkspaceStore } from "../store/useWorkspaceStore";
import {
  CHANGE_META,
  CROSS_MODALITY_NOTE,
  findingLetter,
  formatModalityLabel,
  formatStudyDate,
  formatWindowLabel,
  WINDOW_CSS_FILTERS,
} from "../utils/copy";

interface ViewportProps {
  role: "prior" | "current";
  studyId: string | undefined;
  modality: "CT" | "XR" | undefined;
  date: string | undefined;
  sliceIndex: number;
  sliceCount: number | null;
  imageUrl: string | null;
  windowPreset: "lung" | "soft";
  zoom: number;
  showMarks: boolean;
  marks: Array<{ finding: Finding; letter: string; ref: EvidenceRef; isActive: boolean }>;
  onWheel: (e: WheelEvent<HTMLDivElement>) => void;
}

function Viewport({
  role,
  studyId,
  modality,
  date,
  sliceIndex,
  sliceCount,
  imageUrl,
  windowPreset,
  zoom,
  showMarks,
  marks,
  onWheel,
}: ViewportProps) {
  const isCurrent = role === "current";
  const isXr = modality === "XR";
  const borderClass = isCurrent ? "border-google-blue" : "border-dark-border";

  return (
    <div
      onWheel={onWheel}
      data-testid={`viewport-${role}`}
      className={`relative flex-1 min-w-0 min-h-0 rounded-md overflow-hidden border-2 bg-black select-none flex items-center justify-center ${borderClass}`}
    >
      {/* Corner overlays: top-left tag, modality, date */}
      <div className="absolute top-2.5 left-2.5 z-10 flex flex-col gap-0.5 pointer-events-none">
        <span
          className={`inline-flex w-fit items-center px-2 py-0.5 rounded text-[11px] font-bold tracking-wide uppercase ${
            isCurrent
              ? "bg-google-blue text-white"
              : "bg-dark-surface/90 text-dark-text border border-dark-border"
          }`}
        >
          {isCurrent ? "CURRENT" : "PRIOR"}
        </span>
        {modality && (
          <span className="text-[11px] text-white/90 font-medium drop-shadow">
            {formatModalityLabel(modality)}
          </span>
        )}
        {date && (
          <span className="text-[11px] text-white/75 drop-shadow">
            {formatStudyDate(date)}
          </span>
        )}
      </div>

      {/* Corner overlay: top-right window readout (for CT) */}
      {!isXr && modality && (
        <div className="absolute top-2.5 right-2.5 z-10 pointer-events-none px-2 py-0.5 rounded bg-black/70 text-[11px] text-white/80 border border-white/10">
          {formatWindowLabel(windowPreset)}
        </div>
      )}

      {/* Image surface */}
      {studyId && imageUrl ? (
        <div
          className="relative w-full h-full flex items-center justify-center transition-transform duration-150 ease-out"
          style={{ transform: `scale(${zoom})` }}
        >
          <div className="relative max-w-full max-h-full aspect-square h-full flex items-center justify-center">
            <img
              src={imageUrl}
              alt={`${isCurrent ? "Current" : "Prior"} ${formatModalityLabel(modality ?? "CT")} study placeholder`}
              draggable={false}
              className="w-full h-full object-contain"
              style={{
                filter: isXr ? undefined : WINDOW_CSS_FILTERS[windowPreset],
              }}
            />

            {/* Dashed evidence marks */}
            {showMarks &&
              marks.map(({ finding, letter, ref, isActive }) => {
                if (!ref.point) return null;
                const meta = CHANGE_META[finding.change_type];
                const leftPct = Math.max(8, Math.min(92, ref.point.x * 100));
                const topPct = Math.max(8, Math.min(92, ref.point.y * 100));
                return (
                  <div
                    key={`${role}-${finding.finding_id}`}
                    className="absolute pointer-events-none -translate-x-1/2 -translate-y-1/2"
                    style={{ left: `${leftPct}%`, top: `${topPct}%` }}
                  >
                    <div
                      className={`rounded-full border-2 border-dashed transition-all ${
                        isActive ? "w-14 h-14 shadow-lg" : "w-10 h-10 opacity-85"
                      }`}
                      style={{ borderColor: meta.markStroke }}
                    />
                    <span
                      className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center border border-black"
                      style={{
                        backgroundColor: meta.markStroke,
                        color: meta.tone === "yellow" ? "#202124" : "#FFFFFF",
                      }}
                    >
                      {letter}
                    </span>
                  </div>
                );
              })}
          </div>
        </div>
      ) : (
        <div className="text-sm text-dark-muted px-4 text-center">
          No study selected
        </div>
      )}

      {/* Corner overlay: bottom-left slice / view */}
      <div className="absolute bottom-2.5 left-2.5 z-10 pointer-events-none px-2 py-0.5 rounded bg-black/75 text-[11px] text-white/90 border border-white/10">
        {isXr
          ? "Single view"
          : sliceCount && sliceCount > 0
            ? `Slice ${sliceIndex + 1} / ${sliceCount}`
            : "—"}
      </div>

      {/* Corner overlay: bottom-right zoom */}
      <div className="absolute bottom-2.5 right-2.5 z-10 pointer-events-none px-2 py-0.5 rounded bg-black/75 text-[11px] text-white/75 border border-white/10">
        {Math.round(zoom * 100)}%
      </div>
    </div>
  );
}

export function ScanViewer() {
  const selectedCase = useWorkspaceStore((s) => s.selectedCase);
  const selectedPriorId = useWorkspaceStore((s) => s.selectedPriorId);
  const currentSlice = useWorkspaceStore((s) => s.currentSlice);
  const priorSlice = useWorkspaceStore((s) => s.priorSlice);
  const windowPreset = useWorkspaceStore((s) => s.windowPreset);
  const zoom = useWorkspaceStore((s) => s.zoom);
  const showMarks = useWorkspaceStore((s) => s.showMarks);
  const currentOnly = useWorkspaceStore((s) => s.currentOnly);
  const result = useWorkspaceStore((s) => s.result);
  const runStatus = useWorkspaceStore((s) => s.runStatus);
  const activeFindingId = useWorkspaceStore((s) => s.activeFindingId);

  const setSlice = useWorkspaceStore((s) => s.setSlice);
  const stepSlice = useWorkspaceStore((s) => s.stepSlice);
  const setWindowPreset = useWorkspaceStore((s) => s.setWindowPreset);
  const zoomIn = useWorkspaceStore((s) => s.zoomIn);
  const zoomOut = useWorkspaceStore((s) => s.zoomOut);
  const resetViewer = useWorkspaceStore((s) => s.resetViewer);
  const toggleMarks = useWorkspaceStore((s) => s.toggleMarks);
  const toggleCurrentOnly = useWorkspaceStore((s) => s.toggleCurrentOnly);

  const currentStudy = selectedCase?.studies.find((s) => s.study_id === selectedCase.current_study_id);
  const priorStudy = selectedCase?.studies.find((s) => s.study_id === selectedPriorId);
  const isCrossModality = priorStudy?.modality === "XR";
  const sliceCount = currentStudy?.slice_count ?? 1;
  const maxSliceIndex = Math.max(0, sliceCount - 1);

  const currentUrl = currentStudy
    ? api.sliceUrl(currentStudy.study_id, currentSlice, windowPreset)
    : null;
  const priorUrl = priorStudy
    ? priorStudy.modality === "XR"
      ? api.xrayUrl(priorStudy.study_id)
      : api.sliceUrl(priorStudy.study_id, priorSlice, windowPreset)
    : null;

  // Preload ±5 adjacent slices for instant scrolling in live mode
  useEffect(() => {
    if (!currentStudy || typeof Image === "undefined") return;
    for (let delta = -5; delta <= 5; delta += 1) {
      if (delta === 0) continue;
      const idx = currentSlice + delta;
      if (idx >= 0 && idx < sliceCount) {
        const url = api.sliceUrl(currentStudy.study_id, idx, windowPreset);
        if (!url.startsWith("data:")) {
          const pre = new Image();
          pre.src = url;
        }
      }
    }
  }, [currentStudy, currentSlice, sliceCount, windowPreset]);

  const canShowMarks = showMarks && (runStatus === "review" || runStatus === "saved") && result !== null;

  const currentMarks: ViewportProps["marks"] = [];
  const priorMarks: ViewportProps["marks"] = [];

  if (canShowMarks && result) {
    result.findings.forEach((finding, idx) => {
      const letter = findingLetter(idx);
      const isActive = finding.finding_id === activeFindingId;
      for (const ref of finding.evidence) {
        if (ref.study_role === "current") {
          if (ref.slice_index === null || ref.slice_index === undefined || ref.slice_index === currentSlice) {
            currentMarks.push({ finding, letter, ref, isActive });
          }
        } else if (ref.study_role === "prior") {
          if (
            priorStudy?.modality === "XR" ||
            ref.slice_index === null ||
            ref.slice_index === undefined ||
            ref.slice_index === priorSlice
          ) {
            priorMarks.push({ finding, letter, ref, isActive });
          }
        }
      }
    });
  }

  const handleWheel = (e: WheelEvent<HTMLDivElement>) => {
    if (e.deltaY === 0) return;
    e.preventDefault();
    stepSlice(e.deltaY > 0 ? 1 : -1);
  };

  return (
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-black">
      {/* Viewer toolbar */}
      <div className="h-10 shrink-0 px-3 bg-dark-surface border-b border-dark-border flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1.5" role="group" aria-label="Window presets">
          <button
            type="button"
            onClick={() => setWindowPreset("lung")}
            aria-pressed={windowPreset === "lung"}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              windowPreset === "lung"
                ? "bg-primary text-white"
                : "bg-dark-surface-2 text-dark-muted hover:text-dark-text border border-dark-border"
            }`}
          >
            Lung
          </button>
          <button
            type="button"
            onClick={() => setWindowPreset("soft")}
            aria-pressed={windowPreset === "soft"}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              windowPreset === "soft"
                ? "bg-primary text-white"
                : "bg-dark-surface-2 text-dark-muted hover:text-dark-text border border-dark-border"
            }`}
          >
            Soft tissue
          </button>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Zoom and layout controls">
          <button
            type="button"
            onClick={zoomOut}
            aria-label="Zoom out"
            className="w-7 h-7 rounded bg-dark-surface-2 border border-dark-border text-dark-text hover:bg-dark-border/50 text-sm font-medium flex items-center justify-center"
          >
            −
          </button>
          <button
            type="button"
            onClick={zoomIn}
            aria-label="Zoom in"
            className="w-7 h-7 rounded bg-dark-surface-2 border border-dark-border text-dark-text hover:bg-dark-border/50 text-sm font-medium flex items-center justify-center"
          >
            +
          </button>
          <button
            type="button"
            onClick={resetViewer}
            className="px-2.5 py-1 rounded text-xs font-medium bg-dark-surface-2 border border-dark-border text-dark-muted hover:text-dark-text whitespace-nowrap"
          >
            Reset
          </button>
          <span className="h-4 w-px bg-dark-border mx-0.5" aria-hidden="true" />
          <button
            type="button"
            onClick={toggleMarks}
            aria-pressed={showMarks}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              showMarks
                ? "bg-dark-surface-2 text-[#8AB4F8] border border-google-blue/60"
                : "bg-dark-surface-2 text-dark-muted hover:text-dark-text border border-dark-border"
            }`}
          >
            Marks
          </button>
          <button
            type="button"
            onClick={toggleCurrentOnly}
            aria-pressed={currentOnly}
            className={`px-2.5 py-1 rounded text-xs font-medium transition-colors whitespace-nowrap ${
              currentOnly
                ? "bg-dark-surface-2 text-[#8AB4F8] border border-google-blue/60"
                : "bg-dark-surface-2 text-dark-muted hover:text-dark-text border border-dark-border"
            }`}
          >
            Current only
          </button>
        </div>
      </div>

      {/* Cross-modality warning banner when prior is X-ray */}
      {isCrossModality && (
        <div
          role="note"
          data-testid="cross-modality-note"
          className="shrink-0 mx-3 mt-2.5 px-3 py-2 rounded-sm bg-status-warning text-[#202124] text-xs font-medium flex items-center gap-2"
        >
          <svg viewBox="0 0 20 20" className="w-4 h-4 shrink-0" fill="currentColor" aria-hidden="true">
            <path
              fillRule="evenodd"
              d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 6a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 6zm0 8a1 1 0 100-2 1 1 0 000 2z"
              clipRule="evenodd"
            />
          </svg>
          <span>{CROSS_MODALITY_NOTE}</span>
        </div>
      )}

      {/* Dual viewports (PRIOR left, CURRENT right) */}
      <div className="flex-1 min-h-0 p-3 flex gap-3">
        {!currentOnly && (
          <Viewport
            role="prior"
            studyId={priorStudy?.study_id}
            modality={priorStudy?.modality}
            date={priorStudy?.date}
            sliceIndex={priorSlice}
            sliceCount={priorStudy?.slice_count ?? null}
            imageUrl={priorUrl}
            windowPreset={windowPreset}
            zoom={zoom}
            showMarks={canShowMarks}
            marks={priorMarks}
            onWheel={handleWheel}
          />
        )}
        <Viewport
          role="current"
          studyId={currentStudy?.study_id}
          modality={currentStudy?.modality}
          date={currentStudy?.date}
          sliceIndex={currentSlice}
          sliceCount={currentStudy?.slice_count ?? null}
          imageUrl={currentUrl}
          windowPreset={windowPreset}
          zoom={zoom}
          showMarks={canShowMarks}
          marks={currentMarks}
          onWheel={handleWheel}
        />
      </div>

      {/* Single linked slice slider */}
      <div className="shrink-0 px-4 py-2 bg-dark-surface/80 border-t border-dark-border flex items-center gap-3">
        <label htmlFor="linked-slice-slider" className="text-xs text-dark-muted whitespace-nowrap">
          {isCrossModality ? "Current slice" : "Linked slice"}
        </label>
        <input
          id="linked-slice-slider"
          type="range"
          min={0}
          max={maxSliceIndex}
          value={Math.min(currentSlice, maxSliceIndex)}
          onChange={(e) => setSlice(Number(e.target.value))}
          disabled={!currentStudy || sliceCount <= 1}
          className="so-slider flex-1"
          aria-label={isCrossModality ? "Current CT slice" : "Linked prior and current slice"}
        />
        <span className="text-xs text-dark-text font-medium tabular-nums min-w-[58px] text-right">
          {currentSlice + 1} / {sliceCount}
        </span>
      </div>
    </div>
  );
}
