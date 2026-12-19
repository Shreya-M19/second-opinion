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
    color: "bg-google-blue text-white",
  },
  {
    num: "2",
    title: "Compare",
    body: "Both studies are read and matched by location so interval changes stand out clearly.",
    color: "bg-google-red text-white",
  },
  {
    num: "3",
    title: "Review",
    body: "Jump directly to the source slices and accept, edit, or reject each drafted item.",
    color: "bg-google-yellow text-[#202124]",
  },
  {
    num: "4",
    title: "Save",
    body: "Approve your reviewed summary and download a structured PDF comparison report.",
    color: "bg-google-green text-white",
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
    <div className="min-h-screen flex flex-col bg-light-bg text-light-text dark:bg-dark-bg dark:text-dark-text">
      {/* Hero on #0B1A33 */}
      <header className="bg-brand-panel text-white px-6 py-12 lg:py-16">
        <div className="max-w-4xl mx-auto space-y-5">
          <div className="flex items-center justify-between gap-4">
            <Logo className="w-8 h-8" />
            <Link
              to={user ? "/" : "/login"}
              className="px-4 py-2 rounded-sm bg-primary hover:bg-primary-hover text-white text-xs font-medium transition-colors"
            >
              {user ? "Open workspace" : "Sign in to start"}
            </Link>
          </div>
          <GoogleColorBar className="h-1.5 w-28" />
          <h1 className="text-2xl lg:text-3xl font-bold tracking-tight">
            A second pair of eyes that remembers the last scan.
          </h1>
          <p className="text-sm text-[#DADCE0] max-w-2xl leading-relaxed">
            Second Opinion helps radiologists answer one focused question during follow-up chest imaging: what changed since the earlier study?
          </p>
        </div>
      </header>

      <main className="flex-1 max-w-4xl w-full mx-auto px-6 py-10 space-y-10">
        {/* Why it exists */}
        <section className="space-y-2">
          <h2 className="text-base font-bold">Why it exists</h2>
          <p className="text-sm text-light-muted dark:text-dark-muted leading-relaxed">
            Comparing follow-up chest scans against earlier studies and reports takes careful manual cross-checking across views and dates. Second Opinion lines up both scans side by side, highlights candidate changes with their exact source slices, and keeps every final decision in the reviewer’s hands.
          </p>
        </section>

        {/* How it works */}
        <section className="space-y-4">
          <h2 className="text-base font-bold">How it works</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            {HOW_IT_WORKS.map((step) => (
              <div
                key={step.num}
                className="rounded-md border border-light-border dark:border-dark-border bg-light-surface dark:bg-dark-surface p-4 space-y-2.5"
              >
                <span
                  className={`w-7 h-7 rounded-full text-xs font-bold inline-flex items-center justify-center ${step.color}`}
                >
                  {step.num}
                </span>
                <h3 className="text-sm font-bold">{step.title}</h3>
                <p className="text-xs text-light-muted dark:text-dark-muted leading-relaxed">
                  {step.body}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Principles & Good to know */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <section className="rounded-md border border-light-border dark:border-dark-border bg-light-surface dark:bg-dark-surface p-5 space-y-3">
            <h2 className="text-base font-bold">Our principles</h2>
            <ul className="space-y-2 text-xs">
              {PRINCIPLES.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="text-google-green font-bold" aria-hidden="true">
                    ✓
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="rounded-md border border-light-border dark:border-dark-border bg-light-surface dark:bg-dark-surface p-5 space-y-3">
            <h2 className="text-base font-bold">Good to know</h2>
            <ul className="space-y-2 text-xs text-light-muted dark:text-dark-muted">
              {GOOD_TO_KNOW.map((item) => (
                <li key={item} className="flex items-start gap-2">
                  <span className="text-google-blue font-bold" aria-hidden="true">
                    •
                  </span>
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div>
          <Link
            to={user ? "/" : "/login"}
            className="inline-flex items-center px-5 py-2.5 rounded-sm bg-primary hover:bg-primary-hover text-white text-sm font-medium transition-colors"
          >
            {user ? "Open workspace" : "Sign in to start"}
          </Link>
        </div>
      </main>

      <footer className="border-t border-light-border dark:border-dark-border px-6 py-5 text-xs text-light-muted dark:text-dark-muted">
        <div className="max-w-4xl mx-auto flex flex-wrap items-center justify-between gap-2">
          <span>Built in Pune · Research prototype</span>
          {showPoweredBy && <span>Built with Google AI</span>}
        </div>
      </footer>
    </div>
  );
}
