// Only server-generated, fixed-rendition manifests are accepted.
export function manifestFiles(text) {
  const files = new Set();
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith('#EXT-X-MAP:')) {
      const name = /URI="([^"]+)"/.exec(line)?.[1];
      if (name !== 'init.mp4') throw new Error('Invalid initialization path');
      files.add(name);
    } else if (line && !line.startsWith('#')) {
      if (!/^segment-\d+\.m4s$/.test(line)) throw new Error('Invalid fragment path');
      files.add(line);
    } else if (line.includes('URI=')) throw new Error('Unsupported playlist reference');
  }
  if (!text.includes('#EXT-X-ENDLIST') || !files.size) throw new Error('Incomplete rendition');
  return [...files];
}

export function signManifest(text, urls) {
  return text.split(/\r?\n/).map(raw => {
    const line = raw.trim();
    if (line.startsWith('#EXT-X-MAP:')) return line.replace(/URI="([^"]+)"/, (_match, path) => `URI="${requireUrl(urls, path)}"`);
    if (line && !line.startsWith('#')) return requireUrl(urls, line);
    return line;
  }).join('\n');
}
function requireUrl(urls, path) {
  const value = urls.get(path);
  if (!value || !value.startsWith('https://')) throw new Error('Unsigned fragment');
  return value;
}

export function masterManifest(endpoint) {
  return '#EXTM3U\n#EXT-X-VERSION:7\n#EXT-X-INDEPENDENT-SEGMENTS\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=13000000,AVERAGE-BANDWIDTH=5750000,RESOLUTION=1920x1080,FRAME-RATE=23.976,CODECS="avc1.640028,mp4a.40.2"\n' + endpoint('1080') + '\n' +
    '#EXT-X-STREAM-INF:BANDWIDTH=1800000,AVERAGE-BANDWIDTH=800000,RESOLUTION=1280x720,FRAME-RATE=23.976,CODECS="avc1.64001f,mp4a.40.2"\n' + endpoint('720') + '\n';
}
