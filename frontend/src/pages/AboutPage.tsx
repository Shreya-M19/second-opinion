import { Link } from "react-router-dom";
import { isPoweredByVisible } from "../api";
import { AGENTIC_NODES, AgenticFlowDiagram } from "../components/AgenticFlowDiagram";
import { GoogleColorBar } from "../components/BrandPanel";
import { Logo } from "../components/Logo";
import { TopBar } from "../components/TopBar";
import { useWorkspaceStore } from "../store/useWorkspaceStore";

const HOW_IT_WORKS = [
  {
    num: "1",
    title: "Select or upload studies",
    body: "Choose a longitudinal TCIA cohort or upload de-identified DICOM / chest radiograph studies.",
    color: "bg-[#E8F0FE] text-[#185ABC] border border-[#AECBFA]",
  },
  {
    num: "2",
    title: "Parallel multi-agent read",
    body: "Google ADK Coordinator delegates concurrent multimodal CT slab, chest X-ray, and prior-report readers.",
    color: "bg-[#FCE8E6] text-[#B31412] border border-[#F6AEA9]",
  },
  {
    num: "3",
    title: "Verifier loop & human review",
    body: "Calipers & QA Verifier audit slice provenance and hold back ambiguity; the radiologist decides every item.",
    color: "bg-[#FEF7E0] text-[#8D4B00] border border-[#FDE293]",
  },
  {
    num: "4",
    title: "Audited report export",
    body: "Gate validators verify 100% review completion, record an append-only audit trail, and export PDF.",
    color: "bg-[#E6F4EA] text-[#137333] border border-[#A8DAB5]",
  },
] as const;

const PRINCIPLES = [
  "AI suggests. The radiologist decides every card.",
  "Every finding links to exact prior and current slice evidence.",
  "Uncertain or unverified candidates are held back, never guessed.",
  "Millimeter sizes come strictly from deterministic pixel-spacing calipers (never across X-ray vs CT).",
] as const;

const GOOD_TO_KNOW = [
  "Supports longitudinal Chest CT → CT and prior Chest X-ray → CT.",
  "Authenticated via PBKDF2-SHA256 + signed HMAC HttpOnly cookies & CSRF guards.",
  "Research prototype built on public, de-identified TCIA cohorts (NLST & LIDC-IDRI).",
  "Not a medical device and not for clinical diagnostic decisions.",
] as const;

export function AboutPage() {
  const user = useWorkspaceStore((s) => s.user);
  const showPoweredBy = isPoweredByVisible();

  return (
    <div className="min-h-screen flex flex-col bg-light-bg text-light-text">
      <TopBar caseTitle="Architecture & Clinical Principles" />

      {/* Light Clinical Hero */}
      <header className="bg-gradient-to-b from-[#EAF2FF] via-[#F4F8FF] to-white border-b border-light-border px-6 py-10 lg:py-14">
        <div className="max-w-5xl mx-auto space-y-4">
          <div className="flex items-center justify-between gap-4">
            <Logo className="w-8 h-8" />
            <Link
              to={user ? "/" : "/login"}
              className="px-4 py-2 rounded-md bg-primary hover:bg-primary-hover text-white text-xs font-semibold shadow-sm transition-colors"
            >
              {user ? "Open workspace" : "Sign in to start"}
            </Link>
          </div>
          <GoogleColorBar className="h-1.5 w-28" />
          <h1 className="text-3xl lg:text-4xl font-bold tracking-tight text-light-text">
            A second pair of eyes that remembers the last scan.
          </h1>
          <p className="text-sm text-light-muted max-w-3xl leading-relaxed">
            BioImAgent combines a Google ADK multi-agent orchestration graph, multimodal chest imaging readers (Gemini & MedGemma 2), deterministic pixel-spacing calipers, and a non-bypassable human review gate to answer one focused clinical question: what changed since the earlier study?
          </p>
        </div>
      </header>

      <main className="flex-1 max-w-5xl w-full mx-auto px-6 py-10 space-y-10">
        {/* Interactive Agentic Flow Diagram & Node Descriptions */}
        <section className="space-y-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-light-text tracking-tight">
              Agentic Orchestration & Safety Verification Flow
            </h2>
            <p className="text-xs text-light-muted leading-relaxed">
              Every comparison run executes inside a bounded 8-step Google ADK agent graph (`SequentialAgent` → `ParallelAgent` → 2-pass `LoopAgent` verification loop → mandatory Radiologist Review diamond → Gate Validators). Click any node in the graph to inspect its tools and deterministic guardrails.
            </p>
          </div>

          <AgenticFlowDiagram />

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3.5 pt-2">
            {Object.values(AGENTIC_NODES).map((node) => (
              <div
                key={node.id}
                className="rounded-xl border border-light-border bg-white p-4 shadow-card space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-light-text">
                    <span
                      className="w-2.5 h-2.5 rounded-full shrink-0"
                      style={{ backgroundColor: node.accent }}
                    />
                    {node.title}
                  </span>
                </div>
                <div className="text-[10px] font-semibold text-primary">{node.badge}</div>
                <p className="text-xs text-light-muted leading-relaxed">{node.roleSummary}</p>
              </div>
            ))}
          </div>
        </section>

        {/* How it works */}
        <section className="space-y-4">
          <h2 className="text-base font-bold text-light-text">Four-step clinical workflow</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {HOW_IT_WORKS.map((step) => (
              <div
                key={step.num}
                className="rounded-xl border border-light-border bg-light-surface p-5 shadow-card space-y-3"
              >
                <span
                  className={`w-8 h-8 rounded-lg text-xs font-bold inline-flex items-center justify-center ${step.color}`}
                >
                  {step.num}
                </span>
                <h3 className="text-sm font-bold text-light-text">{step.title}</h3>
                <p className="text-xs text-light-muted leading-relaxed">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Principles & Good to know */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="rounded-xl border border-light-border bg-light-surface p-6 shadow-card space-y-3.5">
            <h2 className="text-base font-bold text-light-text">Clinical safety principles</h2>
            <ul className="space-y-2.5 text-xs text-light-text">
              {PRINCIPLES.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span
                    className="w-4 h-4 rounded-full bg-[#E6F4EA] text-[#137333] font-bold inline-flex items-center justify-center shrink-0 mt-0.5 text-[10px]"
                    aria-hidden="true"
                  >
                    ✓
                  </span>
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-xl border border-light-border bg-light-surface p-6 shadow-card space-y-3.5">
            <h2 className="text-base font-bold text-light-text">Good to know</h2>
            <ul className="space-y-2.5 text-xs text-light-muted">
              {GOOD_TO_KNOW.map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <span
                    className="w-4 h-4 rounded-full bg-[#E8F0FE] text-[#185ABC] font-bold inline-flex items-center justify-center shrink-0 mt-0.5 text-[10px]"
                    aria-hidden="true"
                  >
                    •
                  </span>
                  <span className="leading-relaxed">{item}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div>
          <Link
            to={user ? "/" : "/login"}
            className="inline-flex items-center px-5 py-2.5 rounded-md bg-primary hover:bg-primary-hover text-white text-sm font-semibold shadow-sm transition-colors"
          >
            {user ? "Open workspace" : "Sign in to start"}
          </Link>
        </div>
      </main>

      <footer className="bg-light-surface border-t border-light-border px-6 py-5 text-xs text-light-muted">
        <div className="max-w-5xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>Built in Pune · Research prototype</span>
          {showPoweredBy && <span>Built with Google AI</span>}
        </div>
      </footer>
    </div>
  );
}
