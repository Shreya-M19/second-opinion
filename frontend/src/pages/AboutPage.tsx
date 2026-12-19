import { Link } from "react-router-dom";
import { isPoweredByVisible } from "../api";
import { GoogleColorBar } from "../components/BrandPanel";
import { Logo } from "../components/Logo";
import { useWorkspaceStore } from "../store/useWorkspaceStore";

const HOW_IT_WORKS = [
  {
    num: "1",
    title: "Select studies",
    body: "Choose the current chest scan and the earlier chest CT or chest X-ray to compare.",
    color: "bg-[#E8F0FE] text-[#185ABC] border border-[#AECBFA]",
  },
  {
    num: "2",
    title: "Compare",
    body: "Both studies are read and matched by location so interval changes stand out clearly.",
    color: "bg-[#FCE8E6] text-[#B31412] border border-[#F6AEA9]",
  },
  {
    num: "3",
    title: "Review",
    body: "Jump directly to the source slices and accept, edit, or reject each drafted item.",
    color: "bg-[#FEF7E0] text-[#8D4B00] border border-[#FDE293]",
  },
  {
    num: "4",
    title: "Save",
    body: "Approve your reviewed summary and download a structured PDF comparison report.",
    color: "bg-[#E6F4EA] text-[#137333] border border-[#A8DAB5]",
  },
] as const;

const PRINCIPLES = [
  "AI suggests. You decide.",
  "Every change links to its evidence.",
  "Unclear findings are held back, not guessed.",
  "Sizes are compared only between scans of the same type.",
] as const;

const GOOD_TO_KNOW = [
  "Works with chest CT and chest X-ray.",
  "The demo uses public, de-identified images.",
  "Research prototype, not a medical device.",
  "Not for clinical decisions.",
] as const;

export function AboutPage() {
  const user = useWorkspaceStore((s) => s.user);
  const showPoweredBy = isPoweredByVisible();

  return (
    <div className="min-h-screen flex flex-col bg-light-bg text-light-text">
      {/* Light Clinical Hero */}
      <header className="bg-gradient-to-b from-[#EAF2FF] via-[#F4F8FF] to-white border-b border-light-border px-6 py-12 lg:py-16">
        <div className="max-w-4xl mx-auto space-y-5">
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
          <p className="text-sm text-light-muted max-w-2xl leading-relaxed">
            Second Opinion helps radiologists answer one focused question during follow-up chest imaging: what changed since the earlier study?
          </p>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10 space-y-10">
        {/* Why it exists */}
        <section className="rounded-xl border border-light-border bg-light-surface p-6 shadow-card space-y-2">
          <h2 className="text-base font-bold text-light-text">Why it exists</h2>
          <p className="text-sm text-light-muted leading-relaxed">
            Comparing follow-up chest scans against earlier studies and reports takes careful manual cross-checking across views and dates. Second Opinion lines up both scans side by side, highlights candidate changes with their exact source slices, and keeps every final decision in the reviewer’s hands.
          </p>
        </section>

        {/* How it works */}
        <section className="space-y-4">
          <h2 className="text-base font-bold text-light-text">How it works</h2>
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
            <h2 className="text-base font-bold text-light-text">Our principles</h2>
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
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>Built in Pune · Research prototype</span>
          {showPoweredBy && <span>Built with Google AI</span>}
        </div>
      </footer>
    </div>
  );
}
