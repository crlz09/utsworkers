import { createClient } from "npm:@supabase/supabase-js@2.101.1";

const origins = new Set(["https://uts.services", "https://www.uts.services", "http://127.0.0.1:5173", "http://localhost:5173"]);
const encoder = new TextEncoder();
async function digest(value: string) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
}

Deno.serve(async request => {
  const origin = request.headers.get("origin") || "";
  const headers = { "Access-Control-Allow-Origin": origins.has(origin) ? origin : "https://uts.services",
    "Access-Control-Allow-Headers": "content-type", "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store", "Vary": "Origin" };
  if (origin && !origins.has(origin)) return new Response("Forbidden", { status: 403, headers });
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers });
  if (request.method !== "POST") return new Response("Method not allowed", { status: 405, headers });
  try {
    const body = await request.text();
    if (body.length > 1024) return new Response("Invalid request", { status: 400, headers });
    const { token } = JSON.parse(body);
    if (typeof token !== "string" || token.length > 128) return new Response("Unauthorized", { status: 401, headers });
    const namedAccess = token.trim().toLowerCase() === "obsession";
    const expected = Deno.env.get("KEI_MOVIE_TOKEN");
    if (!namedAccess) {
      if (!expected) return new Response("Not configured", { status: 503, headers });
      if (token.length < 32) return new Response("Unauthorized", { status: 401, headers });
      const [received, wanted] = await Promise.all([digest(token), digest(expected)]);
      let difference = 0;
      for (let index = 0; index < wanted.length; index++) difference |= received[index] ^ wanted[index];
      if (difference !== 0) return new Response("Unauthorized", { status: 401, headers });
    }
    const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
    const { data, error } = await admin.storage.from("kei-videos").createSignedUrls(["obsession.mp4", "poster.jpg", "es.vtt"], 6 * 60 * 60);
    if (error || !data?.[0]?.signedUrl) return new Response("Movie unavailable", { status: 503, headers });
    return Response.json({ title: "Obsession", year: "2026", duration: "1 h 49 min", url: data[0].signedUrl,
      poster: data[1]?.signedUrl, subtitles: data[2]?.signedUrl }, { headers });
  } catch {
    return new Response("Invalid request", { status: 400, headers });
  }
});
