import { useState, type ReactElement } from "react";
import { createRoot } from "react-dom/client";
import { Link, MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { ErrorBoundary } from "../src/features/shared/components/ErrorBoundary";
import "../src/index.css";

function CrashingRoute({ shouldCrash }: { shouldCrash: boolean }): ReactElement {
  if (shouldCrash) {
    throw new Error("Controlled QA render error");
  }
  return <div data-testid="recovered-content">Route recovered cleanly</div>;
}

function HarnessApp(): ReactElement {
  const [shouldCrash, setShouldCrash] = useState(true);
  const location = useLocation();

  return (
    <div style={{ padding: "2rem" }}>
      <nav style={{ display: "flex", gap: "1rem", marginBottom: "1rem" }}>
        <Link to="/crash">Crashing Route</Link>
        <Link to="/healthy">Healthy Route</Link>
        <button
          type="button"
          onClick={() => setShouldCrash(false)}
          data-testid="fix-crash-btn"
        >
          Clear Error Condition
        </button>
      </nav>
      <ErrorBoundary resetKey={`${location.pathname}${location.search}`}>
        <Routes>
          <Route path="/crash" element={<CrashingRoute shouldCrash={shouldCrash} />} />
          <Route
            path="/healthy"
            element={<div data-testid="healthy-content">Healthy unrelated route</div>}
          />
        </Routes>
      </ErrorBoundary>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <MemoryRouter initialEntries={["/crash"]}>
    <HarnessApp />
  </MemoryRouter>
);
