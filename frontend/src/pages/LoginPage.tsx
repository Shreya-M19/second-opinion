import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import { getApiMode, isDemoModeEnabled } from "../api";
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
  const signInWithGoogle = useWorkspaceStore((s) => s.signInWithGoogle);
  const signInDemo = useWorkspaceStore((s) => s.signInDemo);
  const clearAuthError = useWorkspaceStore((s) => s.clearAuthError);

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
    setLocalError(null);
    const ok = await signInWithEmail(trimmed, password);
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

  const displayedError = localError ?? authError;

  return (
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-light-bg text-light-text">
      {/* Left Clinical Showcase Panel */}
      <section className="lg:col-span-6 bg-gradient-to-br from-[#EAF2FF] via-[#F4F8FF] to-white border-b lg:border-b-0 lg:border-r border-light-border p-8 lg:p-14 flex flex-col justify-between">
        <div className="space-y-7 max-w-xl">
          <div className="flex items-center justify-between">
            <div className="text-light-text">
              <Logo className="w-8 h-8" />
            </div>
            <span className="px-2.5 py-1 rounded-full bg-white border border-light-border shadow-card text-[11px] font-semibold text-light-muted">
              Chest imaging review
            </span>
          </div>

          <GoogleColorBar className="h-1.5 w-28" />

          <div className="space-y-3 pt-1">
            <h1 className="text-3xl lg:text-4xl font-bold leading-tight tracking-tight text-light-text">
              What changed since the last scan?
            </h1>
            <p className="text-sm text-light-muted leading-relaxed">
              Review follow-up chest scans side by side with earlier studies, inspect linked slices, and decide every item that enters your report.
            </p>
          </div>

          {/* Non-anatomical schematic viewport preview card */}
          <div
            className="rounded-xl border border-light-border bg-white p-3.5 shadow-elevated space-y-2.5 max-w-lg"
            aria-hidden="true"
          >
            <div className="flex items-center justify-between px-1 text-[11px] text-light-muted font-medium">
              <span>Side-by-side comparison</span>
              <span className="px-2 py-0.5 rounded-full bg-[#FEF7E0] text-[#8D4B00] border border-[#FDE293] font-semibold text-[10px]">
                AI draft · Review required
              </span>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-lg border border-slate-300 bg-viewport-bg p-3 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="px-1.5 py-0.5 rounded bg-white/15 text-white text-[10px] font-bold tracking-wide">
                    PRIOR
                  </span>
                  <span className="text-[10px] text-slate-300 tabular-nums">Slice 14 / 24</span>
                </div>
                <div className="h-24 rounded-md bg-slate-900 border border-white/10 flex items-center justify-center text-[11px] text-slate-300">
                  Earlier scan
                </div>
              </div>
              <div className="rounded-lg border-2 border-primary bg-viewport-bg p-3 space-y-2 shadow-sm">
                <div className="flex items-center justify-between">
                  <span className="px-1.5 py-0.5 rounded bg-primary text-white text-[10px] font-bold tracking-wide">
                    CURRENT
                  </span>
                  <span className="text-[10px] text-slate-300 tabular-nums">Slice 14 / 24</span>
                </div>
                <div className="h-24 rounded-md bg-slate-900 border border-white/10 flex items-center justify-center relative text-[11px] text-slate-200">
                  <span>Follow-up scan</span>
                  <span className="absolute right-4 top-3 w-6 h-6 rounded-full border-2 border-dashed border-[#EA4335]" />
                </div>
              </div>
            </div>
          </div>

          <ul className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 text-xs font-semibold text-light-text">
            <li className="flex items-center gap-2 rounded-lg bg-white/90 border border-light-border px-3 py-2.5 shadow-card">
              <span className="w-2.5 h-2.5 rounded-full bg-google-blue shrink-0" aria-hidden="true" />
              <span>See it side by side.</span>
            </li>
            <li className="flex items-center gap-2 rounded-lg bg-white/90 border border-light-border px-3 py-2.5 shadow-card">
              <span className="w-2.5 h-2.5 rounded-full bg-google-yellow shrink-0" aria-hidden="true" />
              <span>Check the evidence.</span>
            </li>
            <li className="flex items-center gap-2 rounded-lg bg-white/90 border border-light-border px-3 py-2.5 shadow-card">
              <span className="w-2.5 h-2.5 rounded-full bg-google-green shrink-0" aria-hidden="true" />
              <span>You decide.</span>
            </li>
          </ul>
        </div>

        <div className="pt-8 text-xs text-light-muted flex items-center justify-between">
          <Link to="/about" className="text-primary hover:underline font-semibold">
            About Second Opinion →
          </Link>
        </div>
      </section>

      {/* Right Sign-In Form */}
      <main className="lg:col-span-6 flex items-center justify-center p-6 lg:p-12 bg-light-bg text-light-text">
        <div className="w-full max-w-md rounded-2xl bg-light-surface border border-light-border shadow-elevated p-7 sm:p-9 space-y-5">
          <div>
            <h2 className="text-xl font-bold text-light-text tracking-tight">Sign in</h2>
            <p className="text-xs text-light-muted mt-1">
              Access your radiology comparison workspace.
            </p>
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

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
            <div className="space-y-1.5">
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
                placeholder="name@hospital.org"
                className="w-full h-10 px-3.5 rounded-md bg-light-subtle border border-light-border-strong text-sm text-light-text placeholder:text-slate-400 focus:bg-white focus:border-primary transition-colors"
              />
            </div>

            <div className="space-y-1.5">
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
                autoComplete="current-password"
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
              {authLoading ? "Signing in…" : "Sign in"}
            </button>
          </form>

          {(hasGoogleSso || showDemoButton) && (
            <div className="space-y-2.5 pt-3 border-t border-light-border">
              {hasGoogleSso && (
                <button
                  type="button"
                  onClick={() => void handleGoogle()}
                  disabled={authLoading}
                  className="w-full h-10 rounded-md border border-light-border-strong bg-white hover:bg-light-subtle text-light-text text-xs font-semibold transition-colors"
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
                  className="w-full h-10 rounded-md border border-[#AECBFA] bg-primary-soft hover:bg-[#D2E3FC] text-primary text-xs font-bold transition-colors"
                >
                  Use demo account
                </button>
              )}
            </div>
          )}

          <p className="text-[11px] text-light-muted leading-relaxed pt-1">
            {RESEARCH_FINE_PRINT}
          </p>

          <div className="text-xs pt-0.5">
            <Link to="/about" className="text-primary hover:underline font-semibold">
              About Second Opinion
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
