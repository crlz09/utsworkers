import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Maximize, Play } from "lucide-react";
import "./VideoPage.css";

const MOVIE_ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/kei-movie`;

export default function VideoPage() {
  const [movie, setMovie] = useState(null);
  const [status, setStatus] = useState("loading");
  const [playing, setPlaying] = useState(false);
  const [error, setError] = useState("");
  const player = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    const previousTitle = document.title;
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
    return () => { controller.abort(); document.title = previousTitle; };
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

  return <main className={`kei-cinema${playing ? " is-playing" : ""}`}>
    <header className="kei-header"><a href={`${window.location.pathname}${window.location.hash}`} className="kei-wordmark" aria-label="kei, inicio">kei</a><span>5:46</span></header>
    <section className="kei-stage" aria-label="Película">
      {movie && <video ref={player} src={movie.url} poster={movie.poster} crossOrigin="anonymous" controls={playing} playsInline preload="metadata" aria-label={movie.title}
        onPlay={() => setPlaying(true)} onEnded={() => setPlaying(false)}
        onError={() => { setError("No se pudo reproducir la película. Recarga la página para renovar el acceso."); setPlaying(false); }}>
        {movie.subtitles && <track kind="subtitles" src={movie.subtitles} srcLang="es" label="Español" default />}
      </video>}
      {!playing && <div className="kei-cover">
        <div className="kei-movie-info"><p className="kei-eyebrow">NUESTRA NOCHE DE CINE</p>
          <h1>{movie?.title || "Una película.\nTú y yo."}</h1>
          {movie && <p className="kei-metadata">{movie.year}<span />{movie.duration}<span />HD</p>}
          <p className="kei-description">La distancia se queda fuera.<br />Esta noche, la película es nuestra.</p>
          {status === "ready" && <button className="kei-play" onClick={playMovie}><Play size={22} fill="currentColor" /> Ver película</button>}
          {status === "loading" && <p className="kei-status" role="status">Preparando nuestra película…</p>}
          {status === "missing" && <p className="kei-status">Abre el enlace privado para empezar.</p>}
          {error && <p className="kei-error" role="alert">{error}</p>}
        </div>
        <span className="kei-cover-note">SOLO NOS FALTA DARLE PLAY.</span>
      </div>}
      {playing && <div className="kei-player-top"><button onClick={back} aria-label="Volver a la portada"><ArrowLeft size={24} /></button><span>{movie?.title}</span><button aria-label="Pantalla completa" onClick={() => { const video = player.current; if (video?.requestFullscreen) void video.requestFullscreen().catch(() => {}); else video?.webkitEnterFullscreen?.(); }}><Maximize size={22} /></button></div>}
    </section>
    {!playing && <footer className="kei-footer"><span>Una película. Tú y yo.</span><span>Hecho para compartir este momento.</span></footer>}
  </main>;
}
