import type { RunStatus } from "../store/useWorkspaceStore";

interface StepBarProps {
  runStatus: RunStatus;
  hasDecisions: boolean;
}

const STEPS = [
  { num: 1, label: "Select studies" },
  { num: 2, label: "Compare" },
  { num: 3, label: "Review" },
  { num: 4, label: "Save" },
] as const;

export function StepBar({ runStatus, hasDecisions }: StepBarProps) {
  let activeIndex = 0; // 0 = Select studies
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
      className="h-10 shrink-0 px-4 bg-light-subtle border-b border-light-border flex items-center gap-2 overflow-x-auto"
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
                    ? "bg-primary-soft border-[#AECBFA] text-primary shadow-sm"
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
                      isActive
                        ? "bg-primary text-white"
                        : "bg-light-subtle text-light-muted border border-light-border-strong"
                    }`}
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
    </div>
  );
}
