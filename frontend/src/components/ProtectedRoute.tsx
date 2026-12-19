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
      <div className="min-h-screen bg-dark-bg text-dark-text flex items-center justify-center">
        <div className="text-sm text-dark-muted">Loading workspace…</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
}
