import { useEffect, useRef, useState } from "react";
import { Play } from "lucide-react";
import { keiProgressKey, progressLabel, readKeiProgress, saveKeiProgress } from "../lib/keiProgress";

export default function KeiPlayActions({ movie, videoRef, onPlay }) {
  const key = keiProgressKey(movie);
  const [resume, setResume] = useState(() => {
    try { return readKeiProgress(window.localStorage, key); } catch { return 0; }
  });
  const pendingSeek = useRef(null);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let started = false;
    const save = (notify = true) => {
      // Preloading a paused video must never overwrite the saved position with 0.
      if (!started || video.readyState === 0 || video.seeking) return;
      try {
        saveKeiProgress(window.localStorage, key, video.currentTime, video.duration, video.ended);
        if (notify) setResume(readKeiProgress(window.localStorage, key));
      } catch { /* Playback still works if browser storage is blocked. */ }
    };
    const start = () => { started = true; };
    const persist = () => save();
    const hide = () => { if (document.visibilityState === "hidden") save(); };
    const ended = () => {
      try { window.localStorage.removeItem(key); } catch { /* Storage is optional. */ }
      setResume(0);
    };
    video.addEventListener("play", start);
    video.addEventListener("pause", persist);
    video.addEventListener("seeked", persist);
    video.addEventListener("ended", ended);
    window.addEventListener("pagehide", persist);
    document.addEventListener("visibilitychange", hide);
    const timer = window.setInterval(() => { if (!video.paused) save(); }, 5000);
    return () => {
      save(false);
      clearInterval(timer);
      video.removeEventListener("play", start);
      video.removeEventListener("pause", persist);
      video.removeEventListener("seeked", persist);
      video.removeEventListener("ended", ended);
      window.removeEventListener("pagehide", persist);
      document.removeEventListener("visibilitychange", hide);
      if (pendingSeek.current) video.removeEventListener("loadedmetadata", pendingSeek.current);
    };
  }, [key, videoRef]);

  function begin(position) {
    const video = videoRef.current;
    if (!video) return;
    if (pendingSeek.current) video.removeEventListener("loadedmetadata", pendingSeek.current);
    const seek = () => {
      const target = Number.isFinite(video.duration) ? Math.min(position, Math.max(0, video.duration - 1)) : position;
      video.currentTime = target;
      pendingSeek.current = null;
    };
    // Native HLS can discard its first fragments after a long seek. Reload
    // the source for a full restart rather than seeking into discarded media.
    if (!position && video.currentTime > 0 && video.dataset.streamMode !== "hls") video.load();
    if (video.readyState >= 1) seek();
    else { pendingSeek.current = seek; video.addEventListener("loadedmetadata", seek, { once: true }); }
    if (!position) {
      try { window.localStorage.removeItem(key); } catch { /* Storage is optional. */ }
      setResume(0);
    }
    void onPlay();
  }

  return <div className="kei-actions">
    <button className="kei-play" onClick={() => begin(resume)}><Play size={22} fill="currentColor" />{resume ? `Continuar desde ${progressLabel(resume)}` : "Ver película"}</button>
    {resume > 0 && <button className="kei-restart" onClick={() => begin(0)}>Ver desde el inicio</button>}
  </div>;
}
