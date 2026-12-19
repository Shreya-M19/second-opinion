import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import type { SavedReport } from "../api/types";
import {
  buildReportDisclaimer,
  CHANGE_META,
  findingLetter,
  formatEvidenceSummary,
  formatIstDateTime,
  formatMeasurementLine,
  formatReportFilenameTimestamp,
  formatStudyDate,
} from "./copy";

export interface ReportPdfModel {
  title: string;
  caseId: string;
  savedAtIst: string;
  reviewerName: string;
  currentStudyLine: string;
  priorStudyLine: string;
  comparabilityNote: string;
  rows: Array<{
    letter: string;
    finding: string;
    change: string;
    action: string;
    finalText: string;
    evidence: string;
    sizeLine: string;
    toneKey: keyof typeof CHANGE_META;
  }>;
  heldBack: Array<{ title: string; reason: string }>;
  rejectedSummary: string;
  footerText: string;
  filename: string;
}

export function buildReportPdfModel(report: SavedReport): ReportPdfModel {
  const rows = report.included.map((item, idx) => {
    const sizeText =
      report.comparison_type === "xr_ct" ? "" : (formatMeasurementLine(item.measurement) ?? "");
    return {
      letter: findingLetter(idx),
      finding: item.title,
      change: item.change_label || CHANGE_META[item.change_type].label,
      action: item.action === "edited" ? "Edited" : "Accepted",
      finalText: item.final_text,
      evidence: formatEvidenceSummary(item.evidence),
      sizeLine: sizeText,
      toneKey: item.change_type,
    };
  });

  const rejectedSummary = `Rejected by reviewer: ${report.rejected_count} item(s)`;
  const footerText = buildReportDisclaimer(report.reviewer_name);
  const stamp = formatReportFilenameTimestamp(report.saved_at);

  return {
    title: "Second Opinion · Comparison report",
    caseId: report.case_id,
    savedAtIst: formatIstDateTime(report.saved_at),
    reviewerName: report.reviewer_name,
    currentStudyLine: `${report.studies.current.type} · ${formatStudyDate(report.studies.current.date)}`,
    priorStudyLine: `${report.studies.prior.type} · ${formatStudyDate(report.studies.prior.date)}`,
    comparabilityNote: report.comparability_note,
    rows,
    heldBack: report.held_back.map((h) => ({ title: h.title, reason: h.reason })),
    rejectedSummary,
    footerText,
    filename: `SecondOpinion_${report.case_id}_${stamp}.pdf`,
  };
}

export function extractReportText(report: SavedReport): string {
  const model = buildReportPdfModel(report);
  const lines: string[] = [
    model.title,
    `Case ID: ${model.caseId}`,
    `Saved: ${model.savedAtIst}`,
    `Reviewer: ${model.reviewerName}`,
    `Current study: ${model.currentStudyLine}`,
    `Prior study: ${model.priorStudyLine}`,
    model.comparabilityNote,
    "Reviewed findings",
  ];
  for (const row of model.rows) {
    lines.push(
      `${row.letter} | ${row.finding} | ${row.change} | ${row.action} | ${row.finalText} | ${row.evidence}${row.sizeLine ? ` | ${row.sizeLine}` : ""}`,
    );
  }
  lines.push("Not assessed");
  for (const item of model.heldBack) {
    lines.push(`${item.title}: ${item.reason}`);
  }
  lines.push(model.rejectedSummary);
  lines.push(model.footerText);
  return lines.join("\n");
}

export function generateReportPdf(report: SavedReport): { doc: jsPDF; filename: string } {
  const model = buildReportPdfModel(report);
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  const marginX = 40;
  const contentWidth = pageWidth - marginX * 2;

  // Brand top bar (#0B1A33) + 4-color accent strip
  doc.setFillColor(11, 26, 51);
  doc.rect(0, 0, pageWidth, 72, "F");
  const stripeW = pageWidth / 4;
  doc.setFillColor(66, 133, 244);
  doc.rect(0, 72, stripeW, 3, "F");
  doc.setFillColor(234, 67, 53);
  doc.rect(stripeW, 72, stripeW, 3, "F");
  doc.setFillColor(251, 188, 5);
  doc.rect(stripeW * 2, 72, stripeW, 3, "F");
  doc.setFillColor(52, 168, 83);
  doc.rect(stripeW * 3, 72, stripeW, 3, "F");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(16);
  doc.setTextColor(255, 255, 255);
  doc.text(model.title, marginX, 34);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9.5);
  doc.setTextColor(218, 220, 224);
  doc.text(
    `Case: ${model.caseId}   ·   Saved: ${model.savedAtIst}   ·   Reviewer: ${model.reviewerName}`,
    marginX,
    54,
  );

  let y = 100;

  // Studies compared box
  doc.setFillColor(246, 248, 251);
  doc.setDrawColor(218, 220, 224);
  doc.roundedRect(marginX, y, contentWidth, 62, 6, 6, "FD");

  doc.setFont("helvetica", "bold");
  doc.setFontSize(10);
  doc.setTextColor(32, 33, 36);
  doc.text("Studies compared", marginX + 12, y + 18);

  doc.setFont("helvetica", "normal");
  doc.setFontSize(9);
  doc.text(`Current: ${model.currentStudyLine}`, marginX + 12, y + 34);
  doc.text(`Prior: ${model.priorStudyLine}`, marginX + contentWidth / 2, y + 34);

  doc.setTextColor(95, 99, 104);
  doc.text(model.comparabilityNote, marginX + 12, y + 50, { maxWidth: contentWidth - 24 });

  y += 82;

  // Findings table
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(32, 33, 36);
  doc.text("Reviewed findings", marginX, y);
  y += 8;

  if (model.rows.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, bottom: 72 },
      head: [["#", "Finding", "Change", "Action", "Final text", "Evidence / Size"]],
      body: model.rows.map((r) => [
        r.letter,
        r.finding,
        r.change,
        r.action,
        r.finalText,
        r.sizeLine ? `${r.evidence}\n${r.sizeLine}` : r.evidence,
      ]),
      styles: {
        font: "helvetica",
        fontSize: 8.5,
        cellPadding: 6,
        textColor: [32, 33, 36],
        lineColor: [218, 220, 224],
        lineWidth: 0.5,
        valign: "top",
      },
      headStyles: {
        fillColor: [11, 26, 51],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      columnStyles: {
        0: { cellWidth: 24, halign: "center", fontStyle: "bold" },
        1: { cellWidth: 96 },
        2: { cellWidth: 72 },
        3: { cellWidth: 52 },
        4: { cellWidth: 165 },
        5: { cellWidth: 106 },
      },
      didParseCell(data) {
        if (data.section === "body" && data.column.index === 2) {
          const row = model.rows[data.row.index];
          if (row) {
            const meta = CHANGE_META[row.toneKey];
            data.cell.styles.fillColor = meta.pdfFill;
            data.cell.styles.textColor = meta.pdfText;
            data.cell.styles.fontStyle = "bold";
          }
        }
      },
    });
    const lastAutoTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    y = (lastAutoTable?.finalY ?? y + 40) + 20;
  } else {
    y += 14;
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(95, 99, 104);
    doc.text("No findings were included in this report.", marginX, y);
    y += 22;
  }

  // Ensure room for Not assessed & Rejected summary
  if (y > pageHeight - 150) {
    doc.addPage();
    y = 50;
  }

  // Not assessed (held-back items)
  doc.setFont("helvetica", "bold");
  doc.setFontSize(11);
  doc.setTextColor(32, 33, 36);
  doc.text("Not assessed", marginX, y);
  y += 14;

  if (model.heldBack.length > 0) {
    autoTable(doc, {
      startY: y,
      margin: { left: marginX, right: marginX, bottom: 72 },
      head: [["Item", "Reason"]],
      body: model.heldBack.map((h) => [h.title, h.reason]),
      styles: {
        font: "helvetica",
        fontSize: 8.5,
        cellPadding: 6,
        textColor: [32, 33, 36],
        lineColor: [218, 220, 224],
        lineWidth: 0.5,
      },
      headStyles: {
        fillColor: [95, 99, 104],
        textColor: [255, 255, 255],
        fontStyle: "bold",
      },
      columnStyles: {
        0: { cellWidth: 150, fontStyle: "bold" },
        1: { cellWidth: contentWidth - 150 },
      },
    });
    const lastAutoTable = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
    y = (lastAutoTable?.finalY ?? y + 36) + 18;
  } else {
    doc.setFont("helvetica", "normal");
    doc.setFontSize(9);
    doc.setTextColor(95, 99, 104);
    doc.text("None.", marginX, y);
    y += 20;
  }

  // Rejected count only — never print rejected text
  doc.setFillColor(246, 248, 251);
  doc.setDrawColor(218, 220, 224);
  doc.roundedRect(marginX, y, contentWidth, 28, 4, 4, "FD");
  doc.setFont("helvetica", "bold");
  doc.setFontSize(9.5);
  doc.setTextColor(32, 33, 36);
  doc.text(model.rejectedSummary, marginX + 12, y + 18);

  // Footer on every page
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p += 1) {
    doc.setPage(p);
    doc.setDrawColor(218, 220, 224);
    doc.line(marginX, pageHeight - 52, pageWidth - marginX, pageHeight - 52);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(7.5);
    doc.setTextColor(95, 99, 104);
    doc.text(model.footerText, marginX, pageHeight - 36, { maxWidth: contentWidth - 70 });
    doc.text(`Page ${p} of ${totalPages}`, pageWidth - marginX, pageHeight - 36, {
      align: "right",
    });
  }

  return { doc, filename: model.filename };
}

export function downloadReportPdf(report: SavedReport): string {
  const { doc, filename } = generateReportPdf(report);
  doc.save(filename);
  return filename;
}
