import { lazy, Suspense, useState } from "react";
import { Navigate, Route, Routes, useNavigate } from "react-router-dom";
import { LogOut, Wallet } from "lucide-react";
import AccessProvider from "../components/AccessProvider";
import { AdminRoute } from "../components/AccessRoute";
import { useAccess } from "../lib/accessContext";
import { supabase } from "../lib/supabase";
import logo from "../assets/uts-logo.png";
import "./ConceptSandboxApp.css";

const ConceptPage = lazy(() => import("./ConceptPage"));
function SandboxLogin() {
  const navigate = useNavigate();
  const { refresh } = useAccess();
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function login(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const result = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });
      if (result.error) throw result.error;
      const access = await refresh();
      if (!access?.isAdmin) {
        await supabase.auth.signOut();
        throw new Error("A Concept test administrator account is required.");
      }
      setPassword("");
      navigate("/concept", { replace: true });
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="concept-sandbox-login">
      <form onSubmit={login}>
        <img src={logo} alt="Universal Talent Source" />
        <p className="concept-sandbox-tag">ISOLATED TEST ENVIRONMENT</p>
        <h1>Concept</h1>
        <p>
          Sign in with your Concept test account. Production credentials are
          separate.
        </p>
        <label>
          Email
          <input
            type="email"
            autoComplete="username"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy}>
          {busy ? "Signing in…" : "Sign in to Concept"}
        </button>
      </form>
    </main>
  );
}
function SandboxWorkspace() {
  return (
    <div className="concept-sandbox-shell">
      <aside>
        <img src={logo} alt="UTS" />
        <strong>Concept</strong>
        <p>Payroll test workspace</p>
        <a href="/concept">
          <Wallet size={18} />
          Concept
        </a>
        <button
          onClick={async () => {
            await supabase.auth.signOut();
            window.location.assign("/login");
          }}
        >
          <LogOut size={16} />
          Sign out
        </button>
      </aside>
      <div className="concept-sandbox-content">
        <div className="concept-sandbox-banner">
          Test database · Production payroll is unchanged · No payments are
          executed
        </div>
        <ConceptPage />
      </div>
    </div>
  );
}
export default function ConceptSandboxApp() {
  return (
    <AccessProvider>
      <Suspense fallback={<p role="status">Loading Concept…</p>}>
        <Routes>
          <Route path="/login" element={<SandboxLogin />} />
          <Route
            path="/concept"
            element={
              <AdminRoute>
                <SandboxWorkspace />
              </AdminRoute>
            }
          />
          <Route path="*" element={<Navigate to="/concept" replace />} />
        </Routes>
      </Suspense>
    </AccessProvider>
  );
}
