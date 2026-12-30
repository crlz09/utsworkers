import React, { useEffect, useState } from "react";
import { ArrowLeft, Clock3, FileText, LogOut, UserRound } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { supabase } from "../lib/supabase";

export default function CandidateTopBar({ workerName = "Candidate portal", adminWorkerId = "" }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [canSubmitHours, setCanSubmitHours] = useState(false);
  const [hasPaystubs, setHasPaystubs] = useState(false);

  const logout = async () => {
    await supabase.auth.signOut();
    window.location.href = "/login";
  };

  const adminMode = Boolean(adminWorkerId);
  useEffect(() => {
    let active = true;
    if (adminMode) return () => { active = false; };

    const loadHoursAccess = async () => {
      const [{ data, error }, paystubs] = await Promise.all([
        supabase.rpc("current_worker_hours_assignment"),
        supabase.from('contractor_paystubs').select('id', { count:'exact', head:true }).limit(1),
      ]);
      if (!active) return;
      setCanSubmitHours(!error && Array.isArray(data) && data.length > 0);
      setHasPaystubs(!paystubs.error && paystubs.count > 0);
    };

    void loadHoursAccess();
    return () => { active = false; };
  }, [adminMode]);

  const navItems = adminMode
    ? [
        { label: "Profile", path: `/admin/workers/${adminWorkerId}/profile`, icon: UserRound },
        { label: "Documents", path: `/admin/workers/${adminWorkerId}/documents`, icon: FileText },
      ]
    : [
        { label: "Profile", path: "/worker/profile", icon: UserRound },
        { label: "Documents", path: "/worker/documents", icon: FileText },
        ...(hasPaystubs ? [{ label: "Paystubs", path: "/worker/paystubs", icon: FileText }] : []),
        { label: "Hours", path: "/worker/hours", icon: Clock3, disabled: !canSubmitHours },
      ];

  return (
    <>
      <style>{`
        .candidate-bar { position: sticky; top: 0; z-index: 40; background: linear-gradient(180deg,#1f2c40,#1b2738); box-shadow: 0 8px 24px rgba(15,23,42,.18); }
        .candidate-bar-inner { width: min(100% - 32px,1080px); min-height: 76px; margin: 0 auto; display: grid; grid-template-columns: minmax(190px,1fr) auto minmax(120px,1fr); align-items: center; gap: 18px; }
        .candidate-brand { display: flex; align-items: center; gap: 12px; color: white; min-width: 0; cursor: pointer; }
        .candidate-brand img { height: 52px; width: auto; }
        .candidate-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-weight: 850; }
        .candidate-nav { display: flex; gap: 6px; align-items: center; }
        .candidate-nav-button,.candidate-logout { border: 0; border-radius: 11px; padding: 10px 12px; color: rgba(255,255,255,.78); background: transparent; font-weight: 800; cursor: pointer; display: inline-flex; align-items: center; gap: 7px; }
        .candidate-nav-button.active { color: white; background: rgba(255,255,255,.12); }
        .candidate-nav-button:disabled { cursor: not-allowed; opacity: .42; }
        .candidate-logout { justify-self: end; color: white; border: 1px solid rgba(255,255,255,.18); }
        @media(max-width:980px){
          .candidate-bar-inner { width: min(100% - 20px,1080px); min-height: 68px; grid-template-columns: 1fr auto; gap: 8px; }
          .candidate-brand img { height: 42px; }
          .candidate-brand-copy { display:none; }
          .candidate-nav { order: 3; grid-column: 1 / -1; justify-content: center; padding-bottom: 9px; }
          .candidate-nav-button { min-height:44px; flex:1; justify-content:center; padding:9px 8px; font-size:13px; }
          .candidate-logout span { display:none; }
        }
      `}</style>
      <header className="candidate-bar">
        <div className="candidate-bar-inner">
          <div className="candidate-brand" onClick={() => navigate(adminMode ? "/admin/candidate" : "/worker/profile")} role="button" tabIndex={0}>
            <img src="/logo.png" alt="UTS" />
            <div className="candidate-brand-copy" style={{ minWidth: 0 }}>
              <div style={{ color: "#bfdbfe", fontSize: 10, fontWeight: 850, letterSpacing: ".1em" }}>{adminMode ? "ADMIN · CANDIDATE PROFILE" : "CANDIDATE PORTAL"}</div>
              <div className="candidate-name">{workerName}</div>
            </div>
          </div>
          <nav className="candidate-nav" aria-label="Candidate portal">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = location.pathname === item.path;
              return (
                <button key={item.path} type="button" disabled={item.disabled} aria-label={item.disabled ? `${item.label} coming soon` : item.label} title={item.disabled ? "Coming soon" : undefined} className={`candidate-nav-button${active ? " active" : ""}`} onClick={() => navigate(item.path)}>
                  <Icon size={16} /> {item.label}{item.disabled ? " · Soon" : ""}
                </button>
              );
            })}
          </nav>
          <button className="candidate-logout" type="button" onClick={adminMode ? () => navigate("/admin/candidate") : logout}>
            {adminMode ? <ArrowLeft size={16} /> : <LogOut size={16} />} <span>{adminMode ? "Dashboard" : "Sign out"}</span>
          </button>
        </div>
      </header>
    </>
  );
}
