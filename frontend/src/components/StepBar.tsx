import { useWorkspaceStore, type RunStatus } from "../store/useWorkspaceStore";

interface StepBarProps {
  runStatus: RunStatus;
  hasDecisions: boolean;
}

const STEPS = [
  {
    num: 1,
    label: "Select studies",
    activePill: "bg-[#E8F0FE] border-[#4285F4] text-[#185ABC]",
    badgeActive: "bg-[#4285F4] text-white",
    dotColor: "#4285F4",
  },
  {
    num: 2,
    label: "Compare",
    activePill: "bg-[#FCE8E6] border-[#EA4335] text-[#B31412]",
    badgeActive: "bg-[#EA4335] text-white",
    dotColor: "#EA4335",
  },
  {
    num: 3,
    label: "Review",
    activePill: "bg-[#FEF7E0] border-[#FBBC05] text-[#8D4B00]",
    badgeActive: "bg-[#FBBC05] text-[#202124]",
    dotColor: "#FBBC05",
  },
  {
    num: 4,
    label: "Save",
    activePill: "bg-[#E6F4EA] border-[#34A853] text-[#137333]",
    badgeActive: "bg-[#34A853] text-white",
    dotColor: "#34A853",
  },
] as const;

export function StepBar({ runStatus, hasDecisions }: StepBarProps) {
  const workspaceView = useWorkspaceStore((s) => s.workspaceView);
  const setWorkspaceView = useWorkspaceStore((s) => s.setWorkspaceView);

  let activeIndex = 0;
  let completedUpTo = -1;

  if (runStatus === "running" || runStatus === "needs_choice" || runStatus === "failed") {
    activeIndex = 1;
    completedUpTo = 0;
  } else if (runStatus === "review") {
    activeIndex = hasDecisions ? 3 : 2;
    completedUpTo = 1;
  } else if (runStatus === "saved") {
    activeIndex = -1;
    completedUpTo = 3;
  }

  return (
    <div
      className="h-10 shrink-0 px-4 bg-light-subtle border-b border-light-border flex items-center justify-between gap-3 overflow-x-auto"
      aria-label="Workflow progress"
    >
      <ol className="flex items-center gap-2 text-xs font-semibold">
        {STEPS.map((step, idx) => {
          const isComplete = idx <= completedUpTo;
          const isActive = idx === activeIndex;
          return (
            <li key={step.num} className="flex items-center gap-2">
              <div
                className={`h-7 flex items-center gap-1.5 px-2.5 rounded-full border transition-colors whitespace-nowrap ${
                  isActive
                    ? `${step.activePill} shadow-sm`
                    : isComplete
                      ? "bg-[#E6F4EA] border-[#A8DAB5] text-[#137333]"
                      : "bg-white border-light-border text-light-muted"
                }`}
                aria-current={isActive ? "step" : undefined}
              >
                {isComplete ? (
                  <svg
                    viewBox="0 0 16 16"
                    className="w-3.5 h-3.5 text-[#137333] shrink-0"
                    fill="none"
                    aria-hidden="true"
                  >
                    <circle cx="8" cy="8" r="7" fill="currentColor" opacity="0.18" />
                    <path
                      d="M4.8 8.2L7 10.4L11.2 5.8"
                      stroke="currentColor"
                      strokeWidth="1.8"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                ) : (
                  <span
                    className={`w-4 h-4 rounded-full text-[10px] font-bold flex items-center justify-center shrink-0 ${
                      isActive ? step.badgeActive : "text-white"
                    }`}
                    style={!isActive ? { backgroundColor: step.dotColor, opacity: 0.72 } : undefined}
                  >
                    {step.num}
                  </span>
                )}
                <span>{step.label}</span>
              </div>
              {idx < STEPS.length - 1 && (
                <span className="text-slate-400 select-none" aria-hidden="true">
                  →
                </span>
              )}
            </li>
          );
        })}
      </ol>

      {/* Center Stage Mode Switcher: Side-by-side Scans <-> Live Agentic Flow Diagram */}
      <div
        className="inline-flex items-center p-0.5 rounded-lg bg-white border border-light-border-strong shrink-0 shadow-sm"
        role="group"
        aria-label="Workspace center view"
      >
        <button
          type="button"
          onClick={() => setWorkspaceView("scans")}
          aria-pressed={workspaceView === "scans"}
          data-testid="toggle-scans-view"
          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap ${
            workspaceView === "scans"
              ? "bg-primary text-white shadow-sm"
              : "text-light-muted hover:text-light-text"
          }`}
        >
          Scan viewer
        </button>
        <button
          type="button"
          onClick={() => setWorkspaceView("agentic")}
          aria-pressed={workspaceView === "agentic"}
          data-testid="toggle-agentic-view"
          className={`px-2.5 py-1 rounded-md text-[11px] font-semibold transition-colors whitespace-nowrap flex items-center gap-1.5 ${
            workspaceView === "agentic"
              ? "bg-[#121620] text-white shadow-sm"
              : "text-light-muted hover:text-light-text"
          }`}
        >
          <span className="inline-flex items-center gap-0.5" aria-hidden="true">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4285F4]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#EA4335]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#FBBC05]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#34A853]" />
          </span>
          <span>Agentic flow</span>
        </button>
      </div>
    </div>
  );
}
