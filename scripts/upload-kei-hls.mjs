import { spawnSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { join, basename } from 'node:path';

const directory = process.argv[2];
const quality = basename(directory || '');
if (!['720', '1080'].includes(quality)) throw new Error('Expected an HLS rendition directory (720 or 1080).');
const project = 'jncbcgprquxsoqqyccqd';
const credential = spawnSync('security', ['find-generic-password', '-s', 'Supabase CLI', '-a', 'supabase', '-w'], { encoding: 'utf8' });
if (credential.status !== 0) throw new Error('Supabase CLI credential unavailable.');
const keysResponse = await fetch(`https://api.supabase.com/v1/projects/${project}/api-keys`, { headers: { Authorization: `Bearer ${credential.stdout.trim()}` } });
if (!keysResponse.ok) throw new Error('Could not access Storage credentials.');
const service = (await keysResponse.json()).find(key => key.name === 'service_role')?.api_key;
if (!service) throw new Error('Storage credential unavailable.');
const follow = process.argv.includes('--follow');
const uploadedNames = new Set();
let uploaded = 0;
async function upload(name) {
  const bytes = await readFile(join(directory, name));
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const result = await fetch(`https://${project}.supabase.co/storage/v1/object/kei-videos/hls-v2/${quality}/${name}`, {
        method: 'POST', signal: AbortSignal.timeout(60000),
        headers: { Authorization: `Bearer ${service}`, apikey: service, 'Content-Type': name.endsWith('.m3u8') ? 'application/vnd.apple.mpegurl' : 'video/mp4', 'Cache-Control': 'public,max-age=21600', 'x-upsert': 'true' },
        body: bytes,
      });
      if (!result.ok) { await result.text(); throw new Error(`HTTP ${result.status}`); }
      await result.text();
      return;
    } catch {
      if (attempt === 2) throw new Error(`Failed to upload ${quality}/${name}`);
      await new Promise(resolve => setTimeout(resolve, 1000 * (attempt + 1)));
    }
  }
}
while (true) {
  const playlist = await readFile(join(directory, 'index.m3u8'), 'utf8').catch(() => '');
  const complete = playlist.includes('#EXT-X-ENDLIST');
  if (!complete && !follow) throw new Error('Rendition is incomplete.');
  const all = (await readdir(directory)).filter(file => /^(init\.mp4|segment-\d+\.m4s)$/.test(file)).sort();
  // FFmpeg closes a fragment before opening its successor. Never upload the
  // newest fragment while encoding; publish the completed manifest last.
  const last = all.filter(file => file.endsWith('.m4s')).at(-1);
  const files = all.filter(file => !uploadedNames.has(file) && (complete || file !== last));
  let cursor = 0;
  await Promise.all(Array.from({ length: 6 }, async () => {
    while (cursor < files.length) {
      const name = files[cursor++];
      await upload(name);
      uploadedNames.add(name);
      uploaded++;
      if (uploaded % 100 === 0) console.log(`${quality}p: ${uploaded} fragments`);
    }
  }));
  if (complete) {
    await upload('index.m3u8');
    console.log(`${quality}p READY (${uploaded} objects)`);
    break;
  }
  await new Promise(resolve => setTimeout(resolve, 2000));
}
