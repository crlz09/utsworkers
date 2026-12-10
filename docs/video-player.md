# kei — one private movie

`/kei` is a minimal single-movie player. `/video` redirects to it. The viewer
opens `/kei`, enters `obsession` (case-insensitive), and presses **Ver**.
The short direct link `/kei#key=obsession` and earlier private links also work.
No sign-in is required. The movie name now grants access to anyone who knows it.

The MP4 lives in the private Supabase `kei-videos` bucket as `obsession.mp4`.
`kei-movie` accepts the configured movie name or the original high-entropy
capability in the POST body and returns a
six-hour signed playback URL for this file only. The invitation key is in the
URL fragment (`#key=...`), not the page's query string. Anyone holding the link
can watch; it is not bound to a particular person. Rotate `KEI_MOVIE_TOKEN` to
revoke original token invitations (the movie-name access is independent); already issued playback URLs remain valid for six hours.
Never commit the key or a signed playback URL. Playback URLs stay in memory.

The movie is H.264 with stereo AAC, with MP4 metadata moved to the beginning
for streaming. Spanish subtitles are extracted as a private WebVTT sidecar.
The poster is a private still from the same file. No video recompression is required. Native controls provide
seeking, volume, and fullscreen; there is no library, account flow, or upload UI.

## Deployment

Deploy the `kei-movie` Edge Function with `verify_jwt=false`; its own capability
check is mandatory. Set `KEI_MOVIE_TOKEN` through Supabase Secrets. Upload the
movie via the Storage API, not via SQL. The function permits `uts.services`,
`www.uts.services`, and the local Vite preview origins. The rest of UTS auth and
Storage policies do not change. The owner-only bucket policies remain intact.

Run `npm run build` and lint the changed frontend files. Verify invalid tokens
are denied, valid tokens return only the intended movie, anonymous direct
Storage access is denied, and the actual movie plays with sound and seeking.

## Adaptive playback

The player prefers native HLS when supported, preserving AirPlay and system
remote playback. Other browsers use HLS.js 1.7.4. It requests
1080p first in Auto, then adapts using measured download bandwidth. The quality
selector can lock 1080p or 720p; returning to Auto restores adaptation. Changing
quality preserves playback time. Native HLS lets the browser make
its own initial adaptive selection; the master lists 1080p first.

1080p preserves the original H.264/AAC streams. 720p uses H.264/AAC and follows
the original keyframes/timestamps. Both use independent fragmented-MP4 segments
of about six seconds in `hls-v2/{1080,720}/`. The original MP4 remains a fallback.
Manifests are served through `kei-movie`; every init and media fragment gets a
six-hour signed Storage URL. Server memory reuses those URLs for two hours,
so repeated viewers can benefit from CDN caching. Native controls and Spanish
WebVTT subtitles remain available. Storage stays private.

`upload-kei-hls.mjs <rendition-directory> --follow` can upload completed fragments
while FFmpeg is still encoding. It excludes the newest fragment, retries failed
uploads, and publishes the manifest only after all fragments are present. Use
versioned prefixes when publishing a different encode to avoid stale media.

Validation includes manifest path validation tests; both manual resolutions;
Auto starting at 1080p and dropping to 720p under a local 2.5 Mbps fixture;
seeks near the beginning, middle, and end; and real signed-fragment delivery.
The `<video>` dataset exposes current resolution, bandwidth estimate, buffered
seconds, and last seek duration for local diagnosis without collecting telemetry.
## TV playback

**Ver en TV** opens a keyboard-accessible dialog. Google Cast loads its Web Sender
SDK only when the dialog opens and uses Google's Default Media Receiver, without
a registered custom receiver. It transfers the playback position, title, poster,
and signed Spanish WebVTT track. Local playback pauses only after the receiver
accepts the load. The dialog offers remote pause/play, 30-second seeks and stop.
Safari AirPlay and the standard Remote Playback picker are feature-detected.
Miracast, Smart View, Google Home, TV browser, VLC/DLNA and HDMI have instructions;
these system features cannot be universally triggered from a website. Unsupported
methods remain labelled accordingly. A temporary direct video URL can be copied
for a compatible TV player. Its expiry and the separate subtitle track still apply.
No automatic device connection is attempted. Physical TV testing remains required.

For Google Cast, the default receiver origin `https://www.gstatic.com` is allowed
by the manifest endpoint. It still requires the same movie name/token and only
serves the fixed movie. Cast uses the optimized HLS stream when available, with
fMP4 segment metadata. Safari keeps native HLS instead of an MSE blob URL.
