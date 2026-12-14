#!/usr/bin/env node
'use strict';
/**
 * provision.js - idempotently configures the harness Jellyfin instance over its HTTP API.
 *
 *   node provision.js [--scan-timeout-min 20]
 *
 * 1. Completes the startup wizard (admin "Moonstone", remote access off).
 * 2. Server config: name, no plugin repositories, no remote metadata/image fetchers.
 * 3. Users Alex and Sam; avatars; all users visible on the login screen.
 * 4. Libraries (Movies, Shows, Music, Books, Photos) with every internet fetcher disabled,
 *    so metadata comes only from NFO files, tags and local images.
 * 5. Live TV: M3U tuner + XMLTV guide served by static-server.js.
 * 6. Library scan + guide refresh, waiting until both are finished.
 * 7. Collection, playlist, favourites, played state and resume points for the admin.
 *
 * Passwords are generated with crypto.randomBytes and stored only in
 * $MOONSTONE_HARNESS_DIR/credentials.json (mode 0600). Nothing secret is printed.
 * Endpoint names were taken from the server's own /api-docs/openapi.json (Jellyfin 12.4).
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./lib/common');
const K = require('./lib/catalog');

const args = process.argv.slice(2);
const scanFlag = args.indexOf('--scan-timeout-min');
const SCAN_TIMEOUT_MIN = scanFlag >= 0 ? Number(args[scanFlag + 1]) : 20;
if (!Number.isFinite(SCAN_TIMEOUT_MIN) || SCAN_TIMEOUT_MIN <= 0) {
  console.error('provision: --scan-timeout-min needs a positive number of minutes');
  process.exit(2);
}
const SCAN_TIMEOUT_MS = SCAN_TIMEOUT_MIN * 60000;
const ASSETS = path.join(C.HARNESS_DIR, 'assets');

const LIBRARIES = [
  { name: 'Movies', type: 'movies', dir: 'movies', video: true },
  { name: 'Shows', type: 'tvshows', dir: 'shows', video: true },
  { name: 'Music', type: 'music', dir: 'music' },
  { name: 'Books', type: 'books', dir: 'books' },
  { name: 'Photos', type: 'homevideos', dir: 'photos' },
];

const api = new C.JellyfinApi(C.JF_URL);

function password() {
  return crypto.randomBytes(18).toString('base64url');
}

function loadOrCreateCredentials() {
  let creds = C.readCredentials();
  if (!creds) {
    creds = { server: C.JF_URL, note: 'Disposable loopback-only Moonstone harness instance.', users: {} };
  }
  creds.server = C.JF_URL;
  for (const u of K.USERS) if (!creds.users[u.name]) creds.users[u.name] = { password: password(), admin: !!u.admin };
  C.writeCredentials(creds);
  return creds;
}

// ------------------------------------------------------------------ wizard + auth

async function startupWizard(creds) {
  const info = await C.waitFor(() => api.get('/System/Info/Public'), { timeoutMs: 90000, what: 'Jellyfin /System/Info/Public' });
  C.log(`server ${info.ProductName} ${info.Version} at ${C.JF_URL}`);
  if (info.StartupWizardCompleted) { C.log('startup wizard: already completed'); return; }
  const admin = K.USERS.find((u) => u.admin);
  await api.post('/Startup/Configuration', { ServerName: 'Moonstone Harness', UICulture: 'en-US', MetadataCountryCode: 'US', PreferredMetadataLanguage: 'en' });
  await api.get('/Startup/User'); // materialises the initial user
  await api.post('/Startup/User', { Name: admin.name, Password: creds.users[admin.name].password });
  await api.post('/Startup/RemoteAccess', { EnableRemoteAccess: false });
  await api.post('/Startup/Complete');
  C.log(`startup wizard: completed (admin "${admin.name}")`);
}

async function signIn(creds) {
  const admin = K.USERS.find((u) => u.admin);
  const res = await api.post('/Users/AuthenticateByName', { Username: admin.name, Pw: creds.users[admin.name].password });
  api.token = res.AccessToken;
  return res.User;
}

// ------------------------------------------------------------------ server config

async function availableOptions(contentType) {
  return api.get('/Libraries/AvailableOptions', { libraryContentType: contentType, isNewLibrary: true });
}

async function configureServer(allFetchers) {
  const cfg = await api.get('/System/Configuration');
  cfg.ServerName = 'Moonstone Harness';
  cfg.QuickConnectAvailable = true;
  cfg.PluginRepositories = [];
  cfg.EnableMetrics = false;
  // Server-wide metadata options (used e.g. for People): disable every remote fetcher.
  const types = new Set((cfg.MetadataOptions || []).map((m) => m.ItemType));
  for (const t of ['Person', 'MusicArtist', 'MusicAlbum', 'Movie', 'Series', 'Season', 'Episode', 'BoxSet', 'Book', 'Audio']) {
    if (!types.has(t)) cfg.MetadataOptions.push({ ItemType: t, DisabledMetadataSavers: [], LocalMetadataReaderOrder: [], DisabledMetadataFetchers: [], MetadataFetcherOrder: [], DisabledImageFetchers: [], ImageFetcherOrder: [] });
  }
  for (const m of cfg.MetadataOptions) {
    m.DisabledMetadataFetchers = [...allFetchers.metadata];
    m.DisabledImageFetchers = [...allFetchers.image];
  }
  await api.post('/System/Configuration', cfg);
  C.log('server config: name, plugin repos cleared, remote fetchers disabled');
}

// ------------------------------------------------------------------ users

async function ensureUsers(creds) {
  let users = await api.get('/Users');
  for (const u of K.USERS) {
    if (!users.find((x) => x.Name === u.name)) {
      await api.post('/Users/New', { Name: u.name, Password: creds.users[u.name].password });
      C.log(`user: created ${u.name}`);
    }
  }
  users = await api.get('/Users');
  for (const u of K.USERS) {
    const user = users.find((x) => x.Name === u.name);
    const policy = {
      ...user.Policy,
      IsAdministrator: !!u.admin,
      IsHidden: false,
      IsDisabled: false,
      EnableAllFolders: true,
      EnableLiveTvAccess: true,
      EnableLiveTvManagement: !!u.admin,
      EnableMediaPlayback: true,
      EnableRemoteAccess: false, // the server only listens on 127.0.0.1
      EnableContentDownloading: true,
      EnableCollectionManagement: !!u.admin,
    };
    await api.post(`/Users/${user.Id}/Policy`, policy);
    if (!user.PrimaryImageTag) {
      const img = fs.readFileSync(path.join(ASSETS, 'users', `${u.name}.jpg`));
      await api.request('POST', '/UserImage', { query: { userId: user.Id }, raw: img.toString('base64'), contentType: 'image/jpeg' });
      C.log(`user: avatar uploaded for ${u.name}`);
    }
  }
  const pub = await api.get('/Users/Public');
  C.log(`users on login screen: ${pub.map((x) => x.Name).join(', ')}`);
  return users;
}

// ------------------------------------------------------------------ people images

/** Pre-seeds cast/director headshots where Jellyfin keeps Person metadata (data/metadata/People/<initial>/<name>/). */
function seedPeopleImages() {
  const src = path.join(ASSETS, 'people');
  if (!fs.existsSync(src)) return;
  let n = 0;
  for (const f of fs.readdirSync(src)) {
    const name = path.basename(f, '.jpg');
    const dir = path.join(C.paths.data, 'metadata', 'People', name[0].toUpperCase(), name);
    const dst = path.join(dir, 'folder.jpg');
    if (fs.existsSync(dst)) continue;
    fs.mkdirSync(dir, { recursive: true });
    fs.copyFileSync(path.join(src, f), dst);
    n++;
  }
  if (n) C.log(`people: seeded ${n} headshot(s)`);
}

// ------------------------------------------------------------------ libraries

function libraryOptions(lib, avail) {
  return {
    Enabled: true,
    EnablePhotos: true,
    EnableRealtimeMonitor: false,
    EnableLUFSScan: false,
    EnableChapterImageExtraction: !!lib.video,
    ExtractChapterImagesDuringLibraryScan: !!lib.video,
    EnableTrickplayImageExtraction: false,
    ExtractTrickplayImagesDuringLibraryScan: false,
    PathInfos: [{ Path: path.join(C.paths.media, lib.dir) }],
    SaveLocalMetadata: false,
    EnableInternetProviders: false,
    EnableAutomaticSeriesGrouping: false,
    EnableEmbeddedTitles: false,
    EnableEmbeddedExtrasTitles: false,
    EnableEmbeddedEpisodeInfos: false,
    AutomaticRefreshIntervalDays: 0,
    PreferredMetadataLanguage: 'en',
    MetadataCountryCode: 'US',
    MetadataSavers: [],
    DisabledLocalMetadataReaders: [],
    LocalMetadataReaderOrder: (avail.MetadataReaders || []).map((r) => r.Name),
    DisabledSubtitleFetchers: (avail.SubtitleFetchers || []).map((r) => r.Name),
    SubtitleFetcherOrder: [],
    DisabledLyricFetchers: (avail.LyricFetchers || []).map((r) => r.Name),
    LyricFetcherOrder: [],
    DisabledMediaSegmentProviders: [],
    SubtitleDownloadLanguages: [],
    SaveSubtitlesWithMedia: false,
    SaveLyricsWithMedia: false,
    SaveTrickplayWithMedia: false,
    AutomaticallyAddToCollection: false,
    TypeOptions: (avail.TypeOptions || []).map((t) => ({
      Type: t.Type, MetadataFetchers: [], MetadataFetcherOrder: [], ImageFetchers: [], ImageFetcherOrder: [], ImageOptions: t.DefaultImageOptions || [],
    })),
  };
}

async function ensureLibraries(availByType) {
  const existing = await api.get('/Library/VirtualFolders');
  let created = 0;
  for (const lib of LIBRARIES) {
    const opts = libraryOptions(lib, availByType[lib.type]);
    const found = existing.find((v) => v.Name === lib.name);
    if (found) {
      // Keep options in sync on re-runs (fetchers stay disabled).
      await api.post('/Library/VirtualFolders/LibraryOptions', { Id: found.ItemId, LibraryOptions: opts });
      continue;
    }
    await api.request('POST', '/Library/VirtualFolders', {
      query: { name: lib.name, collectionType: lib.type, refreshLibrary: false, paths: [opts.PathInfos[0].Path] },
      body: { LibraryOptions: opts },
    });
    created++;
    C.log(`library: created ${lib.name} (${lib.type})`);
  }
  return created;
}

// ------------------------------------------------------------------ live tv

async function ensureLiveTv() {
  const cfg = await api.get('/System/Configuration/livetv');
  const m3uUrl = `${C.STATIC_URL}/livetv/channels.m3u`;
  const xmltvUrl = `${C.STATIC_URL}/livetv/guide.xml`;
  const recordings = path.join(C.HARNESS_DIR, 'recordings');
  fs.mkdirSync(recordings, { recursive: true });
  if (cfg.RecordingPath !== recordings) {
    cfg.RecordingPath = recordings;
    cfg.GuideDays = 2;
    await api.post('/System/Configuration/livetv', cfg);
  }
  if (!(cfg.TunerHosts || []).some((t) => t.Url === m3uUrl)) {
    await api.post('/LiveTv/TunerHosts', {
      Type: 'm3u', Url: m3uUrl, FriendlyName: 'Moonstone M3U', TunerCount: 8, ImportFavoritesOnly: false,
      AllowHWTranscoding: false, AllowFmp4TranscodingContainer: false, AllowStreamSharing: true, EnableStreamLooping: false,
      IgnoreDts: true, ReadAtNativeFramerate: false, Source: 'Other',
    });
    C.log('live tv: M3U tuner added');
  }
  if (!(cfg.ListingProviders || []).some((p) => p.Path === xmltvUrl)) {
    await api.request('POST', '/LiveTv/ListingProviders', {
      query: { validateListings: false, validateLogin: false },
      body: {
        Type: 'xmltv', Path: xmltvUrl, EnableAllTuners: true, EnabledTuners: [],
        MovieCategories: ['Movie'], SportsCategories: ['Sports'], KidsCategories: ['Kids', 'Children'], NewsCategories: ['News'],
        MoviePrefix: '', PreferredLanguage: 'en', ChannelMappings: [],
      },
    });
    C.log('live tv: XMLTV listing provider added');
  }
}

// ------------------------------------------------------------------ tasks

async function tasksByKey() {
  const tasks = await api.get('/ScheduledTasks', { isHidden: false });
  return Object.fromEntries(tasks.map((t) => [t.Key, t]));
}

/** Run a scheduled task (unless it is already running) and wait until it is idle again. */
async function runTaskAndWait(key, { start = true, timeoutMs = SCAN_TIMEOUT_MS } = {}) {
  const t0 = Date.now();
  let task = (await tasksByKey())[key];
  if (!task) throw new Error(`scheduled task ${key} not found`);
  if (start && task.State === 'Idle') await api.post(`/ScheduledTasks/Running/${task.Id}`);
  let lastPct = -1;
  await C.waitFor(async () => {
    task = (await tasksByKey())[key];
    const pct = Math.floor(task.CurrentProgressPercentage || 0);
    if (task.State === 'Running' && pct >= lastPct + 20) { lastPct = pct; C.log(`  ${task.Name}: ${pct}%`); }
    if (task.State !== 'Idle') return false;
    const end = task.LastExecutionResult && Date.parse(task.LastExecutionResult.EndTimeUtc);
    return end && end >= t0 - 1000;
  }, { timeoutMs, intervalMs: 2000, what: `task ${key}` });
  const r = task.LastExecutionResult || {};
  C.log(`task ${task.Name}: ${r.Status} in ${((Date.parse(r.EndTimeUtc) - Date.parse(r.StartTimeUtc)) / 1000).toFixed(1)} s`);
  if (r.Status && r.Status !== 'Completed') throw new Error(`task ${key} finished with status ${r.Status}: ${r.ErrorMessage || ''}`);
}

// ------------------------------------------------------------------ user data

async function items(userId, query) {
  const res = await api.get('/Items', { userId, recursive: true, fields: 'ProviderIds,Path,ParentId', limit: 500, ...query });
  return res.Items;
}

async function findItem(userId, ref) {
  if (ref.type === 'Episode') {
    const eps = await items(userId, { includeItemTypes: 'Episode', searchTerm: undefined });
    const it = eps.find((e) => e.SeriesName === ref.series && e.ParentIndexNumber === ref.season && e.IndexNumber === ref.episode);
    if (!it) throw new Error(`episode not found: ${ref.series} S${ref.season}E${ref.episode}`);
    return it;
  }
  const list = await items(userId, { includeItemTypes: ref.type });
  const it = list.find((x) => x.Name === ref.title);
  if (!it) throw new Error(`${ref.type} not found: ${ref.title}`);
  return it;
}

async function seedUserData(admin) {
  const uid = admin.Id;
  const S = K.ADMIN_STATE;

  // Collection (BoxSet)
  const boxsets = await items(uid, { includeItemTypes: 'BoxSet' });
  if (!boxsets.some((b) => b.Name === S.collection.name)) {
    const ids = [];
    for (const t of S.collection.titles) ids.push((await findItem(uid, { type: 'Movie', title: t })).Id);
    await api.request('POST', '/Collections', { query: { name: S.collection.name, ids: ids.join(','), isLocked: false } });
    C.log(`collection: created "${S.collection.name}"`);
  }

  // Playlist
  const playlists = await items(uid, { includeItemTypes: 'Playlist' });
  if (!playlists.some((p) => p.Name === S.playlist.name)) {
    const ids = [];
    for (const t of S.playlist.titles) ids.push((await findItem(uid, { type: 'Movie', title: t })).Id);
    await api.post('/Playlists', { Name: S.playlist.name, Ids: ids, UserId: uid, MediaType: 'Video', IsPublic: false });
    C.log(`playlist: created "${S.playlist.name}"`);
  }

  // Favourites
  for (const ref of S.favorites) {
    const it = await findItem(uid, ref);
    if (!it.UserData || !it.UserData.IsFavorite) await api.post(`/UserFavoriteItems/${it.Id}`, undefined, { userId: uid });
  }

  // Played (oldest first so "last played" ordering is stable)
  const now = Date.now();
  let k = S.played.length + S.resume.length;
  for (const ref of S.played) {
    const it = await findItem(uid, ref);
    await api.post(`/UserItems/${it.Id}/UserData`, { Played: true, PlayCount: 1, PlaybackPositionTicks: 0, LastPlayedDate: new Date(now - k-- * 3600000).toISOString() }, { userId: uid });
  }

  // Resume points
  for (const ref of S.resume) {
    const it = await findItem(uid, ref);
    const ticks = Math.round((it.RunTimeTicks || 0) * ref.fraction);
    await api.post(`/UserItems/${it.Id}/UserData`, { Played: false, PlaybackPositionTicks: ticks, LastPlayedDate: new Date(now - k-- * 3600000).toISOString() }, { userId: uid });
  }
  C.log(`user data: ${S.favorites.length} favourites, ${S.played.length} played, ${S.resume.length} resume points`);
}

// ------------------------------------------------------------------ dvr

/**
 * Populates the DVR so the Recordings and Schedule tabs are not empty: records the
 * currently-airing programme that ends soonest (at least 3 min away) and schedules one
 * future sports programme (sports, so it never duplicates a library series in search).
 * Each part is skipped when a recording / a scheduled timer already exists.
 */
async function ensureRecordings(uid) {
  const recs = await api.get('/LiveTv/Recordings', { userId: uid, limit: 1, enableTotalRecordCount: true });
  const timers = (await api.get('/LiveTv/Timers')).Items || [];
  const haveRecording = (recs.TotalRecordCount || 0) > 0 || timers.some((t) => t.Status === 'InProgress');
  const haveScheduled = timers.some((t) => t.Status === 'New');
  C.log(`dvr: ${recs.TotalRecordCount || 0} recording(s), ${timers.length} timer(s) present`);
  if (haveRecording && haveScheduled) return;
  const now = Date.now();
  const airing = (await api.get('/LiveTv/Programs', { userId: uid, isAiring: true, limit: 100 })).Items
    .filter((p) => Date.parse(p.EndDate) - now > 3 * 60000)
    .sort((a, b) => Date.parse(a.EndDate) - Date.parse(b.EndDate));
  const upcoming = (await api.get('/LiveTv/Programs', { userId: uid, hasAired: false, isAiring: false, isSports: true, limit: 100 })).Items
    .filter((p) => Date.parse(p.StartDate) - now > 30 * 60000)
    .sort((a, b) => Date.parse(a.StartDate) - Date.parse(b.StartDate));
  for (const prog of [haveRecording ? null : airing[0], haveScheduled ? null : upcoming[0]].filter(Boolean)) {
    const t = await api.get('/LiveTv/Timers/Defaults', { programId: prog.Id });
    await api.post('/LiveTv/Timers', { ...t, PrePaddingSeconds: 0, PostPaddingSeconds: 0, IsPrePaddingRequired: false, IsPostPaddingRequired: false });
    C.log(`dvr: timer for "${prog.Name}" (${prog.StartDate.slice(11, 16)}-${prog.EndDate.slice(11, 16)} UTC)`);
  }
}

// ------------------------------------------------------------------ main

async function summary(uid) {
  const counts = {};
  for (const t of ['Movie', 'Series', 'Episode', 'MusicAlbum', 'Audio', 'Book', 'Photo', 'BoxSet', 'Playlist']) {
    const res = await api.get('/Items', { userId: uid, recursive: true, includeItemTypes: t, limit: 0, enableTotalRecordCount: true });
    counts[t] = res.TotalRecordCount;
  }
  const ch = await api.get('/LiveTv/Channels', { userId: uid, limit: 0, enableTotalRecordCount: true });
  counts.LiveTvChannel = ch.TotalRecordCount;
  const progs = await api.get('/LiveTv/Programs', { userId: uid, limit: 0, enableTotalRecordCount: true });
  counts.LiveTvProgram = progs.TotalRecordCount;
  const resume = await api.get('/UserItems/Resume', { userId: uid, limit: 20, mediaTypes: 'Video' });
  const nextUp = await api.get('/Shows/NextUp', { userId: uid, limit: 20 });
  counts.Resume = resume.TotalRecordCount ?? resume.Items.length;
  counts.NextUp = nextUp.TotalRecordCount ?? nextUp.Items.length;
  C.log(`summary: ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(' ')}`);
  return counts;
}

(async () => {
  const t0 = Date.now();
  const creds = loadOrCreateCredentials();
  await startupWizard(creds);
  const admin = await signIn(creds);

  // Collect every remote fetcher name the server knows about, per library type.
  const availByType = {};
  const allFetchers = { metadata: new Set(), image: new Set() };
  for (const lib of LIBRARIES) {
    const a = await availableOptions(lib.type);
    availByType[lib.type] = a;
    for (const t of a.TypeOptions || []) {
      (t.MetadataFetchers || []).forEach((f) => allFetchers.metadata.add(f.Name));
      (t.ImageFetchers || []).forEach((f) => allFetchers.image.add(f.Name));
    }
  }
  await configureServer(allFetchers);
  await ensureUsers(creds);
  seedPeopleImages();
  const created = await ensureLibraries(availByType);
  await ensureLiveTv();

  const tScan = Date.now();
  C.log(`library scan: starting${created ? '' : ' (re-run)'}`);
  await runTaskAndWait('RefreshLibrary');
  await runTaskAndWait('RefreshGuide');
  await runTaskAndWait('RefreshPeople'); // picks up the seeded local headshots
  const scanSeconds = (Date.now() - tScan) / 1000;

  await seedUserData(admin);
  await ensureRecordings(admin.Id);
  const counts = await summary(admin.Id);
  const state = { provisionedAt: new Date().toISOString(), scanSeconds, counts };
  fs.writeFileSync(path.join(C.HARNESS_DIR, 'provision-state.json'), JSON.stringify(state, null, 2));
  C.log(`provision complete in ${((Date.now() - t0) / 1000).toFixed(1)} s (scan+guide ${scanSeconds.toFixed(1)} s); credentials in ${C.paths.credentials} (0600)`);
})().catch((e) => {
  console.error(`provision: ${e.message}`);
  process.exit(1);
});
