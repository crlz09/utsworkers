import { useEffect, useRef, useState } from "react";
import { Airplay, Cast } from "lucide-react";
import { getKeiCastContext, loadKeiCastSdk, transferKeiMovie } from "../lib/keiCast";
import "./KeiTv.css";

export default function KeiTv({ videoRef, movie }) {
  const dialog = useRef(null);
  const trigger = useRef(null);
  const [open, setOpen] = useState(false);
  const [sdk, setSdk] = useState("idle");
  const [airplay, setAirplay] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!open) return;
    let active = true;
    loadKeiCastSdk().then(() => {
      if (active) { getKeiCastContext(); setSdk("ready"); }
    }).catch(() => { if (active) setSdk("unavailable"); });
    const video = videoRef.current;
    const update = () => {
      const source = video?.currentSrc || video?.src || "";
      setAirplay(Boolean(source) && !source.startsWith("blob:") && typeof video?.webkitShowPlaybackTargetPicker === "function");
    };
    update();
    video?.addEventListener("loadedmetadata", update);
    return () => { active = false; video?.removeEventListener("loadedmetadata", update); };
  }, [open, videoRef]);

  function close() { dialog.current.close(); setOpen(false); }
  function show() {
    setMessage(""); setOpen(true);
    const bounds = trigger.current.getBoundingClientRect();
    dialog.current.style.top = `${bounds.bottom + 8}px`;
    dialog.current.style.right = `${Math.max(12, window.innerWidth - bounds.right)}px`;
    dialog.current.showModal();
  }
  async function castMovie() {
    setBusy(true); setMessage("");
    try {
      const context = getKeiCastContext();
      await context.requestSession();
      const session = context.getCurrentSession();
      if (session) { await transferKeiMovie(session, movie, videoRef.current, window.chrome.cast); close(); }
    } catch (error) {
      if (!/cancel/i.test(String(error?.code || error || ""))) setMessage("No se pudo conectar a Chromecast.");
    } finally { setBusy(false); }
  }
  function airplayMovie() {
    try { videoRef.current.webkitShowPlaybackTargetPicker(); close(); }
    catch { setMessage("No se pudo abrir AirPlay."); }
  }
  return <div className="kei-tv-entry">
    <button ref={trigger} className="kei-tv-button" aria-label="Ver en TV" title="Ver en TV" aria-haspopup="dialog" aria-expanded={open} onClick={show}><Cast size={22} /></button>
    <dialog ref={dialog} className="kei-tv-dialog" aria-label="Ver en TV" onClose={() => setOpen(false)} onCancel={() => setOpen(false)} onClick={event => { if (event.target === dialog.current) close(); }}>
      <div className="kei-tv-methods">
        <button disabled={!airplay || busy} title={airplay ? "AirPlay" : "Disponible en Safari compatible"} onClick={airplayMovie}><Airplay size={20} /><span>AirPlay</span></button>
        <button disabled={sdk !== "ready" || busy} title={sdk === "ready" ? "Chromecast" : sdk === "unavailable" ? "Usa Chrome compatible" : "Comprobando navegador…"} onClick={castMovie}><Cast size={20} /><span>Chromecast</span></button>
      </div>
      {message && <p className="kei-tv-message" role="status">{message}</p>}
    </dialog>
  </div>;
}
