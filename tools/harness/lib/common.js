'use strict';
/**
 * Shared configuration and helpers for the Moonstone Jellyfin visual-test harness.
 *
 * Every path and port can be overridden with an environment variable.
 *
 *   MOONSTONE_HARNESS_DIR   root of the disposable instance (media, config, data, cache, logs)
 *                           default <repo>/.harness (git-ignored)
 *   MOONSTONE_JF_PORT       Jellyfin HTTP port (loopback only)            default 18096
 *   MOONSTONE_STATIC_PORT   static Live TV asset/stream server port       default 18097
 *   MOONSTONE_FFMPEG        ffmpeg binary                                default /usr/lib/jellyfin-ffmpeg/ffmpeg
 *   MOONSTONE_NODE_MODULES  node_modules dir that contains `playwright`  default: the repo's own (npm ci)
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const REPO_DIR = path.resolve(__dirname, '..', '..', '..');
const HARNESS_DIR = path.resolve(process.env.MOONSTONE_HARNESS_DIR || path.join(REPO_DIR, '.harness'));
const JF_PORT = Number(process.env.MOONSTONE_JF_PORT || 18096);
const STATIC_PORT = Number(process.env.MOONSTONE_STATIC_PORT || 18097);
const HOST = '127.0.0.1';

const paths = {
  root: HARNESS_DIR,
  media: path.join(HARNESS_DIR, 'media'),
  config: path.join(HARNESS_DIR, 'config'),
  data: path.join(HARNESS_DIR, 'data'),
  cache: path.join(HARNESS_DIR, 'cache'),
  log: path.join(HARNESS_DIR, 'log'),
  run: path.join(HARNESS_DIR, 'run'),
  credentials: path.join(HARNESS_DIR, 'credentials.json'),
};

const FFMPEG = process.env.MOONSTONE_FFMPEG || '/usr/lib/jellyfin-ffmpeg/ffmpeg';
const FFPROBE = process.env.MOONSTONE_FFPROBE || path.join(path.dirname(FFMPEG), 'ffprobe');

const JF_URL = `http://${HOST}:${JF_PORT}`;
const STATIC_URL = `http://${HOST}:${STATIC_PORT}`;

/** Load Playwright from MOONSTONE_NODE_MODULES, else the repo's devDependency (npm ci). */
function requirePlaywright() {
  const dir = process.env.MOONSTONE_NODE_MODULES;
  if (dir && fs.existsSync(path.join(dir, 'playwright'))) return require(path.join(dir, 'playwright'));
  try {
    return require('playwright');
  } catch {
    throw new Error('Playwright not found. Run `npm ci` in the repo root, or set MOONSTONE_NODE_MODULES to a node_modules dir containing playwright@1.59.x.');
  }
}

function log(...args) {
  const ts = new Date().toISOString().slice(11, 19);
  console.log(`[${ts}]`, ...args);
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

/** Deterministic PRNG (mulberry32) so generated content is reproducible. */
function rng(seed) {
  let a = typeof seed === 'number' ? seed : parseInt(crypto.createHash('sha1').update(String(seed)).digest('hex').slice(0, 8), 16);
  return function next() {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function readCredentials() {
  if (!fs.existsSync(paths.credentials)) return null;
  return JSON.parse(fs.readFileSync(paths.credentials, 'utf8'));
}

function writeCredentials(obj) {
  ensureDir(path.dirname(paths.credentials));
  fs.writeFileSync(paths.credentials, JSON.stringify(obj, null, 2), { mode: 0o600 });
  fs.chmodSync(paths.credentials, 0o600);
}

const CLIENT = { name: 'Moonstone Harness', device: 'harness', deviceId: 'moonstone-harness-provisioner', version: '1.0.0' };

function authHeader(token, client = CLIENT) {
  let h = `MediaBrowser Client="${client.name}", Device="${client.device}", DeviceId="${client.deviceId}", Version="${client.version}"`;
  if (token) h += `, Token="${token}"`;
  return h;
}

/**
 * Minimal Jellyfin API client. Never logs request bodies or headers, so
 * passwords and tokens cannot leak into output.
 */
class JellyfinApi {
  constructor(baseUrl = JF_URL, token = null) {
    this.baseUrl = baseUrl;
    this.token = token;
  }

  async request(method, route, { query, body, raw, contentType, okStatuses } = {}) {
    const url = new URL(this.baseUrl + route);
    if (query) {
      for (const [k, v] of Object.entries(query)) {
        if (v === undefined || v === null) continue;
        if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(k, x));
        else url.searchParams.set(k, String(v));
      }
    }
    const headers = { Authorization: authHeader(this.token), Accept: 'application/json' };
    let payload;
    if (raw !== undefined) {
      payload = raw;
      headers['Content-Type'] = contentType || 'application/octet-stream';
    } else if (body !== undefined) {
      payload = JSON.stringify(body);
      headers['Content-Type'] = 'application/json';
    }
    const res = await fetch(url, { method, headers, body: payload });
    const text = await res.text();
    if (!res.ok && !(okStatuses || []).includes(res.status)) {
      const snippet = text.slice(0, 300).replace(/\s+/g, ' ');
      throw new Error(`${method} ${route} -> HTTP ${res.status}: ${snippet}`);
    }
    if (!text) return null;
    try { return JSON.parse(text); } catch { return text; }
  }

  get(route, query) { return this.request('GET', route, { query }); }
  post(route, body, query) { return this.request('POST', route, { body, query }); }
  del(route, query) { return this.request('DELETE', route, { query }); }
}

async function waitFor(fn, { timeoutMs = 120000, intervalMs = 1000, what = 'condition' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let lastErr;
  while (Date.now() < deadline) {
    try {
      const v = await fn();
      if (v) return v;
    } catch (e) { lastErr = e; }
    await new Promise((r) => setTimeout(r, intervalMs));
  }
  throw new Error(`Timed out waiting for ${what}${lastErr ? `: ${lastErr.message}` : ''}`);
}

module.exports = {
  REPO_DIR, HARNESS_DIR, JF_PORT, STATIC_PORT, HOST, JF_URL, STATIC_URL, FFMPEG, FFPROBE, paths, CLIENT,
  requirePlaywright, log, ensureDir, rng, readCredentials, writeCredentials, authHeader, JellyfinApi, waitFor,
};
