import type { ChangeType, FailureMessageKey, Measurement, RunStepKey } from "../api/types";

export const APP_TITLE = "Second Opinion";
export const AI_DRAFT_LABEL = "AI draft · Review required";
export const RESEARCH_FINE_PRINT =
  "Research demo with public, de-identified images. Not for clinical decisions.";
export const CROSS_MODALITY_NOTE =
  "Different scan types: findings are matched by location. Sizes are not compared.";

export function buildReportDisclaimer(reviewerName: string): string {
  return `Prepared with AI assistance and reviewed by ${reviewerName}. Research prototype using public, de-identified images. Not for clinical decisions.`;
}

export interface ChangeMeta {
  label: string;
  tone: "red" | "green" | "blue" | "yellow";
  badgeClass: string;
  markStroke: string;
  pdfFill: [number, number, number];
  pdfText: [number, number, number];
}

export const CHANGE_META: Record<ChangeType, ChangeMeta> = {
  new: {
    label: "New",
    tone: "red",
    badgeClass: "bg-[#EA4335]/20 text-[#FF8A80] border border-[#EA4335]/50",
    markStroke: "#EA4335",
    pdfFill: [252, 232, 230],
    pdfText: [165, 14, 14],
  },
  larger: {
    label: "Larger",
    tone: "red",
    badgeClass: "bg-[#EA4335]/20 text-[#FF8A80] border border-[#EA4335]/50",
    markStroke: "#EA4335",
    pdfFill: [252, 232, 230],
    pdfText: [165, 14, 14],
  },
  smaller: {
    label: "Smaller",
    tone: "green",
    badgeClass: "bg-[#34A853]/20 text-[#81C995] border border-[#34A853]/50",
    markStroke: "#34A853",
    pdfFill: [230, 244, 234],
    pdfText: [19, 115, 51],
  },
  unchanged: {
    label: "Unchanged",
    tone: "blue",
    badgeClass: "bg-[#4285F4]/20 text-[#8AB4F8] border border-[#4285F4]/50",
    markStroke: "#4285F4",
    pdfFill: [232, 240, 254],
    pdfText: [23, 78, 166],
  },
  still_present: {
    label: "Still present",
    tone: "blue",
    badgeClass: "bg-[#4285F4]/20 text-[#8AB4F8] border border-[#4285F4]/50",
    markStroke: "#4285F4",
    pdfFill: [232, 240, 254],
    pdfText: [23, 78, 166],
  },
  resolved: {
    label: "Resolved",
    tone: "green",
    badgeClass: "bg-[#34A853]/20 text-[#81C995] border border-[#34A853]/50",
    markStroke: "#34A853",
    pdfFill: [230, 244, 234],
    pdfText: [19, 115, 51],
  },
  not_seen_before: {
    label: "Not seen before",
    tone: "yellow",
    badgeClass: "bg-[#FBBC05] text-[#202124] border border-[#F9AB00]",
    markStroke: "#FBBC05",
    pdfFill: [254, 247, 224],
    pdfText: [32, 33, 36],
  },
};

export const RUN_STEPS: Array<{ key: RunStepKey; label: string }> = [
  { key: "received", label: "Got your request" },
  { key: "prior_found", label: "Found the prior scan" },
  { key: "scans_read", label: "Read both scans" },
  { key: "compared", label: "Compared findings" },
  { key: "evidence_checked", label: "Checked the evidence" },
];

export const FAILURE_MESSAGES: Record<FailureMessageKey, string> = {
  analysis_unavailable: "Analysis is temporarily unavailable. Try again.",
  no_prior: "No earlier chest scan was found for this case.",
  not_comparable: "These scans can't be compared reliably.",
  timeout: "This is taking longer than expected. Try again.",
  internal: "Something went wrong. Try again.",
};

export const LOGIN_ERRORS = {
  invalidEmail: "Enter a valid work email.",
  shortPassword: "Password must be at least 6 characters.",
  signInFailed: "Sign-in failed. Check your details and try again.",
  googleFailed: "Sign-in failed. Check your details and try again.",
  demoFailed: "Sign-in failed. Check your details and try again.",
} as const;

export const MIC_ERRORS = {
  unsupported: "Voice input is not supported in this browser. Type your question instead.",
  denied: "Microphone access is blocked. Type your question instead.",
  failed: "Could not transcribe audio. Try again or type your question.",
} as const;

export const FORBIDDEN_WORDS: readonly string[] = [
  "Gemini",
  "MedGemma",
  "Colab",
  "ADK",
  "agent",
  "model",
  "provider",
  "prompt",
  "token",
  "API",
  "endpoint",
  "latency",
  "Cloud Run",
  "bucket",
  "queue",
  "worker",
  "JSON",
  "LLM",
  "confidence",
];

export function findForbiddenWords(text: string): string[] {
  const hits: string[] = [];
  for (const word of FORBIDDEN_WORDS) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/\s+/g, "\\s+");
    const pattern = new RegExp(`\\b${escaped}\\b`, "i");
    if (pattern.test(text)) {
      hits.push(word);
    }
  }
  return hits;
}

export function isFailureMessageKey(value: unknown): value is FailureMessageKey {
  return (
    typeof value === "string" &&
    (value === "analysis_unavailable" ||
      value === "no_prior" ||
      value === "not_comparable" ||
      value === "timeout" ||
      value === "internal")
  );
}

export function getFailureText(key: FailureMessageKey | null | undefined): string {
  if (!key) return FAILURE_MESSAGES.internal;
  return FAILURE_MESSAGES[key] ?? FAILURE_MESSAGES.internal;
}

export function findingLetter(index: number): string {
  return String.fromCharCode(65 + index);
}

export function formatMeasurementLine(measurement?: Measurement | null): string | null {
  if (!measurement) return null;
  const hasPrior = typeof measurement.prior_mm === "number";
  const hasCurrent = typeof measurement.current_mm === "number";
  if (hasPrior && hasCurrent) {
    const diff = measurement.current_mm! - measurement.prior_mm!;
    const sign = diff > 0 ? "+" : "";
    return `${measurement.prior_mm!.toFixed(1)} mm → ${measurement.current_mm!.toFixed(1)} mm (${sign}${diff.toFixed(1)} mm)`;
  }
  if (hasCurrent) {
    return `${measurement.current_mm!.toFixed(1)} mm on current scan`;
  }
  if (hasPrior) {
    return `${measurement.prior_mm!.toFixed(1)} mm on prior scan`;
  }
  return null;
}

export function formatStudyDate(dateStr: string): string {
  const parsed = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat("en-GB", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export function formatIstDateTime(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  const formatted = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(parsed);
  return `${formatted} IST`;
}

export function formatReportFilenameTimestamp(iso: string): string {
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "00000000-0000";
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(parsed);
  const pick = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
  return `${pick("year")}${pick("month")}${pick("day")}-${pick("hour")}${pick("minute")}`;
}

export function getFirstName(fullName: string): string {
  const trimmed = fullName.trim();
  if (!trimmed) return "Reviewer";
  const parts = trimmed.split(/\s+/);
  const titles = new Set(["dr", "dr.", "prof", "prof.", "mr", "mr.", "ms", "ms.", "mrs", "mrs."]);
  for (const part of parts) {
    if (!titles.has(part.toLowerCase())) {
      return part;
    }
  }
  return parts[0];
}

export function getInitial(fullName: string): string {
  return getFirstName(fullName).charAt(0).toUpperCase() || "R";
}

export function formatWindowLabel(preset: "lung" | "soft"): string {
  return preset === "lung" ? "W 1500 · L −600" : "W 400 · L 40";
}

export function formatModalityLabel(modality: "CT" | "XR"): string {
  return modality === "XR" ? "Chest X-ray" : "Chest CT";
}

export function formatEvidenceSummary(
  evidence: Array<{ study_role: "current" | "prior"; slice_index?: number | null }>,
): string {
  if (!evidence.length) return "No image reference";
  return evidence
    .map((ref) => {
      const role = ref.study_role === "current" ? "Current" : "Prior";
      if (typeof ref.slice_index === "number") {
        return `${role} slice ${ref.slice_index + 1}`;
      }
      return `${role} image`;
    })
    .join(" · ");
}

export const WINDOW_CSS_FILTERS: Record<"lung" | "soft", string> = {
  lung: "contrast(1.08) brightness(1.0)",
  soft: "contrast(1.32) brightness(0.92)",
};

export const SHORTCUTS_LIST = [
  { key: "↑ / ↓ or J / K", action: "Step slice" },
  { key: "1 / 2", action: "Lung / Soft tissue window" },
  { key: "I", action: "Invert greyscale" },
  { key: "+ / −", action: "Zoom in / out" },
  { key: "Drag image", action: "Pan both viewports" },
  { key: "0", action: "Reset view" },
  { key: "M", action: "Toggle marks" },
  { key: "L", action: "Toggle side-by-side / current only" },
] as const;
