import { Link } from "react-router-dom";
import type { Modality, PatientSummary } from "../api/types";
import { formatModalityLabel, formatStudyDate } from "../utils/copy";

export interface PatientBannerProps {
  caseId?: string;
  patient?: PatientSummary | null;
  priorModality?: Modality;
  priorDate?: string;
  currentModality?: Modality;
  currentDate?: string;
  reasonForExam?: string;
  mode?: "workspace" | "upload";
}

export function PatientBanner({
  caseId,
  patient,
  priorModality,
  priorDate,
  currentModality,
  currentDate,
  reasonForExam,
  mode = "workspace",
}: PatientBannerProps) {
  const displayId = patient?.display_id || caseId || "PT-NEW";
  const label = patient?.label || "De-identified patient";
  const ageSex = patient?.age_sex || "Adult · De-identified";
  const cohort = patient?.cohort || "Thoracic follow-up";

  return (
    <section
      aria-label="Patient details"
      data-testid="patient-details-banner"
      className="shrink-0 px-4 py-2 bg-white border-b border-light-border flex flex-wrap items-center justify-between gap-x-5 gap-y-1.5 text-xs"
    >
      {/* Left: Patient Identity + Demographics */}
      <div className="flex flex-wrap items-center gap-2.5 min-w-0">
        <div className="flex items-center gap-2">
          <span
            className="w-7 h-7 rounded-lg bg-primary-soft border border-[#AECBFA] text-primary font-bold text-[11px] flex items-center justify-center shrink-0"
            aria-hidden="true"
          >
            PT
          </span>
          <div className="leading-tight">
            <div className="flex items-center gap-1.5">
              <span className="font-bold text-light-text tracking-tight" data-testid="patient-banner-id">
                {displayId}
              </span>
              <span className="text-light-muted font-medium truncate max-w-[200px]">{label}</span>
            </div>
            <div className="text-[11px] text-light-muted flex items-center gap-1.5">
              <span>{ageSex}</span>
              <span aria-hidden="true">·</span>
              <span className="font-medium text-[#185ABC]">{cohort}</span>
            </div>
          </div>
        </div>

        {/* Study Interval Pill */}
        {(priorModality || currentModality) && (
          <>
            <span className="hidden md:inline-block h-5 w-px bg-light-border" aria-hidden="true" />
            <div className="hidden sm:flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-light-subtle border border-light-border text-[11px]">
              <span className="font-semibold text-light-muted">
                {priorModality ? formatModalityLabel(priorModality) : "Prior scan"}
                {priorDate ? ` (${formatStudyDate(priorDate)})` : ""}
              </span>
              <span className="text-slate-400" aria-hidden="true">
                →
              </span>
              <span className="font-bold text-light-text">
                {currentModality ? formatModalityLabel(currentModality) : "Chest CT"}
                {currentDate ? ` (${formatStudyDate(currentDate)})` : ""}
              </span>
            </div>
          </>
        )}
      </div>

      {/* Right: Clinical Indication + Quick Action */}
      <div className="flex items-center gap-3 min-w-0 ml-auto">
        {reasonForExam && (
          <div
            className="hidden xl:flex items-center gap-1.5 max-w-md truncate text-[11px] text-light-muted"
            title={reasonForExam}
          >
            <span className="font-bold uppercase tracking-wider text-[10px] text-slate-500 shrink-0">
              Indication:
            </span>
            <span className="truncate">{reasonForExam}</span>
          </div>
        )}

        {mode === "workspace" ? (
          <Link
            to="/upload"
            data-testid="banner-upload-link"
            className="px-2.5 py-1 rounded-md bg-primary-soft hover:bg-[#D2E3FC] border border-[#AECBFA] text-primary text-[11px] font-bold whitespace-nowrap transition-colors"
          >
            + Upload scans
          </Link>
        ) : (
          <Link
            to="/"
            data-testid="banner-workspace-link"
            className="px-2.5 py-1 rounded-md bg-white hover:bg-light-subtle border border-light-border-strong text-light-text text-[11px] font-semibold whitespace-nowrap transition-colors"
          >
            ← Back to workspace
          </Link>
        )}
      </div>
    </section>
  );
}
