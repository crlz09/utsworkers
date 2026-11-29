export const keiProgressKey = movie => `kei:progress:v1:${encodeURIComponent(`${movie.title}:${movie.year || ""}`)}`;

export function readKeiProgress(storage, key) {
  try {
    const value = JSON.parse(storage.getItem(key));
    if (!Number.isFinite(value?.position) || value.position < 5) return 0;
    if (Number.isFinite(value.duration) && value.position >= value.duration - 10) return 0;
    return value.position;
  } catch { return 0; }
}

export function saveKeiProgress(storage, key, position, duration, ended = false) {
  if (!Number.isFinite(position) || position < 0) return false;
  try {
    if (ended || position < 5 || (Number.isFinite(duration) && duration > 0 && position >= duration - 10)) storage.removeItem(key);
    else storage.setItem(key, JSON.stringify({ position, duration: Number.isFinite(duration) ? duration : null }));
    return true;
  } catch { return false; }
}

export function progressLabel(seconds) {
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  return hours ? `${hours}:${String(Math.floor(total / 60) % 60).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}` : `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}
