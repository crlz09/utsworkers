import { useEffect, useRef, useState } from "react";
import { Airplay, Cast, Check, Copy, Pause, Play, RotateCcw, RotateCw, Tv, X } from "lucide-react";
import { getKeiCastContext, loadKeiCastSdk, transferKeiMovie } from "../lib/keiCast";
import "./KeiTv.css";

const GUIDE = [
  ["iPhone, iPad o Mac · duplicar pantalla", "Conecta el dispositivo y la TV compatible a la misma Wi-Fi. Abre el Centro de control, elige Duplicar pantalla y selecciona la TV o Apple TV. En iPhone/iPad, Safari ofrece el mejor acceso a AirPlay.", "https://support.apple.com/102661"],
  ["Chromecast, Google TV o TV con Google Cast", "Usa el botón Chromecast en un navegador compatible. En una computadora también puedes abrir el menú de Chrome, elegir Transmitir y seleccionar esta pestaña. La TV y el dispositivo deben estar en la misma Wi-Fi.", "https://support.google.com/chrome/answer/3228332?hl=es"],
  ["Android · Google Home", "Si el botón no aparece en el navegador, abre Google Home, selecciona la TV o Chromecast y utiliza la opción de transmitir la pantalla. Vuelve a kei y pon la película en pantalla completa.", "https://support.google.com/chromecast/answer/6059461?hl=es"],
  ["Windows · Miracast", "Activa la recepción de pantalla inalámbrica en la TV. En una computadora compatible, pulsa Windows + K y selecciona la TV. Si no aparece, comprueba que ambos equipos admitan Miracast. Esta conexión se inicia desde Windows.", "https://support.microsoft.com/windows/hardware/display-graphics/fix-connections-to-wireless-displays-or-docks-in-windows"],
  ["Samsung y otros Android · Smart View / pantalla inalámbrica", "Abre los ajustes rápidos del teléfono y busca Smart View, Proyección inalámbrica o Duplicar pantalla. Selecciona una TV compatible y acepta la conexión en ella. El nombre y la disponibilidad cambian según el teléfono y la TV."],
  ["Roku, Fire TV y otras Smart TV", "Busca AirPlay o Screen Mirroring en los ajustes de la TV. Si el modelo lo admite, utiliza AirPlay desde Apple o la duplicación compatible desde Android/Windows. La marca por sí sola no garantiza compatibilidad."],
  ["Navegador de la TV", "Abre uts.services/kei en el navegador de la TV, escribe obsession y pulsa Ver. La reproducción depende del navegador y los formatos que soporte esa TV."],
  ["VLC, DLNA o una app de reproducción en la TV", "Si ya tienes una app que acepte una dirección de video, utiliza Copiar enlace del video y ábrelo allí como enlace de red. Para DLNA necesitas una app emisora compatible: kei no descubre dispositivos DLNA directamente. El enlace es temporal; los subtítulos separados pueden no aparecer."],
  ["HDMI / USB-C", "Conecta la computadora a la TV por HDMI o mediante un adaptador compatible, selecciona esa entrada y abre kei en pantalla completa. En teléfonos y tabletas, la salida de video depende del dispositivo y del adaptador."],
];
const initialRemote = { connected: false, loaded: false, paused: true, time: 0, duration: 0, device: "" };
const timeLabel = value => `${Math.floor((value || 0) / 60)}:${String(Math.floor((value || 0) % 60)).padStart(2, "0")}`;

export default function KeiTv({ videoRef, movie }) {
  const dialog = useRef(null);
  const controller = useRef(null);
  const remotePlayer = useRef(null);
  const syncing = useRef(null);
  const [open, setOpen] = useState(false);
  const [sdk, setSdk] = useState("idle");
  const [airplay, setAirplay] = useState(false);
  const [remoteSupported, setRemoteSupported] = useState(false);
  const [remote, setRemote] = useState(initialRemote);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [manualLink, setManualLink] = useState(false);

  useEffect(() => {
    if (!open) return;
    let active = true;
    loadKeiCastSdk().then(() => {
      if (!active) return;
      getKeiCastContext();
      setSdk("ready");
    }).catch(() => { if (active) setSdk("unavailable"); });
    const video = videoRef.current;
    const updateCapabilities = () => {
      const source = video?.currentSrc || video?.src || "";
      const direct = Boolean(source) && !source.startsWith("blob:");
      setAirplay(direct && typeof video?.webkitShowPlaybackTargetPicker === "function");
      setRemoteSupported(direct && typeof video?.remote?.prompt === "function");
    };
    const updateAirplay = event => setAirplay(event.availability === "available");
    video?.addEventListener("webkitplaybacktargetavailabilitychanged", updateAirplay);
    video?.addEventListener("loadedmetadata", updateCapabilities);
    return () => {
      active = false;
      video?.removeEventListener("webkitplaybacktargetavailabilitychanged", updateAirplay);
      video?.removeEventListener("loadedmetadata", updateCapabilities);
    };
  }, [open, videoRef]);

  useEffect(() => {
    if (sdk !== "ready") return;
    const framework = window.cast.framework;
    const context = getKeiCastContext();
    const player = new framework.RemotePlayer();
    const controls = new framework.RemotePlayerController(player);
    remotePlayer.current = player;
    controller.current = controls;
    const update = () => {
      const session = context.getCurrentSession();
      setRemote({ connected: Boolean(player.isConnected), loaded: Boolean(player.isMediaLoaded),
        paused: Boolean(player.isPaused), time: player.currentTime || 0, duration: player.duration || 0,
        device: session?.getCastDevice()?.friendlyName || "TV" });
    };
    syncing.current = update;
    controls.addEventListener(framework.RemotePlayerEventType.ANY_CHANGE, update);
    return () => {
      controls.removeEventListener(framework.RemotePlayerEventType.ANY_CHANGE, update);
      controller.current = null; remotePlayer.current = null; syncing.current = null;
    };
  }, [sdk]);

  function show() {
    setMessage(""); setCopied(false); setManualLink(false);
    const source = videoRef.current?.currentSrc || videoRef.current?.src || "";
    const directlyPlayable = Boolean(source) && !source.startsWith("blob:");
    setAirplay(directlyPlayable && typeof videoRef.current?.webkitShowPlaybackTargetPicker === "function");
    setRemoteSupported(directlyPlayable && typeof videoRef.current?.remote?.prompt === "function");
    if (sdk !== "ready") setSdk("loading");
    setOpen(true);
    if (dialog.current.showModal) dialog.current.showModal();
    else dialog.current.setAttribute("open", "");
  }

  function close() {
    if (dialog.current.close) dialog.current.close(); else dialog.current.removeAttribute("open");
    setOpen(false);
  }

  async function castMovie() {
    if (sdk !== "ready") return;
    setBusy(true); setMessage("");
    try {
      const context = getKeiCastContext();
      // Must be invoked directly from this click to preserve the user gesture.
      await context.requestSession();
      const session = context.getCurrentSession();
      if (!session) return;
      const video = videoRef.current;
      await transferKeiMovie(session, movie, video, window.chrome.cast);
      syncing.current?.();
      setMessage("Película enviada a la TV. Puedes controlar la reproducción aquí.");
    } catch (error) {
      if (!/cancel/i.test(String(error?.code || error || ""))) setMessage("No se pudo conectar. Abre kei en Chrome y comprueba que la TV admita Google Cast y esté en la misma Wi-Fi.");
    } finally { setBusy(false); }
  }

  function airplayMovie() {
    setMessage("");
    try {
      videoRef.current.webkitShowPlaybackTargetPicker();
    }
    catch { setMessage("No se pudo abrir AirPlay. Prueba Duplicar pantalla desde el Centro de control."); }
  }

  async function otherDevices() {
    setMessage("");
    try {
      await videoRef.current.remote.prompt();
    }
    catch (error) {
      if (error?.name !== "NotAllowedError" && error?.name !== "AbortError") setMessage("No se encontraron dispositivos compatibles. Prueba las alternativas de abajo.");
    }
  }

  async function copyVideo() {
    try { await navigator.clipboard.writeText(movie.url); setCopied(true); setManualLink(false); }
    catch { setManualLink(true); }
  }

  function seek(delta) {
    const player = remotePlayer.current;
    if (!player || !controller.current || !player.canSeek) return;
    player.currentTime = Math.max(0, Math.min(player.duration || 0, player.currentTime + delta));
    controller.current.seek();
  }

  function disconnect() {
    const position = remotePlayer.current?.currentTime;
    getKeiCastContext().endCurrentSession(true);
    if (Number.isFinite(position) && videoRef.current) videoRef.current.currentTime = position;
    setRemote(initialRemote);
    setMessage("Se detuvo el envío a la TV. Puedes continuar en este dispositivo.");
  }

  return <div className="kei-tv-entry">
    <button className="kei-tv-button" onClick={show}><Cast size={18} />{remote.connected ? "Controlar TV" : "Ver en TV"}</button>
    <dialog ref={dialog} className="kei-tv-dialog" aria-labelledby="kei-tv-title" onClose={() => setOpen(false)} onCancel={() => setOpen(false)}>
      <div className="kei-tv-heading"><div><p>LA PELÍCULA, EN GRANDE</p><h2 id="kei-tv-title">Ver en TV</h2></div><button className="kei-tv-close" aria-label="Cerrar opciones de TV" onClick={close}><X size={22} /></button></div>
      <p className="kei-tv-intro">Para AirPlay y Google Cast, conecta tu dispositivo y la TV a la misma Wi-Fi. Elige una opción compatible.</p>
      <div className="kei-tv-methods">
        <button disabled={!airplay || busy} onClick={airplayMovie}><Airplay size={23} /><strong>AirPlay</strong><small>{airplay ? "Buscar Apple TV o TV compatible" : "Disponible en Safari compatible"}</small></button>
        <button disabled={sdk !== "ready" || busy} onClick={castMovie}><Cast size={23} /><strong>Chromecast / Google Cast</strong><small>{sdk === "loading" ? "Comprobando navegador…" : sdk === "ready" ? "Buscar una TV con Google Cast" : "Prueba Chrome en una computadora"}</small></button>
        {remoteSupported && <button disabled={busy} onClick={otherDevices}><Tv size={23} /><strong>Otros dispositivos</strong><small>Abrir el selector del navegador</small></button>}
      </div>
      {remote.connected && remote.loaded && <section className="kei-tv-remote" aria-label="Control de la TV"><p>Reproduciendo en <strong>{remote.device}</strong></p><div className="kei-tv-controls"><button aria-label="Retroceder 30 segundos en la TV" onClick={() => seek(-30)}><RotateCcw size={20} /></button><button aria-label={remote.paused ? "Reproducir en la TV" : "Pausar en la TV"} onClick={() => controller.current?.playOrPause()}>{remote.paused ? <Play size={20} /> : <Pause size={20} />}</button><button aria-label="Adelantar 30 segundos en la TV" onClick={() => seek(30)}><RotateCw size={20} /></button><span>{timeLabel(remote.time)} / {timeLabel(remote.duration)}</span></div><button className="kei-tv-link-button" onClick={disconnect}>Dejar de transmitir</button></section>}
      <p className="kei-tv-message" role="status">{busy ? "Conectando con la TV…" : message}</p>
      <div className="kei-tv-alternatives"><h3>Más formas de verlo</h3><p>Miracast, Smart View y la duplicación se activan desde el dispositivo. No todas las TV admiten todos los métodos.</p>
        {GUIDE.map(([title, text, source]) => <details key={title}><summary>{title}</summary><p>{text}</p>{source && <a href={source} target="_blank" rel="noopener noreferrer">Ayuda oficial</a>}</details>)}
      </div>
      <div className="kei-tv-copy"><button onClick={copyVideo}>{copied ? <Check size={17} /> : <Copy size={17} />}{copied ? "Enlace copiado" : "Copiar enlace del video"}</button><p>Para una app de reproducción o DLNA. Es temporal y da acceso a esta película.</p>{manualLink && <input aria-label="Enlace temporal del video" value={movie.url} readOnly onFocus={event => event.target.select()} />}</div>
      <p className="kei-tv-note">En Google Cast enviamos también los subtítulos en español. Si no aparecen con otro método, prueba duplicar la pantalla o HDMI. La transmisión a TV no elimina las esperas de carga del archivo.</p>
    </dialog>
  </div>;
}
