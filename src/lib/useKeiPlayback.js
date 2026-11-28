import { useEffect, useRef, useState } from "react";

export default function useKeiPlayback(videoRef, movie, onFailure) {
  const engine = useRef(null);
  const native = useRef(false);
  const choice = useRef("auto");
  const restore = useRef(null);
  const [quality, setQuality] = useState("auto");
  const [height, setHeight] = useState(1080);

  useEffect(() => {
    const video = videoRef.current;
    if (!video || !movie) return;
    let disposed = false;
    let hls;
    let seekStarted = null;
    const listeners = new AbortController();
    const update = () => {
      if (video.videoHeight) setHeight(video.videoHeight);
      let ahead = 0;
      for (let index = 0; index < video.buffered.length; index++) {
        if (video.buffered.start(index) <= video.currentTime && video.currentTime <= video.buffered.end(index)) {
          ahead = video.buffered.end(index) - video.currentTime; break;
        }
      }
      video.dataset.bufferSeconds = ahead.toFixed(2);
      video.dataset.activeQuality = String(video.videoHeight || 1080);
      if (seekStarted !== null && !video.seeking && video.readyState >= 3) {
        video.dataset.lastSeekMs = String(Math.round(performance.now() - seekStarted));
        seekStarted = null;
      }
    };
    for (const event of ["timeupdate", "progress", "canplay", "resize"]) video.addEventListener(event, update, { signal: listeners.signal });
    video.addEventListener("seeking", () => { seekStarted = performance.now(); delete video.dataset.lastSeekMs; }, { signal: listeners.signal });
    video.addEventListener("waiting", () => {
      if (!video.seeking && !video.paused) video.dataset.stalls = String(Number(video.dataset.stalls || 0) + 1);
    }, { signal: listeners.signal });
    video.addEventListener("error", () => {
      if (!disposed && video.dataset.streamMode !== "hls") onFailure("No se pudo cargar el video. Recarga la página para renovar el acceso.");
    }, { signal: listeners.signal });

    async function attach() {
      try {
        if (!movie.hlsUrl) { video.dataset.streamMode = "mp4"; video.src = movie.url; return; }
        // Keep a real HLS URL on native players so AirPlay and the system
        // remote-playback picker can hand it to the TV (a blob URL cannot).
        if (video.canPlayType("application/vnd.apple.mpegurl")) {
          native.current = true;
          video.dataset.streamMode = "native-hls";
          video.src = choice.current === "auto" ? movie.hlsUrl : movie.renditions[choice.current];
          return;
        }
        const { default: Hls } = await import("hls.js");
        if (disposed) return;
        if (Hls.isSupported()) {
          video.dataset.streamMode = "hls";
          hls = new Hls({ autoStartLoad: false, enableWorker: false, testBandwidth: false,
            abrEwmaDefaultEstimate: 10000000, maxBufferLength: 40, maxMaxBufferLength: 60,
            maxBufferSize: 60 * 1024 * 1024, backBufferLength: 30 });
          engine.current = hls;
          hls.on(Hls.Events.MANIFEST_PARSED, () => {
            const initial = hls.levels.findIndex(level => level.height === Number(choice.current === "auto" ? 1080 : choice.current));
            hls.startLevel = Math.max(0, initial);
            if (choice.current !== "auto") hls.loadLevel = Math.max(0, initial);
            video.dataset.startQuality = String(hls.levels[hls.startLevel]?.height || 1080);
            hls.startLoad();
          });
          hls.on(Hls.Events.LEVEL_SWITCHED, (_event, data) => {
            const current = hls.levels[data.level]?.height;
            if (current) { setHeight(current); video.dataset.activeQuality = String(current); }
          });
          hls.on(Hls.Events.FRAG_BUFFERED, () => {
            video.dataset.bandwidthMbps = (hls.bandwidthEstimate / 1000000).toFixed(2);
            update();
          });
          hls.on(Hls.Events.ERROR, (_event, data) => {
            if (data.fatal && !disposed) onFailure("La conexión no permite continuar. Prueba 720p o recarga la página.");
          });
          hls.loadSource(movie.hlsUrl);
          hls.attachMedia(video);
        } else {
          video.dataset.streamMode = "mp4";
          video.src = movie.url;
        }
      } catch {
        if (!disposed) { video.dataset.streamMode = "mp4"; video.src = movie.url; }
      }
    }
    void attach();
    return () => {
      disposed = true;
      listeners.abort();
      restore.current?.abort();
      hls?.destroy();
      engine.current = null;
      native.current = false;
      video.removeAttribute("src");
      video.load();
    };
  }, [movie, videoRef, onFailure]);

  function selectQuality(value) {
    choice.current = value;
    setQuality(value);
    const hls = engine.current;
    if (hls) {
      hls.currentLevel = value === "auto" ? -1 : hls.levels.findIndex(level => level.height === Number(value));
    } else if (native.current && movie) {
      const video = videoRef.current;
      const time = video.currentTime;
      const resume = !video.paused;
      restore.current?.abort();
      const controller = new AbortController();
      restore.current = controller;
      video.addEventListener("loadedmetadata", () => {
        video.currentTime = time;
        if (resume) void video.play().catch(() => {});
      }, { once: true, signal: controller.signal });
      video.src = value === "auto" ? movie.hlsUrl : movie.renditions[value];
      video.load();
    }
  }
  return { quality, height, selectQuality };
}
