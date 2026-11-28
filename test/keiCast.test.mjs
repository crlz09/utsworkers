import test from 'node:test';
import assert from 'node:assert/strict';
import { createKeiCastRequest, transferKeiMovie } from '../src/lib/keiCast.js';
class MediaInfo { constructor(url,type){this.contentId=url;this.contentType=type;} }
class LoadRequest { constructor(media){this.media=media;} }
class Track { constructor(id,type){this.trackId=id;this.type=type;} }
const api={media:{MediaInfo,LoadRequest,Track,MovieMediaMetadata:class{},StreamType:{BUFFERED:'BUFFERED'},HlsSegmentFormat:{FMP4:'fmp4'},HlsVideoSegmentFormat:{FMP4:'fmp4'},TrackType:{TEXT:'TEXT'},TextTrackType:{SUBTITLES:'SUBTITLES'}},Image:class{constructor(url){this.url=url;}}};

test('TV receives the HTTPS video, playback position, poster and active Spanish subtitles',()=>{
 const movie={url:'https://example.com/private.mp4?token=test',title:'Obsession',poster:'https://example.com/poster.jpg',subtitles:'https://example.com/es.vtt'};
 const request=createKeiCastRequest(movie,1732.5,api);
 assert.equal(request.media.contentId,movie.url);
 assert.equal(request.media.contentType,'video/mp4');
 assert.equal(request.currentTime,1732.5);
 assert.equal(request.autoplay,true);
 assert.equal(request.media.metadata.images[0].url,movie.poster);
 assert.equal(request.media.tracks[0].trackContentId,movie.subtitles);
 assert.equal(request.media.tracks[0].trackContentType,'text/vtt');
 assert.equal(request.media.tracks[0].language,'es');
 assert.deepEqual(request.activeTrackIds,[1]);
});

test('Missing optional assets and invalid playback times do not create invalid Cast tracks',()=>{
 for(const time of [undefined,NaN,-10]){
  const request=createKeiCastRequest({url:'https://example.com/movie.mp4',title:'Movie'},time,api);
  assert.equal(request.currentTime,0);
  assert.equal(request.media.tracks,undefined);
  assert.equal(request.activeTrackIds,undefined);
 }
});


test('Local playback stops only after the TV successfully accepts the movie', async()=>{
 let paused=0;
 const video={currentTime:100,ended:false,pause(){paused++;}};
 const movie={url:'https://example.com/movie.mp4',title:'Movie'};
 await assert.rejects(transferKeiMovie({loadMedia:async()=>{throw new Error('offline');}},movie,video,api));
 assert.equal(paused,0);
 await transferKeiMovie({loadMedia:async request=>{assert.equal(request.currentTime,100);}},movie,video,api);
 assert.equal(paused,1);
});


test('A segmented movie is sent to Cast as fMP4 HLS rather than the large fallback file',()=>{
 const request=createKeiCastRequest({url:'https://example.com/movie.mp4',hlsUrl:'https://example.com/master.m3u8',title:'Movie'},30,api);
 assert.equal(request.media.contentId,'https://example.com/master.m3u8');
 assert.equal(request.media.contentType,'application/x-mpegurl');
 assert.equal(request.media.hlsSegmentFormat,'fmp4');
 assert.equal(request.media.hlsVideoSegmentFormat,'fmp4');
 assert.equal(request.currentTime,30);
});

test('Cast SDK loads once and reports unavailable browsers without an unhandled failure', async()=>{
 const previousWindow=globalThis.window;
 const previousDocument=globalThis.document;
 try {
  let scripts=0;
  globalThis.window={};
  globalThis.document={createElement:()=>({remove(){}}),head:{appendChild(){scripts++;queueMicrotask(()=>window.__onGCastApiAvailable(false));}}};
  const unavailable=await import('../src/lib/keiCast.js?sdk=unavailable');
  await assert.rejects(unavailable.loadKeiCastSdk(),/no está disponible/);
  assert.equal(scripts,1);
  scripts=0;
  globalThis.window={};
  globalThis.document={createElement:()=>({remove(){}}),head:{appendChild(){scripts++;queueMicrotask(()=>{window.cast={framework:{}};window.chrome={cast:{}};window.__onGCastApiAvailable(true);});}}};
  const available=await import('../src/lib/keiCast.js?sdk=available');
  await Promise.all([available.loadKeiCastSdk(),available.loadKeiCastSdk()]);
  assert.equal(scripts,1);
 } finally {
  if(previousWindow===undefined) delete globalThis.window; else globalThis.window=previousWindow;
  if(previousDocument===undefined) delete globalThis.document; else globalThis.document=previousDocument;
 }
});
