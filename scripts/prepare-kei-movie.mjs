// One-time owner utility. Credentials are held in process memory only.
import { spawnSync } from 'node:child_process';
import { createReadStream, statSync, readFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { Upload } from 'tus-js-client';

const project = 'jncbcgprquxsoqqyccqd';
const moviePath = process.argv[2];
if (!moviePath || !moviePath.endsWith('.mp4')) throw new Error('Supply the prepared MP4 path.');
const credential = spawnSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-a', 'supabase', '-w'], { encoding: 'utf8' });
if (credential.status !== 0) throw new Error('Supabase CLI credential unavailable.');
const response = await fetch(`https://api.supabase.com/v1/projects/${project}/api-keys`, { headers: { Authorization: `Bearer ${credential.stdout.trim()}` } });
if (!response.ok) throw new Error(`Could not access Storage credentials: ${response.status}`);
const keys = await response.json();
const service = keys.find(key => key.name === 'service_role')?.api_key;
if (!service) throw new Error('Storage server credential unavailable.');
const size = statSync(moviePath).size;
for (const [name, type] of [['es.vtt', 'text/vtt'], ['poster.jpg', 'image/jpeg']]) {
  const asset = moviePath.replace(/[^/]+$/, name === 'poster.jpg' ? 'still.jpg' : name);
  const uploaded = await fetch(`https://${project}.supabase.co/storage/v1/object/kei-videos/${name}`, {
    method: 'POST', headers: { authorization: `Bearer ${service}`, apikey: service, 'Content-Type': type, 'x-upsert': 'true' }, body: readFileSync(asset),
  });
  if (!uploaded.ok) throw new Error(`Supporting asset upload failed: ${uploaded.status}`);
}
let lastPercent = -5;
await new Promise((resolve, reject) => {
  const task = new Upload(createReadStream(moviePath), {
    endpoint: `https://${project}.supabase.co/storage/v1/upload/resumable`,
    uploadSize: size, chunkSize: 6 * 1024 * 1024,
    headers: { authorization: `Bearer ${service}`, apikey: service, 'x-upsert': 'true' },
    metadata: { bucketName: 'kei-videos', objectName: 'obsession.mp4', contentType: 'video/mp4', cacheControl: '3600' },
    retryDelays: [0, 3000, 5000, 10000, 20000],
    uploadDataDuringCreation: true, storeFingerprintForResuming: false,
    onProgress: (sent, total) => { const percent = Math.floor(sent / total * 100); if (percent >= lastPercent + 5) { console.log(`UPLOAD ${percent}%`); lastPercent = percent; } },
    onError: () => reject(new Error('Movie upload failed. No credentials logged.')),
    onSuccess: resolve,
  });
  task.start();
});
const token = randomBytes(32).toString('hex');
const configured = await fetch(`https://api.supabase.com/v1/projects/${project}/secrets`, {
  method: 'POST', headers: { Authorization: `Bearer ${credential.stdout.trim()}`, 'Content-Type': 'application/json' },
  body: JSON.stringify([{ name: 'KEI_MOVIE_TOKEN', value: token }]),
});
if (!configured.ok) throw new Error('Movie uploaded; invitation secret could not be configured.');
const api = `https://${project}.supabase.co/functions/v1/kei-movie`;
const valid = await fetch(api, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token }) });
if (!valid.ok) throw new Error(`Movie uploaded; playback authorization returned ${valid.status}`);
const movie = await valid.json();
const media = await fetch(movie.url, { headers: { Range: 'bytes=0-1023' } });
console.log(JSON.stringify({ uploaded: true, playbackStatus: media.status, contentType: media.headers.get('content-type'), shareLink: `https://uts.services/kei#key=${token}` }));
