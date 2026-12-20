import { useEffect, useRef, useState, type DragEvent, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { AppFailureError } from "../api/types";
import { AgenticFlowDiagram } from "../components/AgenticFlowDiagram";
import { PatientBanner } from "../components/PatientBanner";
import { TopBar } from "../components/TopBar";
import { useWorkspaceStore } from "../store/useWorkspaceStore";
import { findForbiddenWords, getFailureText } from "../utils/copy";

function formatTotalSize(files: File[]): string {
  const bytes = files.reduce((acc, f) => acc + f.size, 0);
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function safeErrorText(err: unknown): string {
  if (err instanceof AppFailureError) {
    const candidate = err.message && err.message !== err.messageKey ? err.message : getFailureText(err.messageKey);
    if (findForbiddenWords(candidate).length === 0) {
      return candidate;
    }
    return getFailureText(err.messageKey);
  }
  return "Could not prepare uploaded study files. Check the dates and scan files and try again.";
}

interface StudyDropzoneProps {
  id: string;
  roleLabel: string;
  badgeText: string;
  badgeClass: string;
  subtitle: string;
  files: File[];
  onFilesAdded: (incoming: File[]) => void;
  onClear: () => void;
}

function StudyDropzone({
  id,
  roleLabel,
  badgeText,
  badgeClass,
  subtitle,
  files,
  onFilesAdded,
  onClear,
}: StudyDropzoneProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setDragActive(false);
    const dropped = Array.from(e.dataTransfer.files ?? []);
    if (dropped.length > 0) {
      onFilesAdded(dropped);
    }
  };

  return (
    <div className="space-y-2">
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-bold text-light-text">
          {roleLabel}
        </label>
        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeClass}`}>
          {badgeText}
        </span>
      </div>

      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragActive(true);
        }}
        onDragLeave={() => setDragActive(false)}
        onDrop={handleDrop}
        className={`rounded-xl border-2 border-dashed p-4 text-center transition-colors ${
          dragActive
            ? "border-primary bg-primary-soft/60"
            : files.length > 0
              ? "border-[#A8DAB5] bg-[#F2FAF4]"
              : "border-light-border-strong bg-light-subtle hover:bg-white"
        }`}
      >
        <input
          ref={inputRef}
          id={id}
          type="file"
          multiple
          accept=".dcm,.zip,.png,.jpg,.jpeg,.webp,application/dicom,application/zip,image/*"
          onChange={(e) => {
            const picked = Array.from(e.target.files ?? []);
            if (picked.length > 0) {
              onFilesAdded(picked);
            }
            e.target.value = "";
          }}
          className="sr-only"
        />

        {files.length === 0 ? (
          <div className="space-y-2 py-2">
            <p className="text-xs font-semibold text-light-text">{subtitle}</p>
            <p className="text-[11px] text-light-muted">
              Supports DICOM slices (.dcm), study archives (.zip), or chest scan images (.png, .jpg)
            </p>
            <button
              type="button"
              onClick={() => inputRef.current?.click()}
              className="mt-1 px-3.5 py-1.5 rounded-md bg-white border border-light-border-strong hover:bg-slate-100 text-xs font-semibold text-light-text shadow-sm transition-colors"
            >
              Choose files
            </button>
          </div>
        ) : (
          <div className="space-y-2 text-left">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#137333]">
                {files.length} {files.length === 1 ? "file" : "files"} selected ({formatTotalSize(files)})
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => inputRef.current?.click()}
                  className="px-2 py-1 rounded bg-white border border-light-border-strong text-[11px] font-semibold text-light-text hover:bg-light-subtle"
                >
                  Add more
                </button>
                <button
                  type="button"
                  onClick={onClear}
                  className="px-2 py-1 rounded bg-white border border-[#F6AEA9] text-[11px] font-semibold text-[#B31412] hover:bg-[#FCE8E6]"
                >
                  Clear
                </button>
              </div>
            </div>
            <ul className="max-h-24 overflow-y-auto so-scroll space-y-1 text-[11px] text-light-muted">
              {files.slice(0, 8).map((f, idx) => (
                <li key={`${f.name}-${idx}`} className="truncate">
                  • {f.name}
                </li>
              ))}
              {files.length > 8 && (
                <li className="font-semibold text-light-text">
                  + {files.length - 8} additional slice files
                </li>
              )}
            </ul>
          </div>
        )}
      </div>
    </div>
  );
}

export function UploadPage() {
  const navigate = useNavigate();
  const cases = useWorkspaceStore((s) => s.cases);
  const selectedCase = useWorkspaceStore((s) => s.selectedCase);
  const loadCases = useWorkspaceStore((s) => s.loadCases);
  const selectCase = useWorkspaceStore((s) => s.selectCase);
  const uploadCase = useWorkspaceStore((s) => s.uploadCase);

  const [patientDisplayId, setPatientDisplayId] = useState("PT-2048");
  const [patientLabel, setPatientLabel] = useState("Outpatient Thoracic Follow-up");
  const [patientAgeSex, setPatientAgeSex] = useState("58 yrs · F");
  const [title, setTitle] = useState("Chest CT · Uploaded Follow-up");
  const [reasonForExam, setReasonForExam] = useState(
    "Follow-up chest CT compared with earlier scan for interval change.",
  );
  const [priorModality, setPriorModality] = useState<"CT" | "XR">("CT");
  const [priorDate, setPriorDate] = useState("2024-05-14");
  const [currentDate, setCurrentDate] = useState("2025-11-18");
  const [pixelSpacingMm, setPixelSpacingMm] = useState("0.70");
  const [sliceThicknessMm, setSliceThicknessMm] = useState("2.50");
  const [priorReportText, setPriorReportText] = useState("");
  const [priorFiles, setPriorFiles] = useState<File[]>([]);
  const [currentFiles, setCurrentFiles] = useState<File[]>([]);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (cases.length === 0) {
      void loadCases();
    }
  }, [cases.length, loadCases]);

  const handleOpenExisting = async (caseId: string) => {
    await selectCase(caseId);
    navigate("/");
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (!patientDisplayId.trim()) {
      setErrorMsg("Enter a de-identified patient ID before uploading.");
      return;
    }
    if (priorFiles.length === 0 || currentFiles.length === 0) {
      setErrorMsg("Select scan files for both the earlier study and the current follow-up chest CT.");
      return;
    }

    const spacingNum = Number.parseFloat(pixelSpacingMm);
    const thicknessNum = Number.parseFloat(sliceThicknessMm);
    if (!Number.isFinite(spacingNum) || spacingNum <= 0 || !Number.isFinite(thicknessNum) || thicknessNum <= 0) {
      setErrorMsg("Enter valid positive numbers for pixel spacing and slice thickness.");
      return;
    }

    setSubmitting(true);
    try {
      await uploadCase({
        title: title.trim() || `Chest CT · Follow-up (${patientDisplayId.trim()})`,
        patientDisplayId: patientDisplayId.trim(),
        patientLabel: patientLabel.trim(),
        patientAgeSex: patientAgeSex.trim(),
        reasonForExam: reasonForExam.trim(),
        priorModality,
        currentModality: "CT",
        priorDate: priorDate || undefined,
        currentDate: currentDate || undefined,
        priorReportText: priorReportText.trim() || undefined,
        pixelSpacingMm: spacingNum,
        sliceThicknessMm: thicknessNum,
        priorFiles,
        currentFiles,
      });
      navigate("/");
    } catch (err) {
      setErrorMsg(safeErrorText(err));
    } finally {
      setSubmitting(false);
    }
  };

  const ctSampleCases = cases.filter((c) => c.case_id.startsWith("DEMO-CT"));
  const mxSampleCases = cases.filter((c) => c.case_id.startsWith("DEMO-MX"));
  const uploadedSampleCases = cases.filter((c) => c.case_id.startsWith("UPLOAD-"));

  return (
    <div className="min-h-screen flex flex-col bg-light-bg text-light-text">
      <TopBar caseTitle={selectedCase?.title ?? "Upload & Study Library"} />

      {/* Live Patient Details Bar pinned right below TopBar */}
      <PatientBanner
        caseId={patientDisplayId.trim() || "PT-NEW"}
        patient={{
          display_id: patientDisplayId.trim() || "PT-NEW",
          label: patientLabel.trim() || "New de-identified patient",
          age_sex: patientAgeSex.trim() || "De-identified",
          cohort: "New Study Upload",
          clinical_note: reasonForExam.trim() || null,
        }}
        priorModality={priorModality}
        priorDate={priorDate || undefined}
        currentModality="CT"
        currentDate={currentDate || undefined}
        reasonForExam={reasonForExam}
        mode="upload"
      />

      <main className="flex-1 max-w-6xl w-full mx-auto px-4 sm:px-6 py-7 grid grid-cols-1 lg:grid-cols-12 gap-6">
        {/* Left: Upload Form (8 cols) */}
        <section className="lg:col-span-8 space-y-5">
          <div className="rounded-2xl bg-light-surface border border-light-border shadow-card p-6 space-y-5">
            <div className="flex flex-wrap items-start justify-between gap-2 border-b border-light-border pb-4">
              <div>
                <h1 className="text-lg font-bold text-light-text tracking-tight">
                  Upload chest studies for comparison
                </h1>
                <p className="text-xs text-light-muted mt-1">
                  Enter de-identified patient details above and attach the earlier scan and current follow-up chest CT.
                </p>
              </div>
              <span className="px-2.5 py-1 rounded-full bg-[#E6F4EA] text-[#137333] border border-[#A8DAB5] text-[11px] font-semibold">
                Metadata stripped locally
              </span>
            </div>

            {errorMsg && (
              <div
                role="alert"
                data-testid="upload-error"
                className="rounded-lg bg-[#FCE8E6] border border-[#F6AEA9] px-3.5 py-2.5 text-xs font-semibold text-[#B31412]"
              >
                {errorMsg}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6" noValidate>
              {/* 1. Patient Details */}
              <div className="space-y-3">
                <h2 className="text-xs font-bold uppercase tracking-wider text-light-muted">
                  1. Patient & study context
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="patient-id-input" className="block text-xs font-semibold text-light-text">
                      Patient ID
                    </label>
                    <input
                      id="patient-id-input"
                      type="text"
                      maxLength={40}
                      value={patientDisplayId}
                      onChange={(e) => setPatientDisplayId(e.target.value)}
                      placeholder="PT-2048"
                      className="w-full h-9 px-3 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text focus:bg-white focus:border-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="patient-label-input" className="block text-xs font-semibold text-light-text">
                      Patient label
                    </label>
                    <input
                      id="patient-label-input"
                      type="text"
                      maxLength={80}
                      value={patientLabel}
                      onChange={(e) => setPatientLabel(e.target.value)}
                      placeholder="Outpatient Thoracic Follow-up"
                      className="w-full h-9 px-3 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text focus:bg-white focus:border-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="patient-agesex-input" className="block text-xs font-semibold text-light-text">
                      Age / Sex
                    </label>
                    <input
                      id="patient-agesex-input"
                      type="text"
                      maxLength={40}
                      value={patientAgeSex}
                      onChange={(e) => setPatientAgeSex(e.target.value)}
                      placeholder="58 yrs · F"
                      className="w-full h-9 px-3 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text focus:bg-white focus:border-primary"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="case-title-input" className="block text-xs font-semibold text-light-text">
                      Case title
                    </label>
                    <input
                      id="case-title-input"
                      type="text"
                      maxLength={120}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      className="w-full h-9 px-3 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text focus:bg-white focus:border-primary"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="reason-exam-input" className="block text-xs font-semibold text-light-text">
                      Reason for exam
                    </label>
                    <input
                      id="reason-exam-input"
                      type="text"
                      maxLength={240}
                      value={reasonForExam}
                      onChange={(e) => setReasonForExam(e.target.value)}
                      className="w-full h-9 px-3 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text focus:bg-white focus:border-primary"
                    />
                  </div>
                </div>
              </div>

              {/* 2. Study Pair Selection & Dropzones */}
              <div className="space-y-3 pt-2 border-t border-light-border">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-xs font-bold uppercase tracking-wider text-light-muted">
                    2. Attach prior & current scans
                  </h2>
                  <div className="inline-flex items-center p-0.5 rounded-lg bg-light-subtle border border-light-border">
                    <button
                      type="button"
                      onClick={() => setPriorModality("CT")}
                      aria-pressed={priorModality === "CT"}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                        priorModality === "CT"
                          ? "bg-primary text-white shadow-sm"
                          : "text-light-muted hover:text-light-text"
                      }`}
                    >
                      Prior Chest CT → CT
                    </button>
                    <button
                      type="button"
                      onClick={() => setPriorModality("XR")}
                      aria-pressed={priorModality === "XR"}
                      className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                        priorModality === "XR"
                          ? "bg-primary text-white shadow-sm"
                          : "text-light-muted hover:text-light-text"
                      }`}
                    >
                      Prior Chest X-ray → CT
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {/* Prior Study Column */}
                  <div className="rounded-xl border border-light-border p-4 bg-white space-y-3">
                    <StudyDropzone
                      id="prior-files-input"
                      roleLabel={priorModality === "XR" ? "Earlier Chest X-ray" : "Earlier Chest CT"}
                      badgeText="PRIOR"
                      badgeClass="bg-[#E6F4EA] text-[#137333] border-[#A8DAB5]"
                      subtitle={
                        priorModality === "XR"
                          ? "Drop frontal chest X-ray file here"
                          : "Drop earlier CT series (.dcm / .zip / slices)"
                      }
                      files={priorFiles}
                      onFilesAdded={(inc) => setPriorFiles((prev) => [...prev, ...inc])}
                      onClear={() => setPriorFiles([])}
                    />
                    <div className="space-y-1">
                      <label htmlFor="prior-date-input" className="block text-[11px] font-semibold text-light-muted">
                        Prior study date
                      </label>
                      <input
                        id="prior-date-input"
                        type="date"
                        value={priorDate}
                        onChange={(e) => setPriorDate(e.target.value)}
                        className="w-full h-8.5 py-1 px-2.5 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text"
                      />
                    </div>
                  </div>

                  {/* Current Study Column */}
                  <div className="rounded-xl border border-[#AECBFA] p-4 bg-[#F8FBFF] space-y-3">
                    <StudyDropzone
                      id="current-files-input"
                      roleLabel="Current Follow-up Chest CT"
                      badgeText="CURRENT"
                      badgeClass="bg-primary-soft text-primary border-[#AECBFA]"
                      subtitle="Drop current follow-up CT series (.dcm / .zip / slices)"
                      files={currentFiles}
                      onFilesAdded={(inc) => setCurrentFiles((prev) => [...prev, ...inc])}
                      onClear={() => setCurrentFiles([])}
                    />
                    <div className="space-y-1">
                      <label htmlFor="current-date-input" className="block text-[11px] font-semibold text-light-muted">
                        Current study date
                      </label>
                      <input
                        id="current-date-input"
                        type="date"
                        value={currentDate}
                        onChange={(e) => setCurrentDate(e.target.value)}
                        className="w-full h-8.5 py-1 px-2.5 rounded-md bg-white border border-light-border-strong text-xs text-light-text"
                      />
                    </div>
                  </div>
                </div>
              </div>

              {/* 3. Optional Calibration & Prior Report */}
              <div className="space-y-3 pt-2 border-t border-light-border">
                <h2 className="text-xs font-bold uppercase tracking-wider text-light-muted">
                  3. Optional prior report & fallback image spacing
                </h2>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="spacing-input" className="block text-[11px] font-semibold text-light-muted">
                      Fallback pixel spacing (mm, used only for non-DICOM images)
                    </label>
                    <input
                      id="spacing-input"
                      type="number"
                      step="0.05"
                      min="0.1"
                      value={pixelSpacingMm}
                      onChange={(e) => setPixelSpacingMm(e.target.value)}
                      className="w-full h-8.5 py-1 px-2.5 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text"
                    />
                  </div>
                  <div className="space-y-1">
                    <label htmlFor="thickness-input" className="block text-[11px] font-semibold text-light-muted">
                      Fallback slice thickness (mm, used only for non-DICOM images)
                    </label>
                    <input
                      id="thickness-input"
                      type="number"
                      step="0.25"
                      min="0.5"
                      value={sliceThicknessMm}
                      onChange={(e) => setSliceThicknessMm(e.target.value)}
                      className="w-full h-8.5 py-1 px-2.5 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text"
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <label htmlFor="prior-report-textarea" className="block text-[11px] font-semibold text-light-muted">
                    Earlier written radiology report (optional)
                  </label>
                  <textarea
                    id="prior-report-textarea"
                    rows={3}
                    maxLength={2000}
                    value={priorReportText}
                    onChange={(e) => setPriorReportText(e.target.value)}
                    placeholder="Paste de-identified findings from the earlier written report if available…"
                    className="w-full rounded-md bg-light-subtle border border-light-border-strong p-2.5 text-xs text-light-text focus:bg-white focus:border-primary resize-y"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-light-border">
                <p className="text-[11px] text-light-muted">
                  Only upload de-identified chest scans. Research prototype, not for clinical decisions.
                </p>
                <button
                  type="submit"
                  disabled={submitting}
                  data-testid="upload-submit-button"
                  className="px-5 py-2.5 rounded-md bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-xs font-bold shadow-sm transition-colors"
                >
                  {submitting ? "Preparing studies…" : "Upload & open in workspace"}
                </button>
              </div>
            </form>
          </div>
        </section>

        {/* Right: Prepared Sample Datasets Library (4 cols) */}
        <aside className="lg:col-span-4 space-y-4" aria-label="Sample dataset library">
          {uploadedSampleCases.length > 0 && (
            <div className="rounded-2xl bg-white border border-[#AECBFA] p-5 shadow-card space-y-2.5">
              <h2 className="text-xs font-bold uppercase tracking-wider text-primary">
                Your uploaded cases ({uploadedSampleCases.length})
              </h2>
              <div className="space-y-2">
                {uploadedSampleCases.map((c) => (
                  <button
                    key={c.case_id}
                    type="button"
                    onClick={() => void handleOpenExisting(c.case_id)}
                    className="w-full text-left rounded-lg border border-light-border hover:border-primary bg-light-subtle hover:bg-[#F4F8FF] p-2.5 transition-colors space-y-0.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-bold text-light-text">
                        {c.patient?.display_id ?? c.case_id}
                      </span>
                      <span className="text-[10px] font-semibold text-primary">Open →</span>
                    </div>
                    <div className="text-[11px] text-light-muted truncate">{c.title}</div>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="rounded-2xl bg-light-surface border border-light-border p-5 shadow-card space-y-4">
            <div>
              <h2 className="text-sm font-bold text-light-text">Prepared TCIA sample cases</h2>
              <p className="text-[11px] text-light-muted mt-0.5">
                Ready-to-compare longitudinal cohorts prepared from NLST and LIDC-IDRI.
              </p>
            </div>

            {ctSampleCases.length > 0 && (
              <div className="space-y-2">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#185ABC]">
                  Longitudinal Chest CT · NLST ({ctSampleCases.length})
                </div>
                <div className="space-y-1.5">
                  {ctSampleCases.map((c) => (
                    <button
                      key={c.case_id}
                      type="button"
                      onClick={() => void handleOpenExisting(c.case_id)}
                      className="w-full text-left rounded-lg border border-light-border hover:border-primary bg-light-subtle hover:bg-white p-2.5 transition-colors space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-light-text">
                          {c.patient?.display_id ?? c.case_id}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#E8F0FE] text-[#185ABC] text-[10px] font-semibold">
                          {c.prior_study_ids.length > 1
                            ? `${c.prior_study_ids.length} priors`
                            : "CT → CT"}
                        </span>
                      </div>
                      <div className="text-[11px] text-light-muted truncate">{c.title}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {mxSampleCases.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-light-border">
                <div className="text-[10px] font-bold uppercase tracking-wider text-[#8D4B00]">
                  Cross-Modality X-ray → CT · LIDC-IDRI ({mxSampleCases.length})
                </div>
                <div className="space-y-1.5">
                  {mxSampleCases.map((c) => (
                    <button
                      key={c.case_id}
                      type="button"
                      onClick={() => void handleOpenExisting(c.case_id)}
                      className="w-full text-left rounded-lg border border-light-border hover:border-primary bg-light-subtle hover:bg-white p-2.5 transition-colors space-y-0.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-light-text">
                          {c.patient?.display_id ?? c.case_id}
                        </span>
                        <span className="px-1.5 py-0.5 rounded bg-[#FEF7E0] text-[#8D4B00] text-[10px] font-semibold">
                          XR → CT
                        </span>
                      </div>
                      <div className="text-[11px] text-light-muted truncate">{c.title}</div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </aside>

        {/* Full-Width Agentic Processing Pipeline Section on Upload Page */}
        <section className="lg:col-span-12 pt-2 space-y-3">
          <div className="rounded-2xl bg-light-surface border border-light-border shadow-card p-6 space-y-4">
            <div>
              <h2 className="text-sm font-bold text-light-text">
                How uploaded studies move through the BioImAgent Multi-Agent Pipeline
              </h2>
              <p className="text-xs text-light-muted mt-1 leading-relaxed">
                Once uploaded, DICOM headers are stripped locally, axial CT slices are sorted superior-to-inferior and windowed (`lung` & `soft`), and the Coordinator orchestrates parallel multimodal readers, deterministic caliper checks, and the QA Verifier hold-back loop before presenting cards for your sign-off.
              </p>
            </div>
            <AgenticFlowDiagram compact />
          </div>
        </section>
      </main>
    </div>
  );
}
