import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { getApiMode, isDemoModeEnabled } from "../api";
import { AgenticFlowDiagram } from "../components/AgenticFlowDiagram";
import { GoogleColorBar } from "../components/BrandPanel";
import { Logo } from "../components/Logo";
import { useWorkspaceStore } from "../store/useWorkspaceStore";
import { LOGIN_ERRORS, RESEARCH_FINE_PRINT } from "../utils/copy";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function LoginPage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const sessionEnded = searchParams.get("expired") === "1";

  const user = useWorkspaceStore((s) => s.user);
  const authLoading = useWorkspaceStore((s) => s.authLoading);
  const authError = useWorkspaceStore((s) => s.authError);
  const signInWithEmail = useWorkspaceStore((s) => s.signInWithEmail);
  const registerWithEmail = useWorkspaceStore((s) => s.registerWithEmail);
  const signInWithGoogle = useWorkspaceStore((s) => s.signInWithGoogle);
  const signInDemo = useWorkspaceStore((s) => s.signInDemo);
  const clearAuthError = useWorkspaceStore((s) => s.clearAuthError);

  const [mode, setMode] = useState<"signin" | "register">("signin");
  const [reviewerName, setReviewerName] = useState("");
  const [role, setRole] = useState("Thoracic Radiologist");
  const [institution, setInstitution] = useState("Clinical Imaging Department");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  if (user) {
    return <Navigate to="/" replace />;
  }

  const isLive = getApiMode() === "live";
  const hasGoogleSso =
    isLive &&
    Boolean(import.meta.env.VITE_FIREBASE_API_KEY) &&
    !String(import.meta.env.VITE_FIREBASE_API_KEY).startsWith("REPLACE_WITH_");
  const showDemoButton = isDemoModeEnabled();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    clearAuthError();
    const trimmed = email.trim();
    if (!EMAIL_PATTERN.test(trimmed)) {
      setLocalError(LOGIN_ERRORS.invalidEmail);
      return;
    }
    if (password.length < 6) {
      setLocalError(LOGIN_ERRORS.shortPassword);
      return;
    }
    if (mode === "register" && reviewerName.trim().length < 2) {
      setLocalError("Enter your full clinician name (at least 2 characters).");
      return;
    }
    setLocalError(null);

    const ok =
      mode === "signin"
        ? await signInWithEmail(trimmed, password)
        : await registerWithEmail({
            email: trimmed,
            password,
            reviewerName: reviewerName.trim(),
            role,
            institution: institution.trim() || "Clinical Imaging",
          });

    if (ok) {
      navigate("/", { replace: true });
    }
  };

  const handleGoogle = async () => {
    setLocalError(null);
    clearAuthError();
    const ok = await signInWithGoogle();
    if (ok) {
      navigate("/", { replace: true });
    }
  };

  const handleDemo = async () => {
    setLocalError(null);
    clearAuthError();
    const ok = await signInDemo();
    if (ok) {
      navigate("/", { replace: true });
    }
  };

  const fillSeededCredentials = () => {
    setMode("signin");
    setEmail("radiologist@bioimagent.med");
    setPassword("BioImAgent2026");
    setLocalError(null);
    clearAuthError();
  };

  const displayedError = localError ?? authError;

  return (
    <div className="min-h-screen flex flex-col bg-light-bg text-light-text">
      <GoogleColorBar className="h-1 w-full rounded-none shrink-0" />

      <div className="flex-1 grid grid-cols-1 lg:grid-cols-12">
        {/* Left Clinical & Agentic Architecture Showcase Panel */}
        <section className="lg:col-span-7 bg-gradient-to-br from-[#EAF2FF] via-[#F4F8FF] to-white border-b lg:border-b-0 lg:border-r border-light-border p-7 lg:p-11 flex flex-col justify-between">
          <div className="space-y-5 max-w-2xl">
            <div className="flex items-center justify-between">
              <div className="text-light-text">
                <Logo className="w-8 h-8" />
              </div>
              <span className="px-2.5 py-1 rounded-full bg-white border border-light-border shadow-card text-[11px] font-semibold text-light-muted">
                Google ADK Multi-Agent Radiology Workspace
              </span>
            </div>

            <GoogleColorBar className="h-1.5 w-28" />

            <div className="space-y-2">
              <h1 className="text-2xl lg:text-3xl font-bold leading-tight tracking-tight text-light-text">
                What changed since the last scan?
              </h1>
              <p className="text-xs sm:text-sm text-light-muted leading-relaxed">
                BioImAgent pairs longitudinal chest CT and radiograph studies, orchestrates parallel multimodal readers with a deterministic caliper & QA verification loop, and places every final decision behind a mandatory radiologist review gate.
              </p>
            </div>

            {/* Interactive Reference-Inspired Agentic Flow Diagram */}
            <AgenticFlowDiagram compact showDescriptions={false} />

            <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs font-semibold text-light-text">
              <li className="flex items-center gap-2 rounded-lg bg-white/95 border border-light-border px-3 py-2 shadow-card">
                <span className="w-2.5 h-2.5 rounded-full bg-[#4285F4] shrink-0" aria-hidden="true" />
                <span>See it side by side.</span>
              </li>
              <li className="flex items-center gap-2 rounded-lg bg-white/95 border border-light-border px-3 py-2 shadow-card">
                <span className="w-2.5 h-2.5 rounded-full bg-[#FBBC05] shrink-0" aria-hidden="true" />
                <span>Check the evidence.</span>
              </li>
              <li className="flex items-center gap-2 rounded-lg bg-white/95 border border-light-border px-3 py-2 shadow-card">
                <span className="w-2.5 h-2.5 rounded-full bg-[#34A853] shrink-0" aria-hidden="true" />
                <span>You decide.</span>
              </li>
            </ul>
          </div>

          <div className="pt-5 text-xs text-light-muted flex items-center justify-between">
            <Link to="/about" className="text-primary hover:underline font-semibold">
              Explore full architecture & safety principles →
            </Link>
          </div>
        </section>

        {/* Right Authenticated Clinician Sign-In / Registration Card */}
        <main className="lg:col-span-5 flex items-center justify-center p-6 lg:p-10 bg-light-bg text-light-text">
          <div className="w-full max-w-md rounded-2xl bg-light-surface border border-light-border shadow-elevated p-6 sm:p-8 space-y-4">
            {/* Mode Switcher: Sign in | Create account */}
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold text-light-text tracking-tight">
                  {mode === "signin" ? "Clinician sign in" : "Create clinician account"}
                </h2>
                <p className="text-xs text-light-muted mt-0.5">
                  Authenticated radiology review & audit session.
                </p>
              </div>
              <div
                className="inline-flex p-0.5 rounded-lg bg-light-subtle border border-light-border shrink-0"
                role="tablist"
                aria-label="Authentication mode"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "signin"}
                  onClick={() => {
                    setMode("signin");
                    setLocalError(null);
                    clearAuthError();
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    mode === "signin"
                      ? "bg-white text-primary shadow-sm"
                      : "text-light-muted hover:text-light-text"
                  }`}
                >
                  Login
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === "register"}
                  data-testid="tab-register"
                  onClick={() => {
                    setMode("register");
                    setLocalError(null);
                    clearAuthError();
                  }}
                  className={`px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    mode === "register"
                      ? "bg-white text-primary shadow-sm"
                      : "text-light-muted hover:text-light-text"
                  }`}
                >
                  Register
                </button>
              </div>
            </div>

            {/* Security Guardrail Badges */}
            <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
              <span className="px-2 py-0.5 rounded-full bg-[#E8F0FE] text-[#185ABC] border border-[#AECBFA]">
                PBKDF2-SHA256 Auth
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#E6F4EA] text-[#137333] border border-[#A8DAB5]">
                HMAC HttpOnly Session
              </span>
              <span className="px-2 py-0.5 rounded-full bg-[#FEF7E0] text-[#8D4B00] border border-[#FDE293]">
                CSRF Protected
              </span>
            </div>

            {sessionEnded && (
              <div
                role="status"
                className="rounded-md bg-[#FEF7E0] border border-[#FDE293] px-3.5 py-2.5 text-xs font-medium text-[#8D4B00]"
              >
                Your session ended. Please sign in again.
              </div>
            )}

            {displayedError && (
              <div
                role="alert"
                data-testid="login-error"
                className="rounded-md bg-[#FCE8E6] border border-[#F6AEA9] px-3.5 py-2.5 text-xs font-medium text-[#B31412]"
              >
                {displayedError}
              </div>
            )}

            <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-3.5">
              {mode === "register" && (
                <>
                  <div className="space-y-1">
                    <label htmlFor="reviewer-name" className="block text-xs font-semibold text-light-text">
                      Full name
                    </label>
                    <input
                      id="reviewer-name"
                      type="text"
                      value={reviewerName}
                      onChange={(e) => {
                        setReviewerName(e.target.value);
                        setLocalError(null);
                      }}
                      placeholder="Dr. Shreya Sancheti"
                      className="w-full h-9.5 py-2 px-3 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text focus:bg-white focus:border-primary"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <label htmlFor="reviewer-role" className="block text-xs font-semibold text-light-text">
                        Specialty / Role
                      </label>
                      <select
                        id="reviewer-role"
                        value={role}
                        onChange={(e) => setRole(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text focus:bg-white focus:border-primary"
                      >
                        <option value="Thoracic Radiologist">Thoracic Radiologist</option>
                        <option value="Diagnostic Radiologist">Diagnostic Radiologist</option>
                        <option value="Radiology Resident">Radiology Resident</option>
                        <option value="Clinical Researcher">Clinical Researcher</option>
                      </select>
                    </div>
                    <div className="space-y-1">
                      <label htmlFor="reviewer-inst" className="block text-xs font-semibold text-light-text">
                        Institution
                      </label>
                      <input
                        id="reviewer-inst"
                        type="text"
                        value={institution}
                        onChange={(e) => setInstitution(e.target.value)}
                        className="w-full h-9 px-2.5 rounded-md bg-light-subtle border border-light-border-strong text-xs text-light-text focus:bg-white focus:border-primary"
                      />
                    </div>
                  </div>
                </>
              )}

              <div className="space-y-1">
                <label htmlFor="work-email" className="block text-xs font-semibold text-light-text">
                  Work email
                </label>
                <input
                  id="work-email"
                  type="email"
                  autoComplete="email"
                  value={email}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="radiologist@bioimagent.med"
                  className="w-full h-10 px-3.5 rounded-md bg-light-subtle border border-light-border-strong text-sm text-light-text placeholder:text-slate-400 focus:bg-white focus:border-primary transition-colors"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between">
                  <label htmlFor="password-input" className="block text-xs font-semibold text-light-text">
                    Password
                  </label>
                  <button
                    type="button"
                    onClick={() => setShowPassword((prev) => !prev)}
                    className="text-xs font-semibold text-primary hover:underline"
                  >
                    {showPassword ? "Hide" : "Show"}
                  </button>
                </div>
                <input
                  id="password-input"
                  type={showPassword ? "text" : "password"}
                  autoComplete={mode === "signin" ? "current-password" : "new-password"}
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    setLocalError(null);
                  }}
                  placeholder="At least 6 characters"
                  className="w-full h-10 px-3.5 rounded-md bg-light-subtle border border-light-border-strong text-sm text-light-text placeholder:text-slate-400 focus:bg-white focus:border-primary transition-colors"
                />
              </div>

              <button
                type="submit"
                disabled={authLoading}
                className="w-full h-10 rounded-md bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-sm font-semibold shadow-sm transition-colors"
              >
                {authLoading
                  ? mode === "signin"
                    ? "Signing in…"
                    : "Creating account…"
                  : mode === "signin"
                    ? "Sign in"
                    : "Create account & sign in"}
              </button>
            </form>

            {(hasGoogleSso || showDemoButton) && (
              <div className="space-y-2 pt-3 border-t border-light-border">
                {mode === "signin" && (
                  <button
                    type="button"
                    onClick={fillSeededCredentials}
                    data-testid="fill-seeded-button"
                    className="w-full h-9 rounded-md border border-light-border-strong bg-light-subtle hover:bg-slate-200/60 text-light-text text-xs font-semibold transition-colors"
                  >
                    Fill verified clinician login (Dr. Meera Patel)
                  </button>
                )}

                {hasGoogleSso && (
                  <button
                    type="button"
                    onClick={() => void handleGoogle()}
                    disabled={authLoading}
                    className="w-full h-9.5 py-2 rounded-md border border-light-border-strong bg-white hover:bg-light-subtle text-light-text text-xs font-semibold transition-colors"
                  >
                    Sign in with Google
                  </button>
                )}

                {showDemoButton && (
                  <button
                    type="button"
                    onClick={() => void handleDemo()}
                    disabled={authLoading}
                    data-testid="demo-signin-button"
                    className="w-full h-9.5 py-2 rounded-md border border-[#AECBFA] bg-primary-soft hover:bg-[#D2E3FC] text-primary text-xs font-bold transition-colors"
                  >
                    Use demo account
                  </button>
                )}
              </div>
            )}

            <p className="text-[11px] text-light-muted leading-relaxed pt-1">
              {RESEARCH_FINE_PRINT}
            </p>
          </div>
        </main>
      </div>
    </div>
  );
}
