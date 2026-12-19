import { BrowserRouter, Link, Route, Routes } from "react-router-dom";
import { Logo } from "./components/Logo";

function PlaceholderPage({ title }: { title: string }) {
  return (
    <div className="min-h-screen bg-dark-bg text-dark-text flex flex-col">
      <header className="h-12 px-4 border-b border-dark-border bg-dark-surface flex items-center justify-between">
        <Logo />
        <nav className="flex items-center gap-4 text-sm text-dark-muted">
          <Link to="/" className="hover:text-dark-text">
            Workspace
          </Link>
          <Link to="/about" className="hover:text-dark-text">
            About
          </Link>
          <Link to="/login" className="hover:text-dark-text">
            Sign in
          </Link>
        </nav>
      </header>
      <main className="flex-1 flex items-center justify-center p-8">
        <div className="rounded-lg border border-dark-border bg-dark-surface p-6 max-w-md w-full text-center">
          <h1 className="text-lg font-bold mb-2">{title}</h1>
          <p className="text-dark-muted">Placeholder route ready for UI implementation.</p>
        </div>
      </main>
    </div>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <Routes>
        <Route path="/login" element={<PlaceholderPage title="Sign in" />} />
        <Route path="/about" element={<PlaceholderPage title="About Second Opinion" />} />
        <Route path="/" element={<PlaceholderPage title="Workspace" />} />
      </Routes>
    </BrowserRouter>
  );
}

export default App;
