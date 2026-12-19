import { useEffect } from "react";
import type { SavedReport } from "../api/types";
import { CHANGE_META } from "../utils/copy";
import { buildReportPdfModel, downloadReportPdf } from "../utils/pdf";

interface ReportPreviewModalProps {
  report: SavedReport;
  onClose: () => void;
  onDownloaded?: (filename: string) => void;
}

export function ReportPreviewModal({ report, onClose, onDownloaded }: ReportPreviewModalProps) {
  const model = buildReportPdfModel(report);

  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [onClose]);

  const handleDownload = () => {
    const filename = downloadReportPdf(report);
    onDownloaded?.(filename);
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-900/45 backdrop-blur-[2px] flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-preview-title"
      data-testid="report-preview-modal"
    >
      <div className="w-full max-w-3xl max-h-[90vh] rounded-2xl bg-light-surface text-light-text border border-light-border shadow-elevated flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="bg-gradient-to-r from-[#EAF2FF] to-white px-6 py-4 flex items-start justify-between gap-4 shrink-0">
          <div>
            <h2 id="report-preview-title" className="text-base font-bold text-light-text">
              {model.title}
            </h2>
            <p className="text-xs text-light-muted mt-1 font-medium">
              Case: {model.caseId} · Saved: {model.savedAtIst} · Reviewer: {model.reviewerName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="text-light-muted hover:text-light-text hover:bg-white/80 rounded px-1.5 py-0.5 text-xl leading-none"
          >
            ×
          </button>
        </div>

        {/* 4-color bar */}
        <div className="h-1 flex shrink-0" aria-hidden="true">
          <span className="flex-1 bg-google-blue" />
          <span className="flex-1 bg-google-red" />
          <span className="flex-1 bg-google-yellow" />
          <span className="flex-1 bg-google-green" />
        </div>

        {/* Preview Body */}
        <div className="flex-1 min-h-0 overflow-y-auto so-scroll p-6 space-y-5 text-sm">
          {/* Studies compared */}
          <section className="rounded-xl bg-light-subtle border border-light-border p-4 space-y-1.5">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-light-muted">
              Studies compared
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs text-light-text">
              <div>
                <span className="font-bold">Current:</span> {model.currentStudyLine}
              </div>
              <div>
                <span className="font-bold">Prior:</span> {model.priorStudyLine}
              </div>
            </div>
            <p className="text-xs text-light-muted pt-1">{model.comparabilityNote}</p>
          </section>

          {/* Findings table */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-light-muted">
              Reviewed findings
            </h3>
            {model.rows.length > 0 ? (
              <div className="overflow-x-auto border border-light-border rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-light-subtle text-light-text border-b border-light-border">
                      <th className="py-2.5 px-3 font-bold w-8">#</th>
                      <th className="py-2.5 px-3 font-bold">Finding</th>
                      <th className="py-2.5 px-3 font-bold">Change</th>
                      <th className="py-2.5 px-3 font-bold">Action</th>
                      <th className="py-2.5 px-3 font-bold">Final text</th>
                      <th className="py-2.5 px-3 font-bold">Evidence / Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {model.rows.map((row) => {
                      const meta = CHANGE_META[row.toneKey];
                      return (
                        <tr key={row.letter} className="border-t border-light-border align-top bg-white">
                          <td className="py-2.5 px-3 font-bold">{row.letter}</td>
                          <td className="py-2.5 px-3 font-semibold">{row.finding}</td>
                          <td className="py-2.5 px-3 whitespace-nowrap">
                            <span
                              className="inline-flex px-2 py-0.5 rounded-full font-bold text-[11px]"
                              style={{
                                backgroundColor: `rgb(${meta.pdfFill.join(",")})`,
                                color: `rgb(${meta.pdfText.join(",")})`,
                              }}
                            >
                              {row.change}
                            </span>
                          </td>
                          <td className="py-2.5 px-3 whitespace-nowrap font-medium">{row.action}</td>
                          <td className="py-2.5 px-3 leading-relaxed">{row.finalText}</td>
                          <td className="py-2.5 px-3 text-light-muted whitespace-pre-line">
                            {row.sizeLine ? `${row.evidence}\n${row.sizeLine}` : row.evidence}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-xs text-light-muted">No findings were included in this report.</p>
            )}
          </section>

          {/* Not assessed */}
          <section className="space-y-2">
            <h3 className="text-[11px] font-bold uppercase tracking-wider text-light-muted">
              Not assessed
            </h3>
            {model.heldBack.length > 0 ? (
              <ul className="space-y-1.5">
                {model.heldBack.map((item, idx) => (
                  <li
                    key={`${item.title}-${idx}`}
                    className="rounded-lg border border-dashed border-light-border-strong bg-light-subtle p-3 text-xs"
                  >
                    <div className="font-bold text-light-text">{item.title}</div>
                    <div className="text-light-muted mt-0.5">{item.reason}</div>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-light-muted">None.</p>
            )}
          </section>

          {/* Rejected count only */}
          <section className="rounded-lg bg-light-subtle border border-light-border px-4 py-2.5 text-xs font-bold text-light-text">
            {model.rejectedSummary}
          </section>

          {/* Footer disclaimer */}
          <footer className="pt-3 border-t border-light-border text-[11px] text-light-muted flex items-center justify-between gap-4">
            <span>{model.footerText}</span>
            <span className="whitespace-nowrap">Page 1 of 1</span>
          </footer>
        </div>

        {/* Actions */}
        <div className="px-6 py-3.5 bg-light-subtle border-t border-light-border flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-md border border-light-border-strong bg-white text-light-text text-xs font-semibold hover:bg-slate-100 transition-colors"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="px-4 py-1.5 rounded-md bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-sm transition-colors"
          >
            Download PDF
          </button>
        </div>
      </div>
    </div>
  );
}
