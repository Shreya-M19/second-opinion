import { useEffect, type ReactNode } from "react";
import { Navigate } from "react-router-dom";
import { useWorkspaceStore } from "../store/useWorkspaceStore";

export function ProtectedRoute({ children }: { children: ReactNode }) {
  const user = useWorkspaceStore((s) => s.user);
  const authReady = useWorkspaceStore((s) => s.authReady);
  const initAuth = useWorkspaceStore((s) => s.initAuth);

  useEffect(() => {
    void initAuth();
  }, [initAuth]);

  if (!authReady) {
    return (
      <div className="min-h-screen bg-light-bg text-light-text flex items-center justify-center">
        <div className="flex items-center gap-2.5 px-4 py-2.5 rounded-full bg-white border border-light-border shadow-card text-xs font-semibold text-light-muted">
          <span
            className="w-3.5 h-3.5 rounded-full border-2 border-primary border-t-transparent animate-spin"
            aria-hidden="true"
          />
          <span>Loading workspace…</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}
