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
    <div className="min-h-screen grid grid-cols-1 lg:grid-cols-12 bg-light-bg text-light-text dark:bg-dark-bg dark:text-dark-text">
      {/* Left Brand Panel (#0B1A33) */}
      <section className="lg:col-span-6 bg-brand-panel text-white p-8 lg:p-12 flex flex-col justify-between">
        <div className="space-y-6">
          <div className="text-white">
            <Logo className="w-8 h-8" />
          </div>
          <GoogleColorBar className="h-1.5 w-28" />
          <div className="space-y-3 max-w-lg pt-2">
            <h1 className="text-2xl lg:text-3xl font-bold leading-tight tracking-tight">
              What changed since the last scan?
            </h1>
            <p className="text-sm text-[#DADCE0] leading-relaxed">
              Review follow-up chest scans side by side with earlier studies, inspect linked slices, and decide every item that enters your report.
            </p>
          </div>

          {/* Non-anatomical schematic viewport preview cards */}
          <div className="grid grid-cols-2 gap-3 max-w-md pt-2" aria-hidden="true">
            <div className="rounded-md border border-white/15 bg-black/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="px-1.5 py-0.5 rounded bg-white/15 text-[10px] font-bold">PRIOR</span>
                <span className="text-[10px] text-white/60">Slice 14 / 24</span>
              </div>
              <div className="h-24 rounded bg-[#1F242D] border border-white/10 flex items-center justify-center text-[11px] text-white/50">
                Earlier scan
              </div>
            </div>
            <div className="rounded-md border-2 border-google-blue bg-black/60 p-3 space-y-2">
              <div className="flex items-center justify-between">
                <span className="px-1.5 py-0.5 rounded bg-google-blue text-[10px] font-bold">CURRENT</span>
                <span className="text-[10px] text-white/60">Slice 14 / 24</span>
              </div>
              <div className="h-24 rounded bg-[#1F242D] border border-white/10 flex items-center justify-center relative text-[11px] text-white/70">
                <span>Follow-up scan</span>
                <span className="absolute right-4 top-3 w-6 h-6 rounded-full border-2 border-dashed border-google-red" />
              </div>
            </div>
          </div>

          <ul className="space-y-2.5 pt-2 text-sm font-medium text-white/95">
            <li className="flex items-center gap-2.5">
              <span className="w-2 h-2 rounded-full bg-google-blue shrink-0" aria-hidden="true" />
              <span>See it side by side.</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-2 h-2 rounded-full bg-google-yellow shrink-0" aria-hidden="true" />
              <span>Check the evidence.</span>
            </li>
            <li className="flex items-center gap-2.5">
              <span className="w-2 h-2 rounded-full bg-google-green shrink-0" aria-hidden="true" />
              <span>You decide.</span>
            </li>
          </ul>
        </div>

        <div className="pt-8 text-xs text-white/70">
          <Link to="/about" className="text-[#8AB4F8] hover:underline font-medium">
            About Second Opinion
          </Link>
        </div>
      </section>

      {/* Right Sign-In Form */}
      <main className="lg:col-span-6 flex items-center justify-center p-6 lg:p-12 bg-light-bg text-light-text dark:bg-dark-bg dark:text-dark-text">
        <div className="w-full max-w-md rounded-lg bg-light-surface dark:bg-dark-surface border border-light-border dark:border-dark-border shadow-sm p-6 sm:p-8 space-y-5">
          <div>
            <h2 className="text-xl font-bold">Sign in</h2>
            <p className="text-xs text-light-muted dark:text-dark-muted mt-1">
              Access your radiology comparison workspace.
            </p>
          </div>

          {sessionEnded && (
            <div
              role="status"
              className="rounded-sm bg-status-warning/20 border border-status-warning px-3 py-2 text-xs font-medium text-light-text dark:text-dark-text"
            >
              Your session ended. Please sign in again.
            </div>
          )}

          {displayedError && (
            <div
              role="alert"
              data-testid="login-error"
              className="rounded-sm bg-status-danger/10 border border-status-danger px-3 py-2 text-xs font-medium text-status-danger dark:text-[#FF8A80]"
            >
              {displayedError}
            </div>
          )}

          <form onSubmit={(e) => void handleSubmit(e)} noValidate className="space-y-4">
            <div className="space-y-1">
              <label htmlFor="work-email" className="block text-xs font-medium">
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
                className="w-full h-9 px-3 rounded-sm bg-light-bg dark:bg-dark-bg border border-light-border dark:border-dark-border text-sm focus:border-primary"
              />
            </div>

            <div className="space-y-1">
              <div className="flex items-center justify-between">
                <label htmlFor="password-input" className="block text-xs font-medium">
                  Password
                </label>
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="text-xs font-medium text-primary hover:underline"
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
                className="w-full h-9 px-3 rounded-sm bg-light-bg dark:bg-dark-bg border border-light-border dark:border-dark-border text-sm focus:border-primary"
              />
            </div>

            <button
              type="submit"
              disabled={authLoading}
              className="w-full h-9 rounded-sm bg-primary hover:bg-primary-hover disabled:opacity-50 text-white text-sm font-medium transition-colors"
            >
              {authLoading ? "Signing in…" : "Sign in"}
            </button>
          </form>

          {(hasGoogleSso || showDemoButton) && (
            <div className="space-y-2.5 pt-2 border-t border-light-border dark:border-dark-border">
              {hasGoogleSso && (
                <button
                  type="button"
                  onClick={() => void handleGoogle()}
                  disabled={authLoading}
                  className="w-full h-9 rounded-sm border border-light-border dark:border-dark-border bg-light-surface dark:bg-dark-surface-2 hover:bg-light-bg dark:hover:bg-dark-border/40 text-xs font-medium transition-colors"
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
                  className="w-full h-9 rounded-sm border border-google-blue/50 bg-google-blue/10 hover:bg-google-blue/20 text-primary dark:text-[#8AB4F8] text-xs font-bold transition-colors"
                >
                  Use demo account
                </button>
              )}
            </div>
          )}

          <p className="text-[11px] text-light-muted dark:text-dark-muted leading-relaxed pt-1">
            {RESEARCH_FINE_PRINT}
          </p>

          <div className="text-xs pt-1">
            <Link to="/about" className="text-primary dark:text-[#8AB4F8] hover:underline font-medium">
              About Second Opinion
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
