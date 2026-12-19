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
      className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="report-preview-title"
      data-testid="report-preview-modal"
    >
      <div className="w-full max-w-3xl max-h-[90vh] rounded-lg bg-light-surface text-light-text border border-light-border shadow-2xl flex flex-col overflow-hidden">
        {/* Modal Header */}
        <div className="bg-brand-panel text-white px-6 py-4 flex items-start justify-between gap-4 shrink-0">
          <div>
            <h2 id="report-preview-title" className="text-base font-bold">
              {model.title}
            </h2>
            <p className="text-xs text-[#DADCE0] mt-1">
              Case: {model.caseId} · Saved: {model.savedAtIst} · Reviewer: {model.reviewerName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close preview"
            className="text-white/80 hover:text-white text-xl leading-none px-1"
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
        <div className="flex-1 min-h-0 overflow-y-auto p-6 space-y-5 text-sm">
          {/* Studies compared */}
          <section className="rounded-sm bg-light-bg border border-light-border p-4 space-y-1.5">
            <h3 className="text-xs font-bold uppercase tracking-wide text-light-muted">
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
            <h3 className="text-xs font-bold uppercase tracking-wide text-light-muted">
              Reviewed findings
            </h3>
            {model.rows.length > 0 ? (
              <div className="overflow-x-auto border border-light-border rounded-sm">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-brand-panel text-white">
                      <th className="py-2 px-2.5 font-bold w-8">#</th>
                      <th className="py-2 px-2.5 font-bold">Finding</th>
                      <th className="py-2 px-2.5 font-bold">Change</th>
                      <th className="py-2 px-2.5 font-bold">Action</th>
                      <th className="py-2 px-2.5 font-bold">Final text</th>
                      <th className="py-2 px-2.5 font-bold">Evidence / Size</th>
                    </tr>
                  </thead>
                  <tbody>
                    {model.rows.map((row) => {
                      const meta = CHANGE_META[row.toneKey];
                      return (
                        <tr key={row.letter} className="border-t border-light-border align-top">
                          <td className="py-2 px-2.5 font-bold">{row.letter}</td>
                          <td className="py-2 px-2.5 font-medium">{row.finding}</td>
                          <td className="py-2 px-2.5 whitespace-nowrap">
                            <span
                              className="inline-flex px-2 py-0.5 rounded font-bold text-[11px]"
                              style={{
                                backgroundColor: `rgb(${meta.pdfFill.join(",")})`,
                                color: `rgb(${meta.pdfText.join(",")})`,
                              }}
                            >
                              {row.change}
                            </span>
                          </td>
                          <td className="py-2 px-2.5 whitespace-nowrap">{row.action}</td>
                          <td className="py-2 px-2.5 leading-relaxed">{row.finalText}</td>
                          <td className="py-2 px-2.5 text-light-muted whitespace-pre-line">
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
            <h3 className="text-xs font-bold uppercase tracking-wide text-light-muted">
              Not assessed
            </h3>
            {model.heldBack.length > 0 ? (
              <ul className="space-y-1.5">
                {model.heldBack.map((item, idx) => (
                  <li
                    key={`${item.title}-${idx}`}
                    className="rounded-sm border border-dashed border-light-border bg-light-bg p-3 text-xs"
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
          <section className="rounded-sm bg-light-bg border border-light-border px-4 py-2.5 text-xs font-bold text-light-text">
            {model.rejectedSummary}
          </section>

          {/* Footer disclaimer */}
          <footer className="pt-3 border-t border-light-border text-[11px] text-light-muted flex items-center justify-between gap-4">
            <span>{model.footerText}</span>
            <span className="whitespace-nowrap">Page 1 of 1</span>
          </footer>
        </div>

        {/* Actions */}
        <div className="px-6 py-3 bg-light-bg border-t border-light-border flex items-center justify-end gap-2 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-sm border border-light-border bg-light-surface text-light-text text-xs font-medium hover:bg-light-bg"
          >
            Close
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="px-4 py-1.5 rounded-sm bg-primary hover:bg-primary-hover text-white text-xs font-medium"
          >
            Download PDF
          </button>
        </div>
      </div>
    </div>
  );
}
