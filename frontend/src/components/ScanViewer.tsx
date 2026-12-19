import { useEffect, useRef, useState, type PointerEvent, type WheelEvent } from "react";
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
  panX: number;
  panY: number;
  invert: boolean;
  showMarks: boolean;
  marks: Array<{ finding: Finding; letter: string; ref: EvidenceRef; isActive: boolean }>;
  onWheel: (e: WheelEvent<HTMLDivElement>) => void;
  onPanDelta: (dx: number, dy: number) => void;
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
  panX,
  panY,
  invert,
  showMarks,
  marks,
  onWheel,
  onPanDelta,
}: ViewportProps) {
  const isCurrent = role === "current";
  const isXr = modality === "XR";
  const borderClass = isCurrent
    ? "border-primary ring-2 ring-primary/15 shadow-elevated"
    : "border-slate-300 shadow-card";

  const dragRef = useRef<{ active: boolean; lastX: number; lastY: number }>({
    active: false,
    lastX: 0,
    lastY: 0,
  });
  const [dragging, setDragging] = useState(false);

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragRef.current = { active: true, lastX: e.clientX, lastY: e.clientY };
    setDragging(true);
    e.currentTarget.setPointerCapture?.(e.pointerId);
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    const dx = e.clientX - dragRef.current.lastX;
    const dy = e.clientY - dragRef.current.lastY;
    dragRef.current.lastX = e.clientX;
    dragRef.current.lastY = e.clientY;
    if (dx !== 0 || dy !== 0) {
      onPanDelta(dx, dy);
    }
  };

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!dragRef.current.active) return;
    dragRef.current.active = false;
    setDragging(false);
    e.currentTarget.releasePointerCapture?.(e.pointerId);
  };

  const baseFilter = isXr ? "" : WINDOW_CSS_FILTERS[windowPreset];
  const combinedFilter = [baseFilter, invert ? "invert(1)" : ""].filter(Boolean).join(" ") || undefined;

  return (
    <div
      onWheel={onWheel}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerUp}
      data-testid={`viewport-${role}`}
      className={`relative flex-1 min-w-0 min-h-0 rounded-xl overflow-hidden border-2 bg-viewport-bg select-none flex items-center justify-center ${borderClass} ${
        dragging ? "cursor-grabbing" : "cursor-grab"
      }`}
    >
      {/* Radiological anatomical orientation markers */}
      <span
        aria-hidden="true"
        className="absolute left-3 top-1/2 -translate-y-1/2 z-10 pointer-events-none text-[11px] font-bold text-white/40 tracking-widest"
      >
        R
      </span>
      <span
        aria-hidden="true"
        className="absolute right-3 top-1/2 -translate-y-1/2 z-10 pointer-events-none text-[11px] font-bold text-white/40 tracking-widest"
      >
        L
      </span>
      {!isXr && (
        <>
          <span
            aria-hidden="true"
            className="absolute top-2.5 left-1/2 -translate-x-1/2 z-10 pointer-events-none text-[10px] font-bold text-white/35 tracking-widest"
          >
            A
          </span>
          <span
            aria-hidden="true"
            className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-10 pointer-events-none text-[10px] font-bold text-white/35 tracking-widest"
          >
            P
          </span>
        </>
      )}

      {/* Corner overlays: top-left tag, modality, date */}
      <div className="absolute top-3 left-3 z-10 flex flex-col gap-0.5 pointer-events-none bg-slate-900/75 backdrop-blur-md px-2.5 py-1.5 rounded-lg border border-white/15">
        <div className="flex items-center gap-1.5">
          <span
            className={`inline-flex w-fit items-center px-1.5 py-0.5 rounded text-[10px] font-bold tracking-wider uppercase ${
              isCurrent
                ? "bg-primary text-white"
                : "bg-white/15 text-white border border-white/20"
            }`}
          >
            {isCurrent ? "CURRENT" : "PRIOR"}
          </span>
          {modality && (
            <span className="text-[11px] text-white font-semibold">
              {formatModalityLabel(modality)}
            </span>
          )}
        </div>
        {date && <span className="text-[11px] text-slate-300 tabular-nums">{formatStudyDate(date)}</span>}
      </div>

      {/* Corner overlay: top-right window readout (for CT) */}
      {!isXr && modality && (
        <div className="absolute top-3 right-3 z-10 pointer-events-none px-2.5 py-1 rounded-md bg-slate-900/75 backdrop-blur-md text-[11px] text-slate-200 border border-white/15 tabular-nums font-medium">
          {formatWindowLabel(windowPreset)}
        </div>
      )}

      {/* Image surface */}
      {studyId && imageUrl ? (
        <div
          className="relative w-full h-full flex items-center justify-center"
          style={{
            transform: `translate(${panX}px, ${panY}px) scale(${zoom})`,
            transition: dragging ? "none" : "transform 120ms ease-out",
          }}
        >
          <div className="relative max-w-full max-h-full aspect-square h-full flex items-center justify-center">
            <img
              src={imageUrl}
              alt={`${isCurrent ? "Current" : "Prior"} ${formatModalityLabel(modality ?? "CT")} scan`}
              draggable={false}
              className="w-full h-full object-contain pointer-events-none"
              style={{ filter: combinedFilter }}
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
                        isActive ? "w-14 h-14 shadow-lg ring-2 ring-white/30" : "w-10 h-10 opacity-90"
                      }`}
                      style={{ borderColor: meta.markStroke }}
                    />
                    <span
                      className="absolute -top-2.5 -right-2.5 w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center border border-black/40 shadow"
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
        <div className="text-sm text-slate-400 px-4 text-center">No study selected</div>
      )}

      {/* Corner overlay: bottom-left slice / view */}
      <div className="absolute bottom-3 left-3 z-10 pointer-events-none px-2.5 py-0.5 rounded-md bg-slate-900/75 backdrop-blur-md text-[11px] text-white border border-white/15 tabular-nums font-medium">
        {isXr
          ? "Single view"
          : sliceCount && sliceCount > 0
            ? `Slice ${sliceIndex + 1} / ${sliceCount}`
            : "—"}
      </div>

      {/* Corner overlay: bottom-right zoom */}
      <div className="absolute bottom-3 right-3 z-10 pointer-events-none px-2.5 py-0.5 rounded-md bg-slate-900/75 backdrop-blur-md text-[11px] text-slate-200 border border-white/15 tabular-nums font-medium">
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
  const panX = useWorkspaceStore((s) => s.panX);
  const panY = useWorkspaceStore((s) => s.panY);
  const invert = useWorkspaceStore((s) => s.invert);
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
  const panBy = useWorkspaceStore((s) => s.panBy);
  const toggleInvert = useWorkspaceStore((s) => s.toggleInvert);
  const resetViewer = useWorkspaceStore((s) => s.resetViewer);
  const toggleMarks = useWorkspaceStore((s) => s.toggleMarks);
  const toggleCurrentOnly = useWorkspaceStore((s) => s.toggleCurrentOnly);
  const focusFinding = useWorkspaceStore((s) => s.focusFinding);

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
    <div className="flex-1 min-w-0 min-h-0 flex flex-col bg-viewport-stage">
      {/* Light Viewer Toolbar */}
      <div className="h-11 shrink-0 px-3.5 bg-light-surface border-b border-light-border flex items-center justify-between gap-2 overflow-x-auto">
        <div className="flex items-center gap-1.5" role="group" aria-label="Window presets">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-light-subtle border border-light-border">
            <button
              type="button"
              onClick={() => setWindowPreset("lung")}
              aria-pressed={windowPreset === "lung"}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                windowPreset === "lung"
                  ? "bg-primary text-white shadow-sm"
                  : "text-light-muted hover:text-light-text"
              }`}
            >
              Lung
            </button>
            <button
              type="button"
              onClick={() => setWindowPreset("soft")}
              aria-pressed={windowPreset === "soft"}
              className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap ${
                windowPreset === "soft"
                  ? "bg-primary text-white shadow-sm"
                  : "text-light-muted hover:text-light-text"
              }`}
            >
              Soft tissue
            </button>
          </div>
          <button
            type="button"
            onClick={toggleInvert}
            aria-pressed={invert}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap border ${
              invert
                ? "bg-primary-soft text-primary border-[#AECBFA]"
                : "bg-white text-light-muted hover:text-light-text hover:bg-light-subtle border-light-border-strong"
            }`}
          >
            Invert
          </button>
        </div>

        <div className="flex items-center gap-1.5" role="group" aria-label="Zoom and layout controls">
          <button
            type="button"
            onClick={zoomOut}
            aria-label="Zoom out"
            className="w-7 h-7 rounded-md bg-white border border-light-border-strong text-light-text hover:bg-light-subtle text-sm font-semibold flex items-center justify-center transition-colors"
          >
            −
          </button>
          <button
            type="button"
            onClick={zoomIn}
            aria-label="Zoom in"
            className="w-7 h-7 rounded-md bg-white border border-light-border-strong text-light-text hover:bg-light-subtle text-sm font-semibold flex items-center justify-center transition-colors"
          >
            +
          </button>
          <button
            type="button"
            onClick={resetViewer}
            className="px-2.5 py-1 rounded-md text-xs font-semibold bg-white border border-light-border-strong text-light-muted hover:text-light-text hover:bg-light-subtle whitespace-nowrap transition-colors"
          >
            Reset
          </button>
          <span className="h-4 w-px bg-light-border-strong mx-0.5" aria-hidden="true" />
          <button
            type="button"
            onClick={toggleMarks}
            aria-pressed={showMarks}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap border ${
              showMarks
                ? "bg-primary-soft text-primary border-[#AECBFA]"
                : "bg-white text-light-muted hover:text-light-text hover:bg-light-subtle border-light-border-strong"
            }`}
          >
            Marks
          </button>
          <button
            type="button"
            onClick={toggleCurrentOnly}
            aria-pressed={currentOnly}
            className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors whitespace-nowrap border ${
              currentOnly
                ? "bg-primary-soft text-primary border-[#AECBFA]"
                : "bg-white text-light-muted hover:text-light-text hover:bg-light-subtle border-light-border-strong"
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
          className="shrink-0 mx-3.5 mt-3 px-3.5 py-2 rounded-lg bg-[#FEF7E0] border border-[#FDE293] text-[#8D4B00] text-xs font-semibold flex items-center gap-2 shadow-sm"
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
      <div className="flex-1 min-h-0 p-3.5 flex gap-3.5">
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
            panX={panX}
            panY={panY}
            invert={invert}
            showMarks={canShowMarks}
            marks={priorMarks}
            onWheel={handleWheel}
            onPanDelta={panBy}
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
          panX={panX}
          panY={panY}
          invert={invert}
          showMarks={canShowMarks}
          marks={currentMarks}
          onWheel={handleWheel}
          onPanDelta={panBy}
        />
      </div>

      {/* Single linked slice slider + quick finding jump pills */}
      <div className="shrink-0 px-4 py-2.5 bg-light-surface border-t border-light-border flex items-center gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => stepSlice(-1)}
            disabled={!currentStudy || currentSlice <= 0}
            aria-label="Previous slice"
            className="w-6 h-6 rounded-md bg-light-subtle border border-light-border-strong text-light-muted hover:text-light-text hover:bg-slate-200/60 disabled:opacity-35 text-xs font-bold flex items-center justify-center transition-colors"
          >
            ‹
          </button>
          <button
            type="button"
            onClick={() => stepSlice(1)}
            disabled={!currentStudy || currentSlice >= maxSliceIndex}
            aria-label="Next slice"
            className="w-6 h-6 rounded-md bg-light-subtle border border-light-border-strong text-light-muted hover:text-light-text hover:bg-slate-200/60 disabled:opacity-35 text-xs font-bold flex items-center justify-center transition-colors"
          >
            ›
          </button>
        </div>

        <label htmlFor="linked-slice-slider" className="text-xs font-semibold text-light-muted whitespace-nowrap">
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
        <span className="text-xs text-light-text font-semibold tabular-nums min-w-[68px] text-right">
          {currentSlice + 1} / {sliceCount}
        </span>

        {result && result.findings.length > 0 && (
          <div className="hidden xl:flex items-center gap-1.5 pl-2.5 border-l border-light-border">
            <span className="text-[11px] font-medium text-light-muted mr-0.5">Findings:</span>
            {result.findings.map((f, idx) => {
              const letter = findingLetter(idx);
              const meta = CHANGE_META[f.change_type];
              const active = f.finding_id === activeFindingId;
              return (
                <button
                  key={f.finding_id}
                  type="button"
                  onClick={() => focusFinding(f.finding_id)}
                  title={`${letter}: ${f.title}`}
                  className={`w-5 h-5 rounded-full text-[10px] font-bold flex items-center justify-center transition-transform ${
                    active ? "scale-110 ring-2 ring-primary ring-offset-1" : "opacity-85 hover:opacity-100"
                  }`}
                  style={{
                    backgroundColor: meta.markStroke,
                    color: meta.tone === "yellow" ? "#202124" : "#FFFFFF",
                  }}
                >
                  {letter}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
