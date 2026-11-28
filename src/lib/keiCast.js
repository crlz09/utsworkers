let sdkPromise;
let configured = false;

export function getKeiCastContext() {
  const context = window.cast.framework.CastContext.getInstance();
  if (!configured) {
    context.setOptions({ receiverApplicationId: window.chrome.cast.media.DEFAULT_MEDIA_RECEIVER_APP_ID,
      autoJoinPolicy: window.chrome.cast.AutoJoinPolicy.ORIGIN_SCOPED });
    configured = true;
  }
  return context;
}

export function loadKeiCastSdk() {
  if (window.cast?.framework && window.chrome?.cast) return Promise.resolve();
  if (sdkPromise) return sdkPromise;
  sdkPromise = new Promise((resolve, reject) => {
    let done = false;
    const finish = available => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (available && window.cast?.framework) resolve();
      else reject(new Error("Google Cast no está disponible en este navegador."));
    };
    const previous = window.__onGCastApiAvailable;
    window.__onGCastApiAvailable = available => {
      if (typeof previous === "function") previous(available);
      finish(available);
    };
    const timer = setTimeout(() => finish(false), 12000);
    const script = document.createElement("script");
    script.src = "https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1";
    script.async = true;
    script.onerror = () => { script.remove(); finish(false); };
    document.head.appendChild(script);
  });
  return sdkPromise;
}

export function createKeiCastRequest(movie, currentTime, castApi) {
  const media = new castApi.media.MediaInfo(movie.hlsUrl || movie.url, movie.hlsUrl ? "application/x-mpegurl" : "video/mp4");
  if (movie.hlsUrl) {
    media.hlsSegmentFormat = castApi.media.HlsSegmentFormat.FMP4;
    media.hlsVideoSegmentFormat = castApi.media.HlsVideoSegmentFormat.FMP4;
  }
  media.streamType = castApi.media.StreamType.BUFFERED;
  const metadata = new castApi.media.MovieMediaMetadata();
  metadata.title = movie.title;
  if (movie.poster) metadata.images = [new castApi.Image(movie.poster)];
  media.metadata = metadata;
  const request = new castApi.media.LoadRequest(media);
  request.autoplay = true;
  request.currentTime = Number.isFinite(currentTime) && currentTime > 0 ? currentTime : 0;
  if (movie.subtitles) {
    const track = new castApi.media.Track(1, castApi.media.TrackType.TEXT);
    track.trackContentId = movie.subtitles;
    track.trackContentType = "text/vtt";
    track.subtype = castApi.media.TextTrackType.SUBTITLES;
    track.name = "Español";
    track.language = "es";
    media.tracks = [track];
    request.activeTrackIds = [1];
  }
  return request;
}

export async function transferKeiMovie(session, movie, video, castApi) {
  const position = video?.ended ? 0 : video?.currentTime || 0;
  await session.loadMedia(createKeiCastRequest(movie, position, castApi));
  video?.pause();
}
