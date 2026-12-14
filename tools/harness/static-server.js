#!/usr/bin/env node
'use strict';
/**
 * static-server.js - loopback-only helper server for the Live TV tuner.
 *
 *   GET /livetv/channels.m3u     M3U playlist (tvg-id, tvg-chno, tvg-logo, stream URLs)
 *   GET /livetv/guide.xml        XMLTV guide, generated per request for now-2h .. now+24h
 *   GET /livetv/logos/<id>.png   channel logos      (media/livetv/logos)
 *   GET /livetv/art/<slug>.jpg   programme images   (media/livetv/art)
 *   GET /livetv/stream/<id>.ts   endless MPEG-TS: ffmpeg -re -stream_loop -1 over a 20 s clip
 *                                (at most 4 at once; more get 503)
 *   GET /healthz
 *
 * Binds 127.0.0.1 only (MOONSTONE_STATIC_PORT, default 18097).
 */
const http = require('http');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const C = require('./lib/common');
const { m3u, xmltv } = require('./lib/livetv');
const { CHANNELS } = require('./lib/catalog');

const LIVETV = path.join(C.paths.media, 'livetv');
const TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.xml': 'application/xml', '.m3u': 'audio/x-mpegurl' };
const children = new Set();
// Each stream is a live ffmpeg; a tuner rarely needs more than a few at once,
// so further requests are turned away instead of starting more processes.
const MAX_STREAMS = 4;

function sendFile(res, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404).end('not found'); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'Content-Length': st.size, 'Cache-Control': 'max-age=3600' });
    fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
  });
}

function stream(req, res, id) {
  const clip = path.join(LIVETV, 'streams', `${id}.ts`);
  if (!CHANNELS.some((c) => c.id === id) || !fs.existsSync(clip)) { res.writeHead(404).end('no such channel'); return; }
  if (req.method !== 'HEAD' && children.size >= MAX_STREAMS) {
    res.writeHead(503, { 'Retry-After': '5' }).end('too many streams');
    return;
  }
  res.writeHead(200, { 'Content-Type': 'video/mp2t', 'Cache-Control': 'no-store' });
  // A HEAD request only probes the stream; don't start an endless ffmpeg for it.
  if (req.method === 'HEAD') { res.end(); return; }
  const ff = spawn(C.FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-re', '-stream_loop', '-1', '-i', clip,
    '-map', '0', '-c', 'copy', '-f', 'mpegts', '-mpegts_flags', '+resend_headers', 'pipe:1'], { stdio: ['ignore', 'pipe', 'ignore'] });
  children.add(ff);
  ff.on('error', (err) => {
    C.log(`ffmpeg failed for ${id}: ${err.message}`);
    children.delete(ff);
    res.destroy();
  });
  ff.stdout.pipe(res);
  const stop = () => { if (!ff.killed) ff.kill('SIGKILL'); };
  req.on('close', stop);
  res.on('close', stop);
  ff.on('close', () => { children.delete(ff); res.end(); });
}

const server = http.createServer((req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
  let p;
  try {
    p = decodeURIComponent(new URL(req.url, C.STATIC_URL).pathname);
  } catch {
    res.writeHead(400).end('bad request');
    return;
  }
  if (p === '/healthz') { res.writeHead(200, { 'Content-Type': 'text/plain' }).end('ok'); return; }
  if (p === '/livetv/channels.m3u') { res.writeHead(200, { 'Content-Type': TYPES['.m3u'] }).end(m3u(C.STATIC_URL)); return; }
  if (p === '/livetv/guide.xml') { res.writeHead(200, { 'Content-Type': TYPES['.xml'] }).end(xmltv(C.STATIC_URL)); return; }
  let m = p.match(/^\/livetv\/stream\/([a-z0-9-]+)\.ts$/);
  if (m) { stream(req, res, m[1]); return; }
  m = p.match(/^\/livetv\/(logos|art)\/([A-Za-z0-9._-]+\.(?:png|jpg))$/);
  if (m) { sendFile(res, path.join(LIVETV, m[1], m[2])); return; }
  res.writeHead(404).end('not found');
});

function shutdown() {
  for (const c of children) c.kill('SIGKILL');
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

server.listen(C.STATIC_PORT, C.HOST, () => C.log(`static server listening on ${C.STATIC_URL} (media: ${LIVETV})`));
