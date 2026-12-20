import { Link, useLocation, useNavigate } from "react-router-dom";
import { useWorkspaceStore } from "../store/useWorkspaceStore";
import { getInitial } from "../utils/copy";
import { GoogleColorBar } from "./BrandPanel";
import { Logo } from "./Logo";

interface TopBarProps {
  caseTitle?: string;
}

export function TopBar({ caseTitle }: TopBarProps) {
  const location = useLocation();
  const navigate = useNavigate();
  const user = useWorkspaceStore((s) => s.user);
  const signOut = useWorkspaceStore((s) => s.signOut);
  const setShortcutsOpen = useWorkspaceStore((s) => s.setShortcutsOpen);

  const handleSignOut = async () => {
    await signOut();
    navigate("/login", { replace: true });
  };

  return (
    <div className="shrink-0 z-10 bg-light-surface border-b border-light-border shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
      {/* Full-width Google 4-Color Signature Top Bar */}
      <GoogleColorBar className="h-1 w-full rounded-none" />

      <header className="h-12 py-1.5 px-4 text-light-text flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link to="/" className="text-light-text hover:opacity-85 shrink-0" aria-label="BioImAgent home">
            <Logo className="w-7 h-7" />
          </Link>
          {caseTitle && (
            <>
              <span className="h-4 w-px bg-light-border-strong shrink-0" aria-hidden="true" />
              <span
                className="px-2.5 py-1 rounded-full bg-[#F4F8FF] border border-[#AECBFA] text-xs font-semibold text-[#185ABC] truncate"
                data-testid="topbar-case-title"
              >
                {caseTitle}
              </span>
            </>
          )}
        </div>

        <nav className="flex items-center gap-1 p-0.5 rounded-lg bg-light-subtle border border-light-border" aria-label="Main navigation">
          <Link
            to="/"
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              location.pathname === "/"
                ? "bg-white text-primary shadow-sm border border-light-border/80"
                : "text-light-muted hover:text-light-text"
            }`}
          >
            Workspace
          </Link>
          <Link
            to="/upload"
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              location.pathname === "/upload"
                ? "bg-white text-primary shadow-sm border border-light-border/80"
                : "text-light-muted hover:text-light-text"
            }`}
          >
            Upload scans
          </Link>
          <Link
            to="/about"
            className={`px-3 py-1 rounded-md text-xs font-semibold transition-colors ${
              location.pathname === "/about"
                ? "bg-white text-primary shadow-sm border border-light-border/80"
                : "text-light-muted hover:text-light-text"
            }`}
          >
            About & Architecture
          </Link>
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          {location.pathname === "/" && (
            <button
              type="button"
              onClick={() => setShortcutsOpen(true)}
              aria-label="Keyboard shortcuts"
              title="Keyboard shortcuts (?)"
              className="w-7 h-7 rounded-full border border-light-border-strong bg-light-subtle text-light-muted hover:text-light-text hover:bg-slate-200/60 text-xs font-bold flex items-center justify-center transition-colors"
            >
              ?
            </button>
          )}
          {user ? (
            <>
              <div className="flex items-center gap-2 pl-1">
                <span
                  className="w-7 h-7 rounded-full bg-primary-soft border border-[#AECBFA] text-primary text-xs font-bold flex items-center justify-center"
                  aria-hidden="true"
                >
                  {getInitial(user.name)}
                </span>
                <div className="hidden sm:flex flex-col leading-tight">
                  <span className="text-xs text-light-text font-semibold">{user.firstName}</span>
                  {user.role && (
                    <span className="text-[10px] text-light-muted font-medium">{user.role}</span>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={handleSignOut}
                className="px-2.5 py-1 rounded-md text-xs font-semibold text-light-muted border border-light-border-strong bg-white hover:text-light-text hover:bg-light-subtle transition-colors"
              >
                Sign out
              </button>
            </>
          ) : (
            <Link
              to="/login"
              className="px-3 py-1.5 rounded-md text-xs font-semibold bg-primary hover:bg-primary-hover text-white shadow-sm transition-colors"
            >
              Sign in
            </Link>
          )}
        </div>
      </header>
    </div>
  );
}
