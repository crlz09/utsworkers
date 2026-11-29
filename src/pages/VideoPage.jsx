import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Copy, Info, Maximize, MoreVertical, Play } from "lucide-react";
import "./VideoPage.css";
import KeiMovieAccess from "../components/KeiMovieAccess";
import useKeiPlayback from "../lib/useKeiPlayback";
import KeiTv from "../components/KeiTv";

const MOVIE_ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/kei-movie`;

export default function VideoPage() {
  const [movie, setMovie] = useState(null);
  const [status, setStatus] = useState("loading");
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const [copyState, setCopyState] = useState("idle");
  const player = useRef(null);
  const playbackFailure = useCallback(message => { setError(message); setPlaying(false); }, []);
  const { quality, height, selectQuality } = useKeiPlayback(player, movie, playbackFailure);
  async function copyVideoLink() {
    try { await navigator.clipboard.writeText(movie.url); setCopyState("copied"); }
    catch { setCopyState("manual"); }
  }
  const qualityControl = movie && <details className="kei-options" onKeyDown={event => { if (event.key === "Escape") { event.currentTarget.open = false; event.currentTarget.querySelector("summary").focus(); } }}><summary aria-label="Más opciones" title="Más opciones"><MoreVertical size={22} /></summary><div className="kei-options-menu">{movie.hlsUrl && <label className="kei-quality">Quality
    <select aria-label="Quality" value={quality} onChange={event => selectQuality(event.target.value)}>
      <option value="auto">Auto · {height}p</option><option value="1080">1080p</option><option value="720">720p</option>
    </select>
  </label>}
    <button className="kei-copy-video" onClick={copyVideoLink}>{copyState === "copied" ? <Check size={17} /> : <Copy size={17} />}{copyState === "copied" ? "Enlace copiado" : "Copiar enlace del video"}</button>
    <p className="kei-copy-note" role="status">{copyState === "copied" ? "Copiado. " : ""}Enlace temporal con acceso directo al video.</p>
    {copyState === "manual" && <input className="kei-copy-url" aria-label="Enlace temporal del video" readOnly value={movie.url} onFocus={event => event.target.select()} />}
  </div></details>;

  useEffect(() => {
    const controller = new AbortController();
    const previousTitle = document.title;
    const favicon = document.querySelector('link[rel="icon"]');
    const previousIcon = favicon ? { href: favicon.getAttribute("href"), type: favicon.getAttribute("type"), sizes: favicon.getAttribute("sizes") } : null;
    if (favicon) {
      favicon.setAttribute("href", "/kei/shrek.png");
      favicon.setAttribute("type", "image/png");
      favicon.setAttribute("sizes", "48x48");
    }
    document.title = "kei · Nuestra noche de cine";
    const token = new URLSearchParams(window.location.hash.slice(1)).get("key");
    async function load() {
      if (!token) { setStatus("missing"); return; }
      try {
        const response = await fetch(MOVIE_ENDPOINT, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }), signal: controller.signal,
        });
        if (!response.ok) throw new Error("Este enlace no está disponible. Pide un nuevo enlace para ver la película.");
        const data = await response.json();
        if (controller.signal.aborted) return;
        setMovie(data);
        setStatus("ready");
        document.title = `${data.title} · kei`;
      } catch (failure) {
        if (controller.signal.aborted) return;
        setError(failure.message || "No se pudo cargar la película. Inténtalo de nuevo.");
        setStatus("error");
      }
    }
    void load();
    return () => {
      controller.abort(); document.title = previousTitle;
      if (favicon && previousIcon) for (const [attribute, value] of Object.entries(previousIcon)) {
        if (value === null) favicon.removeAttribute(attribute); else favicon.setAttribute(attribute, value);
      }
    };
  }, []);

  async function playMovie() {
    if (!player.current) return;
    setError("");
    try { await player.current.play(); setPlaying(true); }
    catch { setError("No se pudo iniciar la película. Inténtalo de nuevo."); }
  }

  function back() {
    player.current?.pause();
    setPlaying(false);
  }

  function openNamedMovie(data) {
    setMovie(data);
    setStatus("ready");
    setError("");
    document.title = `${data.title} · kei`;
  }

  return <main className={`kei-cinema${playing ? " is-playing" : ""}`}>
    <header className="kei-header"><a href={`${window.location.pathname}${window.location.hash}`} className="kei-wordmark" aria-label="kei, inicio">kei</a><span>5:46 ∞</span></header>
    <section className="kei-stage" aria-label="Película">
      {movie && <video ref={player} poster={movie.poster} crossOrigin="anonymous" controls={playing} playsInline preload="metadata" x-webkit-airplay="allow" aria-label={movie.title}
        onPlay={() => setPlaying(true)} onEnded={() => setPlaying(false)}>
        {movie.subtitles && <track kind="subtitles" src={movie.subtitles} srcLang="es" label="Español" default />}
      </video>}
      {!playing && <div className="kei-cover">
        <div className="kei-movie-info"><p className="kei-eyebrow">{movie ? "SI NO LE GUSTA, MIENTAME" : "NUESTRA NOCHE DE CINE"}</p>
          <h1>{movie?.title || "Una película.\nUd y yo."}</h1>
          {movie && <p className="kei-metadata">{movie.year}<span />{movie.duration}<span />HD</p>}
          <p className="kei-description">{movie ? "Me encanta, oyó?" : "Una película para compartir esta noche."}</p>
          {status === "ready" && <div className="kei-actions"><button className="kei-play" onClick={playMovie}><Play size={22} fill="currentColor" /> Ver película</button></div>}
          {status === "loading" && <p className="kei-status" role="status">Preparando nuestra película…</p>}
          {status === "missing" && <KeiMovieAccess onOpen={openNamedMovie} />}
          {error && <p className="kei-error" role="alert">{error}</p>}
        </div>
      </div>}
      {movie && <div className={`kei-player-top${playing ? "" : " kei-player-top-cover"}`}>{playing && <><button onClick={back} aria-label="Volver a la portada"><ArrowLeft size={24} /></button><span>{movie?.title}</span></>}{!playing && <span />}{qualityControl}<KeiTv videoRef={player} movie={movie} /><button aria-label="Pantalla completa" onClick={() => { const video = player.current; const stage = video?.closest(".kei-stage"); if (stage?.requestFullscreen) void stage.requestFullscreen().catch(() => {}); else video?.webkitEnterFullscreen?.(); }}><Maximize size={22} /></button></div>}
    </section>
    {!playing && <details className="kei-icon-credit">
      <summary aria-label="Créditos del icono" title="Créditos del icono"><Info size={14} /></summary>
      <a href="https://icons8.com/icon/I8NE0pOnAQKj/shrek" target="_blank" rel="noopener noreferrer">Icono: Icons8</a>
    </details>}
  </main>;
}
