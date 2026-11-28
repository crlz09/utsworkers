import { useEffect, useState } from "react";
import { Play } from "lucide-react";

const ENDPOINT = `${import.meta.env.VITE_SUPABASE_URL}/functions/v1/kei-movie`;

export default function KeiMovieAccess({ onOpen }) {
  const [name, setName] = useState("");
  const [result, setResult] = useState(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const normalized = name.trim().toLowerCase();
    if (!normalized) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(ENDPOINT, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token: normalized }), signal: controller.signal,
        });
        if (controller.signal.aborted) return;
        if ([401, 404].includes(response.status)) { setMessage("No encontramos una película con ese nombre."); return; }
        if (!response.ok) throw new Error("unavailable");
        const movie = await response.json();
        if (controller.signal.aborted) return;
        setResult(movie);
        setMessage("Película encontrada.");
      } catch {
        if (!controller.signal.aborted) setMessage("No pudimos verificarla. Inténtalo de nuevo.");
      }
    }, 450);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [name]);

  return <form className="kei-access" onSubmit={event => { event.preventDefault(); if (result) onOpen(result); }}>
    <label htmlFor="kei-movie-name">Nombre de la película</label>
    <input id="kei-movie-name" type="text" placeholder="Escribe el nombre" autoComplete="off" autoCapitalize="none" spellCheck={false}
      maxLength={128} value={name} aria-describedby="kei-lookup-status"
      onChange={event => { setName(event.target.value); setResult(null); setMessage(event.target.value.trim() ? "Verificando…" : ""); }} />
    <p id="kei-lookup-status" className="kei-status" role="status">{message}</p>
    {result && <button type="submit" className="kei-play"><Play size={22} fill="currentColor" /> Ver</button>}
  </form>;
}
