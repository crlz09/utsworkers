import { test } from 'node:test';
import assert from 'node:assert/strict';
import { manifestFiles, signManifest, masterManifest } from '../supabase/functions/kei-movie/manifests.mjs';
const playlist='#EXTM3U\n#EXT-X-MAP:URI="init.mp4"\n#EXTINF:6.006,\nsegment-0000.m4s\n#EXT-X-ENDLIST\n';
test('private manifest signs the initialization object and every fragment',()=>{
 assert.deepEqual(manifestFiles(playlist),['init.mp4','segment-0000.m4s']);
 const signed=signManifest(playlist,new Map([['init.mp4','https://storage.example/init?token=a'],['segment-0000.m4s','https://storage.example/fragment?token=b']]));
 assert.ok(signed.includes('URI="https://storage.example/init?token=a"'));
 assert.ok(signed.includes('\nhttps://storage.example/fragment?token=b\n'));
 assert.throws(()=>signManifest(playlist,new Map()),/Unsigned/);
});
test('reject incomplete playlists and path traversal or external fragment references',()=>{
 assert.throws(()=>manifestFiles(playlist.replace('#EXT-X-ENDLIST','')),/Incomplete/);
 for(const path of ['../other-user.mp4','https://third-party.example/file','segment-0.m4s?token=other']){
  assert.throws(()=>manifestFiles(playlist.replace('segment-0000.m4s',path)),/Invalid fragment/);
 }
 assert.throws(()=>manifestFiles(playlist.replace('init.mp4','../secret.mp4')),/Invalid initialization/);
});
test('master advertises both resolutions and puts 1080p first for native playback',()=>{
 const master=masterManifest(quality=>`https://example.com/${quality}.m3u8`);
 assert.ok(master.indexOf('1920x1080') < master.indexOf('1280x720'));
 assert.ok(master.includes('https://example.com/1080.m3u8'));
 assert.ok(master.includes('https://example.com/720.m3u8'));
});
