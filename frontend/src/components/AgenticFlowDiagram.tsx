import { useState } from "react";
import type { RunStepKey } from "../api/types";
import type { RunStatus, StepStatus } from "../store/useWorkspaceStore";
import { GoogleColorBar } from "./BrandPanel";

export interface AgentNodeSpec {
  id: string;
  title: string;
  subtitle?: string;
  accent: string;
  badge: string;
  roleSummary: string;
  toolsAndGuards: string;
}

export const AGENTIC_NODES: Record<string, AgentNodeSpec> = {
  supervisor: {
    id: "supervisor",
    title: "SUPERVISOR · COORDINATOR",
    subtitle: "plan · delegate · verdict",
    accent: "#4285F4",
    badge: "Google ADK SequentialAgent",
    roleSummary:
      "Orchestrates the end-to-end longitudinal comparison mission (`RUN_MAX_STEPS = 8`), validates patient/modality pairing, pauses for multi-prior selection if needed, and delegates parallel & loop stages.",
    toolsAndGuards: "validate_pair() · get_prior_studies() · StepBudget(8)",
  },
  profiler: {
    id: "profiler",
    title: "PARALLEL-READERS",
    subtitle: "intake · multimodal read",
    accent: "#4285F4",
    badge: "Google ADK ParallelAgent",
    roleSummary:
      "Concurrently reads 10 mm MIP chest CT slabs and frontal radiographs via Gemini / MedGemma 2 alongside structured extraction of any earlier written radiology report.",
    toolsAndGuards: "inject_study_pair · read_prior_scan · read_current_slabs · extract_prior_report",
  },
  runner: {
    id: "runner",
    title: "COMPARISON-RUNNER",
    subtitle: "align · match · measure",
    accent: "#FBBC05",
    badge: "LoopAgent Stage 1",
    roleSummary:
      "Aligns anatomical z-levels (`nearest_z` slice map), matches lesions across timepoints, invokes deterministic pixel-spacing calipers for CT-vs-CT, and refines flagged items on loop retry.",
    toolsAndGuards: "align_z_slices · measure_pair_mm (>= 2.0 mm threshold) · refine_flagged_findings",
  },
  verifier: {
    id: "verifier",
    title: "QA-VERIFIER",
    subtitle: "audit · safety · hold-back",
    accent: "#EA4335",
    badge: "LoopAgent Stage 2",
    roleSummary:
      "Audits every candidate finding against deterministic clinical guardrails: requires valid slice citations, blocks millimeter size claims on X-ray vs CT, strips diagnostic words, and routes uncertain items to the improvement/hold-back loop.",
    toolsAndGuards: "verify_finding() · no_size_claims_for_xr_ct() · no_diagnostic_words()",
  },
  human: {
    id: "human",
    title: "HUMAN RADIOLOGIST",
    subtitle: "accept · edit · reject",
    accent: "#34A853",
    badge: "Mandatory Review Gate",
    roleSummary:
      "Non-bypassable clinician-in-the-loop gate: every verified finding card must be explicitly Accepted, Edited, or Rejected before report generation unlocks.",
    toolsAndGuards: "canSaveReview() · SQLite append-only audit trigger",
  },
  pipeline: {
    id: "pipeline",
    title: "DRAFTER & VALIDATORS",
    subtitle: "report · TTS · PDF export",
    accent: "#34A853",
    badge: "Output Synthesis",
    roleSummary:
      "Synthesizes plain-language comparison cards, concise spoken audio readouts, and the final audited PDF report excluding any rejected items.",
    toolsAndGuards: "drafter_agent · gate_validators · SavedReport PDF",
  },
};

interface AgenticFlowDiagramProps {
  compact?: boolean;
  showDescriptions?: boolean;
  runStatus?: RunStatus;
  steps?: Record<RunStepKey, StepStatus>;
  findingsCount?: number;
  heldBackCount?: number;
  decidedCount?: number;
}

export function AgenticFlowDiagram({
  compact = false,
  showDescriptions = true,
  runStatus = "idle",
  steps,
  findingsCount = 0,
  heldBackCount = 0,
  decidedCount = 0,
}: AgenticFlowDiagramProps) {
  const [selectedNode, setSelectedNode] = useState<string>("supervisor");

  const hasStarted = runStatus !== "idle";
  const scansDone =
    steps?.scans_read === "complete" || runStatus === "review" || runStatus === "saved";
  const comparedDone =
    steps?.compared === "complete" || runStatus === "review" || runStatus === "saved";
  const verifiedDone =
    steps?.evidence_checked === "complete" || runStatus === "review" || runStatus === "saved";
  const isSaved = runStatus === "saved";

  const cTask = hasStarted ? "×1" : "×0";
  const cRead = scansDone ? "×2" : steps?.scans_read === "active" ? "×1" : "×0";
  const cCompare = comparedDone ? "×1" : "×0";
  const cVerify = verifiedDone ? "×1" : "×0";
  const cHold = heldBackCount > 0 ? `×${heldBackCount}` : cVerify;
  const cHuman =
    runStatus === "saved"
      ? `×${Math.max(1, findingsCount)}`
      : decidedCount > 0
        ? `${decidedCount}/${findingsCount}`
        : "×0";

  const activeSpec = AGENTIC_NODES[selectedNode] ?? AGENTIC_NODES.supervisor;

  return (
    <div className="space-y-3" data-testid="agentic-flow-diagram">
      {/* Dark Reference-Style Graph Frame with Google 4-Color Top Accent */}
      <div className="rounded-2xl overflow-hidden border border-slate-300 shadow-elevated bg-[#121620] text-white">
        <GoogleColorBar className="h-1 w-full rounded-none" />

        {/* Diagram Top Caption Bar */}
        <div className="px-4 py-2.5 bg-[#171C28] border-b border-white/10 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-[#4285F4]" />
              <span className="w-2 h-2 rounded-full bg-[#EA4335]" />
              <span className="w-2 h-2 rounded-full bg-[#FBBC05]" />
              <span className="w-2 h-2 rounded-full bg-[#34A853]" />
            </span>
            <span className="text-xs font-bold tracking-tight text-white">
              BioImAgent · Multi-Agent Orchestration & Verification Flow
            </span>
          </div>
          <span className="text-[11px] text-slate-300 font-medium">
            {compact ? "Click any node to inspect" : "Google ADK · Parallel Readers · Verifier Loop · Human Review Gate"}
          </span>
        </div>

        {/* Responsive Directed SVG Graph (Modeled Directly After Reference Architecture) */}
        <div className="p-2 sm:p-4 overflow-x-auto">
          <svg
            viewBox="0 0 1060 470"
            role="img"
            aria-label="BioImAgent multi-agent workflow diagram showing Supervisor Coordinator delegating to Parallel Readers, Comparison Runner, and QA Verifier with an improvement loop, Human Radiologist review diamond, and Report Drafter pipeline"
            className={`w-full ${compact ? "min-w-[640px] max-h-[290px]" : "min-w-[760px] max-h-[430px]"} h-auto select-none`}
          >
            <defs>
              <marker id="arrow-muted" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#64748B" />
              </marker>
              <marker id="arrow-blue" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#4285F4" />
              </marker>
              <marker id="arrow-yellow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#FBBC05" />
              </marker>
              <marker id="arrow-red" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#EA4335" />
              </marker>
              <marker id="arrow-green" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#34A853" />
              </marker>
            </defs>

            {/* Subtle background grid dots */}
            <rect width="1060" height="470" fill="#121620" />

            {/* --- EDGES: Mission -> Supervisor -> 3 Specialist Runners --- */}
            <line x1="88" y1="305" x2="122" y2="305" stroke="#94A3B8" strokeWidth="1.5" markerEnd="url(#arrow-muted)" />

            {/* Supervisor -> Parallel Readers (Top, Blue) */}
            <path d="M 215 280 L 298 106" fill="none" stroke={hasStarted ? "#4285F4" : "#64748B"} strokeWidth="1.6" markerEnd={hasStarted ? "url(#arrow-blue)" : "url(#arrow-muted)"} />
            <text x="234" y="185" fill="#CBD5E1" fontSize="10" fontWeight="600">{`task ${cTask}`}</text>

            {/* Supervisor -> Comparison Runner (Middle, Yellow) */}
            <path d="M 248 292 L 298 208" fill="none" stroke={comparedDone ? "#FBBC05" : "#64748B"} strokeWidth="1.6" markerEnd={comparedDone ? "url(#arrow-yellow)" : "url(#arrow-muted)"} />
            <text x="253" y="246" fill="#CBD5E1" fontSize="10" fontWeight="600">{`task ${cCompare}`}</text>

            {/* Supervisor -> QA Verifier (Lower, Red) */}
            <path d="M 258 305 L 298 305" fill="none" stroke={verifiedDone ? "#EA4335" : "#64748B"} strokeWidth="1.6" markerEnd={verifiedDone ? "url(#arrow-red)" : "url(#arrow-muted)"} />
            <text x="263" y="297" fill="#CBD5E1" fontSize="10" fontWeight="600">{`task ${cVerify}`}</text>

            {/* Supervisor -> Final Verdict */}
            <path d="M 245 328 L 298 370" fill="none" stroke="#64748B" strokeWidth="1.4" markerEnd="url(#arrow-muted)" />

            {/* --- FAN-OUT: PARALLEL-READERS -> 3 Sub-Tools --- */}
            <path d="M 412 88 L 468 48" fill="none" stroke="#4285F4" strokeOpacity="0.75" strokeWidth="1.3" markerEnd="url(#arrow-blue)" />
            <text x="434" y="62" fill="#93C5FD" fontSize="9.5" fontWeight="600">{cTask}</text>

            <path d="M 412 96 L 468 96" fill="none" stroke="#4285F4" strokeOpacity="0.75" strokeWidth="1.3" markerEnd="url(#arrow-blue)" />
            <text x="435" y="90" fill="#93C5FD" fontSize="9.5" fontWeight="600">{cRead}</text>

            <path d="M 412 106 L 468 144" fill="none" stroke="#4285F4" strokeOpacity="0.75" strokeWidth="1.3" markerEnd="url(#arrow-blue)" />
            <text x="434" y="133" fill="#93C5FD" fontSize="9.5" fontWeight="600">{cRead}</text>

            {/* --- FAN-OUT: COMPARISON-RUNNER -> Alignment, Calipers, Refinement --- */}
            <path d="M 442 196 L 468 154" fill="none" stroke="#FBBC05" strokeOpacity="0.7" strokeWidth="1.3" markerEnd="url(#arrow-yellow)" />
            <path d="M 442 204 L 585 182" fill="none" stroke="#FBBC05" strokeOpacity="0.8" strokeWidth="1.4" markerEnd="url(#arrow-yellow)" />
            <text x="506" y="187" fill="#FDE047" fontSize="9.5" fontWeight="600">{cCompare}</text>

            <path d="M 442 212 L 625 232" fill="none" stroke="#FBBC05" strokeOpacity="0.8" strokeWidth="1.4" markerEnd="url(#arrow-yellow)" />
            <text x="526" y="218" fill="#FDE047" fontSize="9.5" fontWeight="600">{cCompare}</text>

            {/* --- FAN-OUT: QA-VERIFIER -> 4 Safety Sub-Checks --- */}
            <path d="M 416 294 L 468 264" fill="none" stroke="#EA4335" strokeOpacity="0.75" strokeWidth="1.3" markerEnd="url(#arrow-red)" />
            <text x="436" y="274" fill="#FCA5A5" fontSize="9.5" fontWeight="600">{cVerify}</text>

            <path d="M 416 302 L 468 304" fill="none" stroke="#EA4335" strokeOpacity="0.75" strokeWidth="1.3" markerEnd="url(#arrow-red)" />
            <text x="436" y="298" fill="#FCA5A5" fontSize="9.5" fontWeight="600">{cVerify}</text>

            <path d="M 416 310 L 468 344" fill="none" stroke="#EA4335" strokeOpacity="0.75" strokeWidth="1.3" markerEnd="url(#arrow-red)" />
            <text x="436" y="335" fill="#FCA5A5" fontSize="9.5" fontWeight="600">{cVerify}</text>

            <path d="M 416 318 L 468 386" fill="none" stroke="#EA4335" strokeOpacity="0.75" strokeWidth="1.3" markerEnd="url(#arrow-red)" />
            <text x="434" y="366" fill="#FCA5A5" fontSize="9.5" fontWeight="600">{cHold}</text>

            {/* --- DASHED IMPROVEMENT / VERIFICATION LOOP (flag_uncertain -> refine_flagged) --- */}
            <path
              d="M 594 386 Q 668 345 682 252"
              fill="none"
              stroke="#FBBC05"
              strokeWidth="1.5"
              strokeDasharray="5 4"
              markerEnd="url(#arrow-yellow)"
            />
            <text x="615" y="324" fill="#FDE68A" fontSize="10" fontWeight="600">
              verification loop
            </text>

            {/* --- CONVERGENCE TO RIGHT PIPELINE (Drafter -> Validators -> Report) --- */}
            <path d="M 705 182 L 774 202" fill="none" stroke="#34A853" strokeOpacity="0.85" strokeWidth="1.5" markerEnd="url(#arrow-green)" />
            <text x="734" y="188" fill="#86EFAC" fontSize="9.5" fontWeight="600">{cVerify}</text>

            <path d="M 745 232 L 774 214" fill="none" stroke="#34A853" strokeOpacity="0.85" strokeWidth="1.5" markerEnd="url(#arrow-green)" />
            <line x1="874" y1="208" x2="902" y2="208" stroke="#34A853" strokeWidth="1.5" markerEnd="url(#arrow-green)" />
            <line x1="984" y1="208" x2="1002" y2="208" stroke="#34A853" strokeWidth="1.5" markerEnd="url(#arrow-green)" />

            {/* --- HUMAN DIAMOND & REWORK FEEDBACK ARROWS --- */}
            <path d="M 356 392 L 456 432" fill="none" stroke="#34A853" strokeOpacity="0.8" strokeWidth="1.4" markerEnd="url(#arrow-green)" />
            <path
              d="M 444 438 Q 275 446 196 332"
              fill="none"
              stroke="#94A3B8"
              strokeWidth="1.3"
              strokeDasharray="4 4"
              markerEnd="url(#arrow-muted)"
            />
            <text x="292" y="412" fill="#CBD5E1" fontSize="9.5">
              rework + feedback
            </text>
            <path
              d="M 556 432 Q 820 420 942 230"
              fill="none"
              stroke="#34A853"
              strokeWidth="1.4"
              strokeDasharray="5 4"
              markerEnd="url(#arrow-green)"
            />
            <text x="748" y="388" fill="#86EFAC" fontSize="10" fontWeight="600">
              {`human gate (${cHuman})`}
            </text>

            {/* ================= NODES ================= */}

            {/* 1. Entry Oval: scan_pair */}
            <g>
              <ellipse cx="52" cy="305" rx="36" ry="18" fill="#1E2536" stroke="#64748B" strokeWidth="1.4" />
              <text x="52" y="308" textAnchor="middle" fill="#F8FAFC" fontSize="10.5" fontWeight="600">
                scan_pair
              </text>
            </g>

            {/* 2. SUPERVISOR · COORDINATOR */}
            <g
              onClick={() => setSelectedNode("supervisor")}
              className="cursor-pointer"
            >
              <rect
                x="124"
                y="280"
                width="134"
                height="50"
                rx="12"
                fill={selectedNode === "supervisor" ? "#1E3A8A" : "#1B2232"}
                stroke="#4285F4"
                strokeWidth={selectedNode === "supervisor" ? "2.4" : "1.6"}
              />
              <text x="191" y="301" textAnchor="middle" fill="#FFFFFF" fontSize="11" fontWeight="700">
                COORDINATOR
              </text>
              <text x="191" y="317" textAnchor="middle" fill="#93C5FD" fontSize="9.5">
                (plan · pair · verdict)
              </text>
            </g>

            {/* 3. PARALLEL-READERS (Top Runner, Blue) */}
            <g
              onClick={() => setSelectedNode("profiler")}
              className="cursor-pointer"
            >
              <rect
                x="300"
                y="78"
                width="112"
                height="38"
                rx="10"
                fill={selectedNode === "profiler" ? "#1E3A8A" : "#1B2232"}
                stroke="#4285F4"
                strokeWidth={selectedNode === "profiler" ? "2.4" : "1.6"}
              />
              <text x="356" y="101" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="700">
                SCAN-READERS
              </text>
            </g>

            {/* Scan-Reader Sub-Tools */}
            <g>
              <rect x="470" y="30" width="126" height="32" rx="9" fill="#171E2C" stroke="#334155" strokeWidth="1.3" />
              <text x="533" y="50" textAnchor="middle" fill="#E2E8F0" fontSize="10">
                validate_study_pair
              </text>

              <rect x="470" y="78" width="126" height="32" rx="9" fill="#171E2C" stroke="#334155" strokeWidth="1.3" />
              <text x="533" y="98" textAnchor="middle" fill="#E2E8F0" fontSize="10">
                read_prior_scan
              </text>

              <rect x="470" y="126" width="126" height="32" rx="9" fill="#171E2C" stroke="#334155" strokeWidth="1.3" />
              <text x="533" y="146" textAnchor="middle" fill="#E2E8F0" fontSize="10">
                read_current_slabs
              </text>
            </g>

            {/* 4. COMPARISON-RUNNER (Middle Runner, Yellow) */}
            <g
              onClick={() => setSelectedNode("runner")}
              className="cursor-pointer"
            >
              <rect
                x="300"
                y="186"
                width="142"
                height="38"
                rx="10"
                fill={selectedNode === "runner" ? "#422006" : "#1B2232"}
                stroke="#FBBC05"
                strokeWidth={selectedNode === "runner" ? "2.4" : "1.6"}
              />
              <text x="371" y="209" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="700">
                COMPARISON-RUNNER
              </text>
            </g>

            {/* Comparison Sub-Tools */}
            <g>
              <rect x="586" y="164" width="118" height="34" rx="9" fill="#171E2C" stroke="#FBBC05" strokeOpacity="0.55" strokeWidth="1.3" />
              <text x="645" y="185" textAnchor="middle" fill="#FEF08A" fontSize="10" fontWeight="600">
                measure_pair_mm
              </text>

              <rect x="626" y="216" width="118" height="34" rx="9" fill="#171E2C" stroke="#FBBC05" strokeOpacity="0.55" strokeWidth="1.3" />
              <text x="685" y="237" textAnchor="middle" fill="#FEF08A" fontSize="10" fontWeight="600">
                refine_flagged_cells
              </text>
            </g>

            {/* 5. QA-VERIFIER (Lower Runner, Red) */}
            <g
              onClick={() => setSelectedNode("verifier")}
              className="cursor-pointer"
            >
              <rect
                x="300"
                y="286"
                width="116"
                height="38"
                rx="10"
                fill={selectedNode === "verifier" ? "#450A0A" : "#1B2232"}
                stroke="#EA4335"
                strokeWidth={selectedNode === "verifier" ? "2.4" : "1.6"}
              />
              <text x="358" y="309" textAnchor="middle" fill="#FFFFFF" fontSize="10.5" fontWeight="700">
                QA-VERIFIER
              </text>
            </g>

            {/* QA-Verifier Sub-Tools */}
            <g>
              <rect x="470" y="246" width="124" height="30" rx="8" fill="#171E2C" stroke="#334155" strokeWidth="1.3" />
              <text x="532" y="265" textAnchor="middle" fill="#E2E8F0" fontSize="9.5">
                check_slice_evidence
              </text>

              <rect x="470" y="288" width="124" height="30" rx="8" fill="#171E2C" stroke="#334155" strokeWidth="1.3" />
              <text x="532" y="307" textAnchor="middle" fill="#E2E8F0" fontSize="9.5">
                block_xr_ct_sizes
              </text>

              <rect x="470" y="330" width="124" height="30" rx="8" fill="#171E2C" stroke="#334155" strokeWidth="1.3" />
              <text x="532" y="349" textAnchor="middle" fill="#E2E8F0" fontSize="9.5">
                strip_diagnostic_terms
              </text>

              <rect x="470" y="372" width="124" height="30" rx="8" fill="#171E2C" stroke="#EA4335" strokeOpacity="0.6" strokeWidth="1.3" />
              <text x="532" y="391" textAnchor="middle" fill="#FCA5A5" fontSize="9.5" fontWeight="600">
                hold_back_uncertain
              </text>
            </g>

            {/* FINAL VERDICT box */}
            <g>
              <rect x="300" y="356" width="108" height="34" rx="9" fill="#171E2C" stroke="#475569" strokeWidth="1.3" />
              <text x="354" y="377" textAnchor="middle" fill="#F1F5F9" fontSize="10" fontWeight="700">
                FINAL VERDICT
              </text>
            </g>

            {/* 6. HUMAN REVIEW DIAMOND (Bottom Center, Green) */}
            <g
              onClick={() => setSelectedNode("human")}
              className="cursor-pointer"
            >
              <polygon
                points="500,404 562,434 500,464 438,434"
                fill={selectedNode === "human" ? "#064E3B" : "#152621"}
                stroke="#34A853"
                strokeWidth={selectedNode === "human" ? "2.4" : "1.8"}
              />
              <text x="500" y="431" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700">
                HUMAN
              </text>
              <text x="500" y="444" textAnchor="middle" fill="#86EFAC" fontSize="8.8">
                accept / rework
              </text>
            </g>

            {/* 7. RIGHT CONVERGENCE PIPELINE (Drafter -> Validators -> Report) */}
            <g
              onClick={() => setSelectedNode("pipeline")}
              className="cursor-pointer"
            >
              <rect
                x="776"
                y="186"
                width="98"
                height="44"
                rx="10"
                fill={selectedNode === "pipeline" ? "#064E3B" : "#1B2232"}
                stroke="#34A853"
                strokeWidth="1.6"
              />
              <text x="825" y="205" textAnchor="middle" fill="#FFFFFF" fontSize="10" fontWeight="700">
                ADK DRAFTER
              </text>
              <text x="825" y="219" textAnchor="middle" fill="#86EFAC" fontSize="8.8">
                (cards + voice)
              </text>

              <rect
                x="904"
                y="186"
                width="80"
                height="44"
                rx="10"
                fill="#1B2232"
                stroke="#34A853"
                strokeOpacity="0.75"
                strokeWidth="1.4"
              />
              <text x="944" y="205" textAnchor="middle" fill="#F8FAFC" fontSize="9.5" fontWeight="700">
                VALIDATORS
              </text>
              <text x="944" y="219" textAnchor="middle" fill="#CBD5E1" fontSize="8.5">
                (gate merges)
              </text>

              <rect
                x="1004"
                y="190"
                width="48"
                height="36"
                rx="8"
                fill={isSaved ? "#34A853" : "#1E293B"}
                stroke="#34A853"
                strokeWidth="1.5"
              />
              <text
                x="1028"
                y="212"
                textAnchor="middle"
                fill="#FFFFFF"
                fontSize="9.5"
                fontWeight="700"
              >
                REPORT
              </text>
            </g>
          </svg>
        </div>

        {/* Interactive Node Inspector Bar */}
        <div className="px-4 py-3 bg-[#171C28] border-t border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <div className="space-y-0.5">
            <div className="flex items-center gap-2 flex-wrap">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: activeSpec.accent }}
              />
              <span className="font-bold text-white">{activeSpec.title}</span>
              <span className="px-2 py-0.5 rounded-full bg-white/10 text-slate-200 text-[10px] font-semibold">
                {activeSpec.badge}
              </span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">{activeSpec.roleSummary}</p>
          </div>
          <div className="text-[10px] font-mono text-slate-300 bg-black/35 px-2.5 py-1.5 rounded border border-white/10 shrink-0">
            {activeSpec.toolsAndGuards}
          </div>
        </div>
      </div>

      {/* Optional 4-Pillar Agentic Architecture Cards (Google 4-Color Coded) */}
      {showDescriptions && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 text-xs">
          <button
            type="button"
            onClick={() => setSelectedNode("profiler")}
            className="text-left rounded-xl border border-[#AECBFA] bg-white p-3 shadow-card hover:border-[#4285F4] transition-colors space-y-1"
          >
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#4285F4]" />
              <span className="font-bold text-light-text">1. Supervisor & Readers</span>
            </div>
            <p className="text-[11px] text-light-muted leading-relaxed">
              Coordinator pairs prior & current studies and fans out parallel multimodal CT/X-ray & report readers.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setSelectedNode("runner")}
            className="text-left rounded-xl border border-[#FDE293] bg-white p-3 shadow-card hover:border-[#FBBC05] transition-colors space-y-1"
          >
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#FBBC05]" />
              <span className="font-bold text-light-text">2. Comparison & Calipers</span>
            </div>
            <p className="text-[11px] text-light-muted leading-relaxed">
              Aligns anatomical slices (`nearest_z`), computes pixel-spacing millimeter changes, and refines flagged items.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setSelectedNode("verifier")}
            className="text-left rounded-xl border border-[#F6AEA9] bg-white p-3 shadow-card hover:border-[#EA4335] transition-colors space-y-1"
          >
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#EA4335]" />
              <span className="font-bold text-light-text">3. QA Verifier Loop</span>
            </div>
            <p className="text-[11px] text-light-muted leading-relaxed">
              Enforces slice provenance, blocks cross-modality `mm` claims, strips diagnostic terms, and holds back ambiguity.
            </p>
          </button>

          <button
            type="button"
            onClick={() => setSelectedNode("human")}
            className="text-left rounded-xl border border-[#A8DAB5] bg-white p-3 shadow-card hover:border-[#34A853] transition-colors space-y-1"
          >
            <div className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full bg-[#34A853]" />
              <span className="font-bold text-light-text">4. Human Review Gate</span>
            </div>
            <p className="text-[11px] text-light-muted leading-relaxed">
              Radiologist accepts, edits, or rejects every card before Gate Validators unlock the final PDF report.
            </p>
          </button>
        </div>
      )}
    </div>
  );
}
