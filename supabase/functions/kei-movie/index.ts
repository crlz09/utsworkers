import { createClient } from "npm:@supabase/supabase-js@2.101.1";
import { manifestFiles, signManifest, masterManifest } from "./manifests.mjs";

const origins = new Set(["https://uts.services", "https://www.uts.services", "https://www.gstatic.com", "http://127.0.0.1:5173", "http://localhost:5173", "http://127.0.0.1:5174"]);
const encoder = new TextEncoder();
const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const store = admin.storage.from("kei-videos");
const endpoint = (stream: string) => `${Deno.env.get("SUPABASE_URL")}/functions/v1/kei-movie?name=obsession&stream=${stream}`;
// Reuse signed URLs across requests to preserve CDN cache hits. Every issued URL
// is valid for six hours; refreshing after two leaves ample time for the movie.
const cached = new Map<string, { expires: number; value: unknown }>();
const pending = new Map<string, Promise<unknown>>();
async function remember<T>(key: string, load: () => Promise<T>): Promise<T> {
  const hit = cached.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  if (!pending.has(key)) {
    const promise = load().then(value => { cached.set(key, { value, expires: Date.now() + 2 * 60 * 60 * 1000 }); return value; }).finally(() => pending.delete(key));
    pending.set(key, promise);
  }
  return await pending.get(key) as T;
}
async function rendition(quality: string) {
  return remember(`manifest:${quality}`, async () => {
    const prefix = `hls-v2/${quality}/`;
    const { data: blob, error } = await store.download(`${prefix}index.m3u8`);
    if (error || !blob) throw new Error("Rendition unavailable");
    const text = await blob.text();
    const files = manifestFiles(text);
    const urls = new Map<string, string>();
    const batches: string[][] = [];
    for (let index = 0; index < files.length; index += 200) batches.push(files.slice(index, index + 200));
    await Promise.all(batches.map(async batch => {
      const { data, error } = await store.createSignedUrls(batch.map(file => prefix + file), 6 * 60 * 60);
      if (error || !data) throw new Error("Could not sign rendition");
      data.forEach((item, index) => { if (!item.signedUrl || item.error) throw new Error("Missing fragment"); urls.set(batch[index], item.signedUrl); });
    }));
    return signManifest(text, urls);
  });
}
async function digest(value: string) { return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value))); }
async function authorized(token: unknown) {
  if (typeof token !== "string" || token.length > 128) return false;
  if (token.trim().toLowerCase() === "obsession") return true;
  const expected = Deno.env.get("KEI_MOVIE_TOKEN");
  if (!expected || token.length < 32) return false;
  const [received, wanted] = await Promise.all([digest(token), digest(expected)]);
  let difference = 0;
  for (let index = 0; index < wanted.length; index++) difference |= received[index] ^ wanted[index];
  return difference === 0;
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || "";
  const headers = { "Access-Control-Allow-Origin": origins.has(origin) ? origin : "https://uts.services",
    "Access-Control-Allow-Headers": "content-type,range", "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Cache-Control": "no-store", "Vary": "Origin" };
  if (origin && !origins.has(origin)) return new Response("Forbidden", { status: 403, headers });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  try {
    if (request.method === "GET") {
      const query = new URL(request.url).searchParams;
      if (!await authorized(query.get("name"))) return new Response("Unauthorized", { status: 401, headers });
      const stream = query.get("stream");
      if (!stream || !["master", "1080", "720"].includes(stream)) return new Response("Not found", { status: 404, headers });
      const playlist = stream === "master" ? masterManifest(endpoint) : await rendition(stream);
      return new Response(playlist, { headers: { ...headers, "Content-Type": "application/vnd.apple.mpegurl; charset=utf-8" } });
    }
    if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers });
    const body = await request.text();
    if (body.length > 1024) return new Response("Invalid request", { status: 400, headers });
    let token;
    try { token = JSON.parse(body).token; } catch { return new Response("Invalid request", { status: 400, headers }); }
    if (!await authorized(token)) return new Response("Unauthorized", { status: 401, headers });
    const movie = await remember("movie", async () => {
      const { data, error } = await store.createSignedUrls(["obsession.mp4", "poster.jpg", "es.vtt"], 6 * 60 * 60);
      if (error || !data?.[0]?.signedUrl) throw new Error("Movie unavailable");
      return { title: "Obsession", year: "2026", duration: "1 h 49 min", url: data[0].signedUrl,
        poster: data[1]?.signedUrl, subtitles: data[2]?.signedUrl, hlsUrl: endpoint("master"),
        renditions: { "1080": endpoint("1080"), "720": endpoint("720") } };
    });
    return Response.json(movie, { headers });
  } catch {
    return new Response("Movie unavailable", { status: 503, headers });
  }
});
