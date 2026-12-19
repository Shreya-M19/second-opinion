import { Link, useLocation, useNavigate } from "react-router-dom";
import { useWorkspaceStore } from "../store/useWorkspaceStore";
import { getInitial } from "../utils/copy";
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
    <header className="h-12 shrink-0 px-4 bg-dark-surface border-b border-dark-border text-dark-text flex items-center justify-between gap-4">
      <div className="flex items-center gap-3 min-w-0">
        <Link to="/" className="text-dark-text hover:opacity-90 shrink-0" aria-label="Second Opinion home">
          <Logo className="w-7 h-7" />
        </Link>
        {caseTitle && (
          <>
            <span className="h-4 w-px bg-dark-border shrink-0" aria-hidden="true" />
            <span className="text-sm font-medium text-dark-muted truncate" data-testid="topbar-case-title">
              {caseTitle}
            </span>
          </>
        )}
      </div>

      <nav className="flex items-center gap-1" aria-label="Main navigation">
        <Link
          to="/"
          className={`px-3 py-1.5 rounded-sm text-sm font-medium transition-colors ${
            location.pathname === "/"
              ? "bg-dark-surface-2 text-dark-text"
              : "text-dark-muted hover:text-dark-text hover:bg-dark-surface-2/60"
          }`}
        >
          Workspace
        </Link>
        <Link
          to="/about"
          className={`px-3 py-1.5 rounded-sm text-sm font-medium transition-colors ${
            location.pathname === "/about"
              ? "bg-dark-surface-2 text-dark-text"
              : "text-dark-muted hover:text-dark-text hover:bg-dark-surface-2/60"
          }`}
        >
          About
        </Link>
      </nav>

      <div className="flex items-center gap-2.5 shrink-0">
        {location.pathname === "/" && (
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            aria-label="Keyboard shortcuts"
            title="Keyboard shortcuts (?)"
            className="w-7 h-7 rounded-full border border-dark-border bg-dark-surface-2 text-dark-muted hover:text-dark-text text-xs font-bold flex items-center justify-center transition-colors"
          >
            ?
          </button>
        )}
        {user ? (
          <>
            <div className="flex items-center gap-2">
              <span
                className="w-7 h-7 rounded-full bg-primary/20 border border-primary/40 text-[#8AB4F8] text-xs font-bold flex items-center justify-center"
                aria-hidden="true"
              >
                {getInitial(user.name)}
              </span>
              <span className="text-sm text-dark-text font-medium">{user.firstName}</span>
            </div>
            <button
              type="button"
              onClick={handleSignOut}
              className="px-2.5 py-1 rounded-sm text-xs font-medium text-dark-muted border border-dark-border hover:text-dark-text hover:bg-dark-surface-2 transition-colors"
            >
              Sign out
            </button>
          </>
        ) : (
          <Link
            to="/login"
            className="px-3 py-1.5 rounded-sm text-xs font-medium bg-primary hover:bg-primary-hover text-white transition-colors"
          >
            Sign in
          </Link>
        )}
      </div>
    </header>
  );
}
