#!/usr/bin/env node
'use strict';
/**
 * capture.js - screenshot the real Jellyfin web client in known states.
 *
 *   node capture.js --out <dir> [--css <file> | --no-css] [--only a,b] [--viewports desktop,mobile,tablet,tv]
 *                   [--settle ms] [--list]
 *
 *   --css <file>   set the server's Branding CustomCss to the file's contents before capturing
 *   --no-css       clear Branding CustomCss before capturing
 *   (neither)      leave the server's CustomCss unchanged (its hash is recorded in the manifest)
 *
 * Files are written as <scenario>-<viewport>.png plus manifest.json (merged with
 * an existing manifest in the same directory, so runs with different
 * --viewports/--only can share an output folder).
 *
 * Sign-in goes through the real login form (Manual Login) once; the resulting
 * localStorage is reused for every viewport context. Layout is controlled by
 * Jellyfin's localStorage key `layout` (auto|desktop|desktop-legacy|modern|mobile|mobile-legacy|tv):
 * the `tv` viewport sets it to "tv"; the others leave it unset (Jellyfin's default "modern"
 * layout, which picks desktop/mobile from the user agent).
 *
 * Every playback scenario stops playback through the Sessions API afterwards and
 * restores the touched items' user data, so captures do not pollute Continue Watching.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const C = require('./lib/common');
const K = require('./lib/catalog');

// ------------------------------------------------------------------ CLI

const argv = process.argv.slice(2);
const opt = (name) => { const i = argv.indexOf(name); return i >= 0 ? argv[i + 1] : null; };
const has = (name) => argv.includes(name);

const VIEWPORTS = {
  desktop: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1 },
  mobile: {
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true,
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/147.0.0.0 Mobile Safari/537.36',
  },
  tablet: { viewport: { width: 1180, height: 820 }, deviceScaleFactor: 1 },
  tv: { viewport: { width: 1920, height: 1080 }, deviceScaleFactor: 1, layout: 'tv' },
};

const OUT = opt('--out');
const CSS_FILE = opt('--css');

// The manifest names the CSS by its path in the repository, or just its file
// name when it lives elsewhere, so it carries no local user or folder names.
function cssLabel(file) {
  const rel = path.relative(C.REPO_DIR, path.resolve(file));
  return rel.startsWith('..') || path.isAbsolute(rel) ? path.basename(file) : rel;
}

// Console text can carry stream and image URLs with the harness's API key.
function redact(text) {
  return text.replace(/(api_key|apikey|X-Emby-Token|access_token)=[^&\s"')]+/gi, '$1=[redacted]');
}
const NO_CSS = has('--no-css');
const ONLY = opt('--only') ? opt('--only').split(',').map((s) => s.trim()).filter(Boolean) : null;
const VP_NAMES = (opt('--viewports') || 'desktop,mobile').split(',').map((s) => s.trim());
const SETTLE_MS = Number(opt('--settle') || 1200);

class Skip extends Error {}
const skip = (reason) => { throw new Skip(reason); };

// ------------------------------------------------------------------ API helpers

const api = new C.JellyfinApi(C.JF_URL);
let ADMIN = null;

async function apiSignIn() {
  const creds = C.readCredentials();
  if (!creds) throw new Error(`no credentials at ${C.paths.credentials}; run provision.js first`);
  const admin = K.USERS.find((u) => u.admin).name;
  const res = await api.post('/Users/AuthenticateByName', { Username: admin, Pw: creds.users[admin].password });
  api.token = res.AccessToken;
  ADMIN = { id: res.User.Id, name: admin, password: creds.users[admin].password };
}

async function lookupIds() {
  const uid = ADMIN.id;
  const q = async (query) => (await api.get('/Items', { userId: uid, recursive: true, limit: 500, fields: 'ParentId', ...query })).Items;
  const views = Object.fromEntries((await api.get('/UserViews', { userId: uid })).Items.map((v) => [v.CollectionType || v.Name.toLowerCase(), v.Id]));
  const byName = (list, name) => (list.find((x) => x.Name === name) || {}).Id;
  const movies = await q({ includeItemTypes: 'Movie' });
  const series = await q({ includeItemTypes: 'Series' });
  const harbor = series.find((s) => s.Name === 'Harborlight');
  const seasons = await q({ includeItemTypes: 'Season', parentId: harbor.Id });
  const episodes = await q({ includeItemTypes: 'Episode', parentId: harbor.Id, fields: 'ParentId' });
  const ep = (s, e) => (episodes.find((x) => x.ParentIndexNumber === s && x.IndexNumber === e) || {}).Id;
  const albums = await q({ includeItemTypes: 'MusicAlbum' });
  const nightFerry = byName(albums, 'Night Ferry');
  const tracks = await q({ includeItemTypes: 'Audio', parentId: nightFerry, sortBy: 'IndexNumber' });
  const artists = (await api.get('/Artists/AlbumArtists', { userId: uid })).Items;
  const books = await q({ includeItemTypes: 'Book' });
  const playlists = await q({ includeItemTypes: 'Playlist' });
  const boxsets = await q({ includeItemTypes: 'BoxSet' });
  const lyricsTrack = tracks.find((t) => t.Name === K.MUSIC[1].tracks[K.MUSIC[1].lyricsTrack][0]);
  return {
    serverId: (await api.get('/System/Info')).Id,
    views,
    osdMovie: byName(movies, K.OSD_MOVIE),
    detailMovie: byName(movies, K.OSD_MOVIE),
    series: harbor.Id,
    season1: (seasons.find((s) => s.IndexNumber === 1) || {}).Id,
    episodeResume: ep(1, 3),
    upNextEpisode: ep(1, 5),
    upNextFollowing: ep(1, 6),
    album: nightFerry,
    albumTracks: tracks.map((t) => t.Id),
    lyricsTrack: lyricsTrack && lyricsTrack.Id,
    artist: byName(artists, K.MUSIC[1].artist),
    epub: (books.find((b) => /\.epub$/i.test(b.Path || '') || b.Name === K.BOOKS.epub.title) || {}).Id,
    cbz: (books.find((b) => /\.cbz$/i.test(b.Path || '') || /Starfold/.test(b.Name)) || {}).Id,
    playlist: (playlists[0] || {}).Id,
    boxset: (boxsets[0] || {}).Id,
  };
}

async function setCustomCss(css) {
  const cur = await api.get('/Branding/Configuration');
  await api.post('/System/Configuration/Branding', {
    LoginDisclaimer: cur.LoginDisclaimer || '', CustomCss: css, SplashscreenEnabled: !!cur.SplashscreenEnabled,
  });
}

/** Stop every active playback session of the admin user (sends the "Stop" command to the web client). */
async function stopAllPlayback() {
  const sessions = await api.get('/Sessions', { activeWithinSeconds: 600 });
  const playing = sessions.filter((s) => s.NowPlayingItem && s.UserId === ADMIN.id);
  for (const s of playing) await api.post(`/Sessions/${s.Id}/Playing/Stop`).catch(() => {});
  if (!playing.length) return;
  await C.waitFor(async () => {
    const now = await api.get('/Sessions', { activeWithinSeconds: 600 });
    return !now.some((s) => s.NowPlayingItem && s.UserId === ADMIN.id);
  }, { timeoutMs: 10000, intervalMs: 500, what: 'playback to stop' }).catch(() => {});
}

async function snapshotUserData(ids) {
  const snap = {};
  for (const id of ids.filter(Boolean)) snap[id] = await api.get(`/UserItems/${id}/UserData`, { userId: ADMIN.id });
  return snap;
}

async function restoreUserData(snap) {
  for (const [id, d] of Object.entries(snap)) {
    await api.post(`/UserItems/${id}/UserData`, {
      PlaybackPositionTicks: d.PlaybackPositionTicks || 0, Played: !!d.Played, PlayCount: d.PlayCount || 0,
      IsFavorite: !!d.IsFavorite, LastPlayedDate: d.LastPlayedDate || null,
    }, { userId: ADMIN.id });
  }
}

// ------------------------------------------------------------------ page helpers

const web = (route) => `${C.JF_URL}/web/#${route}`;

/** Waits for network quiet, fonts, visible images and lazy backgrounds, spinners, then a settle delay. */
async function settle(page, extra = SETTLE_MS) {
  await page.waitForLoadState('networkidle', { timeout: 8000 }).catch(() => {});
  await page.evaluate(() => document.fonts && document.fonts.ready).catch(() => {});
  await page.waitForFunction(() => {
    const inView = (el) => {
      const r = el.getBoundingClientRect();
      return r.width > 0 && r.height > 0 && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth;
    };
    if ([...document.images].filter(inView).some((i) => !i.complete)) return false;
    // Jellyfin's lazy loader keeps data-src until the background image has been applied.
    if ([...document.querySelectorAll('.lazy[data-src]')].filter(inView).length) return false;
    const spinners = [...document.querySelectorAll('.docspinner.mdlSpinnerActive, .MuiCircularProgress-root, .loadingContent')].filter(inView);
    return spinners.length === 0;
  }, null, { timeout: 10000, polling: 250 }).catch(() => {});
  await page.waitForTimeout(extra);
}

/** Wait until at least one element matching `selector` is visible (hidden matches, e.g. pre-rendered MUI menus, are ignored). */
async function visible(page, selector, timeout = 15000) {
  await page.locator(`${selector} >> visible=true`).first().waitFor({ state: 'visible', timeout });
}

async function isVisible(page, selector) {
  return (await page.locator(`${selector} >> visible=true`).count().catch(() => 0)) > 0;
}

async function goto(s, route, readySelector, { timeout = 20000 } = {}) {
  await s.page.goto(web(route), { waitUntil: 'domcontentloaded' });
  if (readySelector) await visible(s.page, readySelector, timeout);
  if (s.page.url().includes('#/login')) throw new Error('redirected to login (session not valid)');
}

async function blur(page) {
  await page.evaluate(() => document.activeElement && document.activeElement.blur && document.activeElement.blur());
}

/** Click the first visible match. */
async function clickVisible(page, selector, timeout = 10000) {
  const loc = page.locator(`${selector} >> visible=true`).first();
  await loc.waitFor({ state: 'visible', timeout });
  await loc.click();
}

// ------------------------------------------------------------------ playback helpers

async function startVideoFromDetails(s, itemId) {
  await goto(s, `/details?id=${itemId}`, '.btnPlay');
  await settle(s.page, 300);
  await clickVisible(s.page, '.mainDetailButtons .btnPlay, .detailPagePrimaryContainer .btnPlay, .btnPlay');
  // A resume prompt may appear for items with progress: choose "start from beginning".
  const startOver = s.page.locator('.actionSheet button[data-id="0"], .actionSheet .actionSheetMenuItem >> nth=1');
  if (await s.page.locator('.actionSheet').first().isVisible().catch(() => false)) await startOver.first().click().catch(() => {});
  await s.page.waitForURL(/#\/video/, { timeout: 20000 });
  await s.page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.readyState >= 2 && v.currentTime > 0.5; }, null, { timeout: 30000, polling: 250 });
}

async function showOsd(page) {
  const vp = page.viewportSize();
  const hasTouch = await page.evaluate(() => matchMedia('(pointer: coarse)').matches);
  if (hasTouch) {
    await page.touchscreen.tap(vp.width / 2, vp.height / 2).catch(() => {});
  }
  for (const [x, y] of [[vp.width * 0.45, vp.height * 0.45], [vp.width * 0.5, vp.height * 0.5], [vp.width * 0.55, vp.height * 0.52]]) {
    await page.mouse.move(x, y, { steps: 4 });
  }
}

async function osdVisible(page) {
  return page.evaluate(() => {
    const b = document.querySelector('.videoOsdBottom');
    if (!b) return false;
    const cs = getComputedStyle(b);
    return !b.classList.contains('hide') && !b.classList.contains('videoOsdBottom-hidden') && cs.opacity !== '0' && cs.visibility !== 'hidden';
  });
}

async function pauseVideo(page) {
  await showOsd(page);
  const paused = await page.evaluate(() => { const v = document.querySelector('video'); return !v || v.paused; });
  if (!paused) {
    if (await isVisible(page, '.videoOsdBottom .btnPause')) await page.locator('.videoOsdBottom .btnPause').first().click();
    else await page.keyboard.press('k');
  }
  await page.waitForFunction(() => { const v = document.querySelector('video'); return v && v.paused; }, null, { timeout: 5000 }).catch(() => {});
}

/** Ensure the OSD is shown (paused video, pointer moved). */
async function ensureOsd(page) {
  for (let i = 0; i < 6; i++) {
    await showOsd(page);
    await page.waitForTimeout(400);
    if (await osdVisible(page)) return true;
  }
  return osdVisible(page);
}

async function startAudio(s, itemId) {
  await goto(s, `/details?id=${itemId}`, '.btnPlay');
  await settle(s.page, 300);
  await clickVisible(s.page, '.mainDetailButtons .btnPlay, .btnPlay');
  // The TV layout has no now-playing bar (audio is reached from the header's music button).
  if (s.vp.layout !== 'tv') await visible(s.page, '.nowPlayingBar', 20000);
  await s.page.waitForFunction(() => { const a = document.querySelector('audio'); return a && a.currentTime > 0.3; }, null, { timeout: 20000, polling: 250 }).catch(() => {});
}

// ------------------------------------------------------------------ scenarios
//
// Each scenario: { name, auth (default true), playback (bool), touches(ids) -> item ids whose
// user data is restored afterwards, viewports (optional whitelist) + skipReason, run(s) }.
// `s` = { page, ctx, vp, vpName, ids }. run() leaves the page in the state to capture.

/** The display-preferences route needs ?userId=; reach it the way a user does, via the preferences menu. */
async function openDisplaySettings(s) {
  await goto(s, '/mypreferencesmenu', '.lnkDisplayPreferences');
  await clickVisible(s.page, '.lnkDisplayPreferences');
  await s.page.waitForURL(/mypreferencesdisplay/, { timeout: 10000 });
  await visible(s.page, 'form', 20000);
}

/** Library route. The legacy app (TV layout) has no boxsets/playlists/homevideos routes and opens them as folder lists. */
const LEGACY_LIST_LIBRARIES = new Set(['boxsets', 'playlists', 'homevideos']);
const libRoute = (s, type) => (s.vp.layout === 'tv' && LEGACY_LIST_LIBRARIES.has(type)
  ? `/list?parentId=${s.ids.views[type]}&serverId=${s.ids.serverId}`
  : `/${type}?topParentId=${s.ids.views[type]}&collectionType=${type}`);

const SCENARIOS = [
  { name: 'login-users', auth: false, async run(s) {
    await s.page.goto(`${C.JF_URL}/web/`, { waitUntil: 'domcontentloaded' });
    await visible(s.page, '#divUsers .card', 30000);
    await settle(s.page);
  } },
  { name: 'login-manual', auth: false, async run(s) {
    await s.page.goto(`${C.JF_URL}/web/`, { waitUntil: 'domcontentloaded' });
    await visible(s.page, '#divUsers .card', 30000);
    await clickVisible(s.page, '.btnManual');
    await visible(s.page, '#txtManualName');
    await s.page.locator('#txtManualName >> visible=true').first().fill(ADMIN.name);
    await blur(s.page);
    await settle(s.page);
  } },
  { name: 'home', async run(s) {
    await goto(s, '/home', '.homeSectionsContainer .card, .section0 .card', { timeout: 30000 });
    await settle(s.page);
  } },
  { name: 'home-scrolled', async run(s) {
    await goto(s, '/home', '.homeSectionsContainer .card, .section0 .card', { timeout: 30000 });
    await settle(s.page, 300);
    await s.page.evaluate(() => {
      const dy = Math.round(innerHeight * 1.5);
      const before = scrollY;
      window.scrollBy(0, dy);
      if (scrollY === before) {
        const sc = [...document.querySelectorAll('.page:not(.hide) .scrollY, .mainAnimatedPage:not(.hide), .page:not(.hide)')].find((e) => e.scrollHeight > e.clientHeight + 10);
        if (sc) sc.scrollTop += dy;
      }
    });
    await settle(s.page);
  } },
  { name: 'movies-library', async run(s) {
    await goto(s, libRoute(s, 'movies'), '.card');
    await settle(s.page);
  } },
  { name: 'movies-library-list', async run(s) {
    await goto(s, libRoute(s, 'movies'), '.card');
    if (!(await isVisible(s.page, 'button[title="View settings"]'))) skip('no "View settings" button in this layout');
    await s.page.locator('button[title="View settings"]').first().click();
    await s.page.getByRole('menuitem', { name: 'List View' }).click();
    await visible(s.page, '.listItem, .MuiList-root .MuiListItem-root, [class*="listItem"]', 10000).catch(() => {});
    await s.page.keyboard.press('Escape').catch(() => {});
    await settle(s.page);
  },
  async cleanup(s) {
    // Restore grid view so later scenarios see the default.
    if (await isVisible(s.page, 'button[title="View settings"]')) {
      await s.page.locator('button[title="View settings"]').first().click().catch(() => {});
      await s.page.getByRole('menuitem', { name: 'Grid View' }).click({ timeout: 3000 }).catch(() => {});
    }
  } },
  { name: 'movie-detail', async run(s) {
    await goto(s, `/details?id=${s.ids.detailMovie}`, '.btnPlay');
    await settle(s.page);
  } },
  { name: 'movie-detail-scrolled', async run(s) {
    await goto(s, `/details?id=${s.ids.detailMovie}`, '.btnPlay');
    await settle(s.page, 300);
    const found = await s.page.evaluate(() => {
      const el = document.querySelector('#castCollapsible:not(.hide), .peopleSection, #castContent');
      if (!el) return false;
      el.scrollIntoView({ block: 'start' });
      window.scrollBy(0, -80);
      return true;
    });
    if (!found) await s.page.evaluate(() => window.scrollBy(0, innerHeight));
    await settle(s.page);
  } },
  { name: 'series-detail', async run(s) {
    await goto(s, `/details?id=${s.ids.series}`, '.btnPlay');
    await settle(s.page);
  } },
  { name: 'season-episodes', async run(s) {
    await goto(s, `/details?id=${s.ids.season1}`, '.listItem, .card');
    await settle(s.page);
  } },
  { name: 'episode-detail', async run(s) {
    await goto(s, `/details?id=${s.ids.episodeResume}`, '.btnPlay');
    await settle(s.page);
  } },
  { name: 'collections', async run(s) {
    await goto(s, libRoute(s, 'boxsets'), '.card');
    await settle(s.page);
  } },
  { name: 'music-album', async run(s) {
    await goto(s, `/details?id=${s.ids.album}`, '.listItem, .btnPlay');
    await settle(s.page);
  } },
  { name: 'music-artist', async run(s) {
    await goto(s, `/details?id=${s.ids.artist}`, '.card, .btnPlay');
    await settle(s.page);
  } },
  { name: 'now-playing-bar', playback: true, touches: (ids) => ids.albumTracks,
    viewports: ['desktop', 'mobile', 'tablet'], skipReason: 'the TV layout has no now-playing bar', async run(s) {
    await startAudio(s, s.ids.album);
    await s.page.waitForTimeout(1500);
    await settle(s.page, 800);
  } },
  { name: 'lyrics', playback: true, touches: (ids) => ids.albumTracks, async run(s) {
    if (!s.ids.lyricsTrack) skip('lyrics track not found in library');
    await startAudio(s, s.ids.lyricsTrack);
    await goto(s, '/lyrics', null);
    await visible(s.page, '.lyricsLine, .lyricPage .lyricsContainer, #lyricPage', 15000);
    // Let a few synced lines pass so the highlighted line is mid-list.
    await s.page.waitForFunction(() => { const a = document.querySelector('audio'); return a && a.currentTime > 18; }, null, { timeout: 30000, polling: 500 }).catch(() => {});
    await settle(s.page, 600);
  } },
  { name: 'queue', playback: true, touches: (ids) => ids.albumTracks, async run(s) {
    await startAudio(s, s.ids.album);
    await goto(s, '/queue', null);
    await visible(s.page, '#nowPlayingPage, .nowPlayingPage, .remoteControlContent, .playlist .listItem', 15000);
    await settle(s.page, 800);
  } },
  { name: 'livetv-programs', async run(s) {
    await goto(s, '/livetv?collectionType=livetv&tab=0', '.card');
    await settle(s.page);
  } },
  // The guide's long titles end in an ellipsis through a scroll-driven
  // animation, which Playwright's 'disabled' screenshot mode would cancel.
  { name: 'livetv-guide', animations: 'allow', async run(s) {
    await goto(s, '/livetv?collectionType=livetv&tab=1', '.programCell, .guide-channelHeaderCell, .channelHeaderCell', { timeout: 30000 });
    await settle(s.page);
  } },
  { name: 'livetv-guide-scrolled', animations: 'allow', async run(s) {
    // Scrolled on by a few minutes, so the programmes airing now began before
    // the visible start: Jellyfin slides their names to the visible edge and
    // shows a caret, whatever the time of the capture.
    await goto(s, '/livetv?collectionType=livetv&tab=1', '.programCell, .guide-channelHeaderCell, .channelHeaderCell', { timeout: 30000 });
    await settle(s.page, 300);
    const scrolled = await s.page.evaluate(() => {
      const grid = [...document.querySelectorAll('.programGrid')].find((g) => g.getBoundingClientRect().width > 0);
      if (!grid) return false;
      grid.scrollLeft += grid.scrollWidth / 192; // 7.5 minutes: the grid spans 24 hours
      return true;
    });
    if (!scrolled) skip('no guide grid to scroll');
    await settle(s.page);
  } },
  { name: 'livetv-channels', async run(s) {
    await goto(s, '/livetv?collectionType=livetv&tab=2', '.card');
    await settle(s.page);
  } },
  { name: 'livetv-recordings', async run(s) {
    await goto(s, '/livetv?collectionType=livetv&tab=3', null);
    await s.page.waitForTimeout(1500);
    await settle(s.page);
  } },
  { name: 'search', async run(s) {
    await goto(s, '/search', '#searchTextInput');
    await s.page.locator('#searchTextInput >> visible=true').first().fill('harbor');
    await visible(s.page, '.searchResults .card, .card', 15000);
    await blur(s.page);
    await settle(s.page);
  } },
  { name: 'favorites', async run(s) {
    await goto(s, '/home?tab=1', '.card', { timeout: 20000 });
    await settle(s.page);
  } },
  { name: 'playlists', async run(s) {
    await goto(s, libRoute(s, 'playlists'), '.card');
    await settle(s.page);
  } },
  { name: 'user-menu', viewports: ['desktop', 'mobile', 'tablet'],
    skipReason: 'the TV layout\'s user button opens the Settings page (see settings-home)', async run(s) {
    await goto(s, '/home', '.card');
    await settle(s.page, 300);
    const btn = 'button[aria-label="User Menu"], button[title="User Menu"], .headerUserButton';
    if (!(await isVisible(s.page, btn))) skip('no user menu button in this layout');
    await clickVisible(s.page, btn);
    await visible(s.page, '[role="menu"], .MuiMenu-paper, .actionSheet', 8000);
    await settle(s.page, 600);
  } },
  { name: 'drawer', async run(s) {
    await goto(s, '/home', '.card');
    await settle(s.page, 300);
    const btn = 'button[aria-label="Open Menu"], button[title="Open Menu"], .mainDrawerButton';
    if (!(await isVisible(s.page, btn))) {
      skip(s.vp.layout === 'tv' ? 'the TV layout has no navigation drawer' : 'no navigation drawer toggle at this viewport (navigation is inline in the app bar)');
    }
    await clickVisible(s.page, btn);
    await visible(s.page, '.MuiDrawer-paper, .mainDrawer.drawer-open, .mainDrawer', 8000);
    await settle(s.page, 600);
  } },
  { name: 'settings-home', async run(s) {
    await goto(s, '/mypreferencesmenu', '.listItem, a[href*="mypreferences"]');
    await settle(s.page);
  } },
  { name: 'settings-display', async run(s) {
    await openDisplaySettings(s);
    await settle(s.page);
  } },
  { name: 'dashboard', async run(s) {
    await goto(s, '/dashboard', 'main, .content-primary, .dashboardSection', { timeout: 20000 });
    await settle(s.page, 1500);
  } },
  { name: 'dashboard-users', async run(s) {
    await goto(s, '/dashboard/users', '.card, .MuiCard-root, a[href*="users/"]', { timeout: 20000 });
    await settle(s.page);
  } },
  { name: 'dialog-context-menu', async run(s) {
    await goto(s, `/details?id=${s.ids.detailMovie}`, '.btnMoreCommands');
    await settle(s.page, 300);
    await clickVisible(s.page, '.btnMoreCommands');
    await visible(s.page, '.actionSheet, [role="menu"]', 8000);
    await settle(s.page, 600);
  } },
  { name: 'dialog-filter', async run(s) {
    await goto(s, libRoute(s, 'movies'), '.card');
    if (!(await isVisible(s.page, 'button[title="Filter"]'))) skip('no Filter button in this layout');
    await s.page.locator('button[title="Filter"]').first().click();
    await visible(s.page, '.MuiPopover-paper, [role="dialog"], .filterDialog, .dialogContainer .dialog', 8000);
    await settle(s.page, 600);
  } },
  { name: 'dialog-sort', async run(s) {
    await goto(s, libRoute(s, 'movies'), '.card');
    if (!(await isVisible(s.page, 'button[title="Sort"]'))) skip('no Sort button in this layout');
    await s.page.locator('button[title="Sort"]').first().click();
    await visible(s.page, '.MuiPopover-paper, [role="dialog"], .sortDialog, .dialogContainer .dialog', 8000);
    await settle(s.page, 600);
  } },
  { name: 'video-osd', playback: true, touches: (ids) => [ids.osdMovie], async run(s) {
    await startVideoFromDetails(s, s.ids.osdMovie);
    await s.page.waitForTimeout(1500);
    await pauseVideo(s.page);
    if (!(await ensureOsd(s.page))) throw new Error('video OSD did not become visible');
    await s.page.waitForTimeout(500);
  } },
  { name: 'video-osd-settings', playback: true, touches: (ids) => [ids.osdMovie], async run(s) {
    await startVideoFromDetails(s, s.ids.osdMovie);
    await pauseVideo(s.page);
    await ensureOsd(s.page);
    await clickVisible(s.page, '.btnVideoOsdSettings');
    await visible(s.page, '.actionSheet', 8000);
    await s.page.waitForTimeout(600);
  } },
  { name: 'video-osd-subtitles', playback: true, touches: (ids) => [ids.osdMovie], async run(s) {
    await startVideoFromDetails(s, s.ids.osdMovie);
    await pauseVideo(s.page);
    await ensureOsd(s.page);
    if (!(await isVisible(s.page, '.btnSubtitles'))) skip('subtitle button not shown');
    await clickVisible(s.page, '.btnSubtitles');
    await visible(s.page, '.actionSheet', 8000);
    await s.page.waitForTimeout(600);
  } },
  { name: 'video-volume-osd', playback: true, touches: (ids) => [ids.osdMovie], async run(s) {
    await startVideoFromDetails(s, s.ids.osdMovie);
    // Let the OSD auto-hide, then change volume from the keyboard to raise the volume popup.
    await s.page.mouse.move(1, 1);
    await s.page.waitForFunction(() => {
      const b = document.querySelector('.videoOsdBottom');
      return !b || b.classList.contains('videoOsdBottom-hidden') || b.classList.contains('hide');
    }, null, { timeout: 12000 }).catch(() => {});
    await s.page.keyboard.press('ArrowDown');
    await s.page.waitForTimeout(200);
    await s.page.keyboard.press('ArrowDown');
    // The popup is a body-level .iconOsd.volumeOsd that fades in, then hides itself after ~3 s.
    await s.page.waitForFunction(() => {
      const o = document.querySelector('.volumeOsd');
      return o && !o.classList.contains('hide') && !o.classList.contains('iconOsd-hidden') && getComputedStyle(o).opacity === '1';
    }, null, { timeout: 4000, polling: 50 }).catch(() => skip(s.vp.isMobile
      ? 'volume popup did not appear (the web player does not expose volume control on mobile user agents)'
      : 'volume popup did not appear'));
  } },
  { name: 'up-next', playback: true, touches: (ids) => [ids.upNextEpisode, ids.upNextFollowing], async run(s) {
    await startVideoFromDetails(s, s.ids.upNextEpisode);
    await s.page.evaluate(() => { const v = document.querySelector('video'); v.currentTime = Math.max(0, v.duration - 50); });
    await visible(s.page, '.upNextDialog:not(.hide), .upNextContainer', 30000).catch(() => skip('Up Next dialog did not appear within 30 s'));
    await s.page.waitForTimeout(800);
  } },
  { name: 'book-reader', playback: true, touches: (ids) => [ids.epub], async run(s) {
    if (!s.ids.epub) skip('EPUB not found in library');
    await goto(s, `/details?id=${s.ids.epub}`, '.btnPlay, .btnReadBook');
    await settle(s.page, 300);
    await clickVisible(s.page, '.btnPlay, .btnReadBook');
    await visible(s.page, '#bookPlayer, .bookPlayerContainer, #dialogToc, .epub-container', 20000);
    await s.page.waitForTimeout(2500);
  } },
  { name: 'comic-reader', playback: true, touches: (ids) => [ids.cbz], async run(s) {
    if (!s.ids.cbz) skip('CBZ not found in library');
    await goto(s, `/details?id=${s.ids.cbz}`, '.btnPlay, .btnReadBook');
    await settle(s.page, 300);
    await clickVisible(s.page, '.btnPlay, .btnReadBook');
    await visible(s.page, '#comicsPlayer, .comicsPlayerContainer, .slideshowSwiperContainer, .swiper-slide img', 20000);
    await s.page.waitForTimeout(2500);
  } },
  { name: 'photo-slideshow', async run(s) {
    await goto(s, libRoute(s, 'homevideos'), '.card');
    await settle(s.page, 300);
    // The card overlay carries data-action="play" (opens the slideshow); on touch layouts it is not hit-testable, so
    // dispatch the click to it directly (Jellyfin's delegated itemShortcuts handler opens the slideshow).
    const clicked = await s.page.evaluate(() => {
      const el = document.querySelector('.card .cardOverlayContainer[data-action="play"], .card [data-action="play"]');
      if (!el) return false;
      el.click();
      return true;
    });
    const playAll = s.page.getByRole('button', { name: 'Play All' }).first();
    if (clicked) {
      // Slideshow opened from the card overlay.
    } else if (s.vp.layout === 'tv' && await playAll.isVisible().catch(() => false)) {
      // TV layout: photo cards are plain buttons; the folder list's Play All starts the slideshow.
      await playAll.click();
    } else {
      // Touch layout: the card is a plain link to the photo's details page; start the slideshow from there.
      await clickVisible(s.page, '.card a[href*="details"]');
      await visible(s.page, '.btnPlay', 15000);
      await clickVisible(s.page, '.btnPlay');
    }
    await visible(s.page, '.slideshowContainer, .slideshowSwiperContainer, .swiper-slide', 15000);
    await s.page.waitForFunction(() => [...document.querySelectorAll('.swiper-slide-active img, .slideshowContainer img')].some((i) => i.complete && i.naturalWidth > 0), null, { timeout: 10000 }).catch(() => {});
    await s.page.waitForTimeout(1200);
  } },
  { name: 'toast', async run(s) {
    await openDisplaySettings(s);
    await settle(s.page, 300);
    await clickVisible(s.page, 'form button[type="submit"], .btnSave');
    await visible(s.page, '.toast, .toastContainer .toast, .MuiSnackbar-root', 8000);
    await s.page.waitForTimeout(350);
  } },
  { name: 'quick-connect', async run(s) {
    await goto(s, '/quickconnect', 'form, input, .content-primary', { timeout: 15000 });
    await settle(s.page);
  } },
];

// ------------------------------------------------------------------ runner

async function realLogin(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await ctx.newPage();
  await page.goto(`${C.JF_URL}/web/`, { waitUntil: 'domcontentloaded' });
  await visible(page, '#divUsers .card, .btnManual', 30000);
  await clickVisible(page, '.btnManual');
  await page.locator('#txtManualName >> visible=true').first().fill(ADMIN.name);
  await page.locator('#txtManualPassword >> visible=true').first().fill(ADMIN.password);
  await page.locator('.manualLoginForm button[type="submit"] >> visible=true').first().click();
  await page.waitForFunction(() => {
    try { return JSON.parse(localStorage.getItem('jellyfin_credentials')).Servers.some((s) => s.AccessToken && s.UserId); } catch { return false; }
  }, null, { timeout: 30000 });
  await page.waitForURL(/#\/home/, { timeout: 30000 }).catch(() => {});
  const state = await ctx.storageState(); // kept in memory only (contains an access token)
  await ctx.close();
  return state;
}

function loadManifest(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

async function main() {
  if (has('--list')) { console.log(SCENARIOS.map((s) => s.name).join('\n')); return; }
  if (!OUT) throw new Error('usage: node capture.js --out <dir> [--css <file>|--no-css] [--only a,b] [--viewports desktop,mobile,tablet,tv]');
  for (const v of VP_NAMES) if (!VIEWPORTS[v]) throw new Error(`unknown viewport "${v}" (known: ${Object.keys(VIEWPORTS).join(', ')})`);
  if (ONLY) for (const n of ONLY) if (!SCENARIOS.find((s) => s.name === n)) throw new Error(`unknown scenario "${n}" (see --list)`);
  fs.mkdirSync(OUT, { recursive: true });

  await apiSignIn();
  const info = await api.get('/System/Info');
  let cssMode = 'unchanged';
  if (CSS_FILE) {
    await setCustomCss(fs.readFileSync(CSS_FILE, 'utf8'));
    cssMode = 'file';
  } else if (NO_CSS) {
    await setCustomCss('');
    cssMode = 'none';
  }
  const currentCss = (await api.get('/Branding/Configuration')).CustomCss || '';
  const cssSha = crypto.createHash('sha256').update(currentCss).digest('hex');
  C.log(`custom css: ${cssMode}${CSS_FILE ? ` (${CSS_FILE})` : ''}, ${currentCss.length} bytes, sha256 ${cssSha.slice(0, 12)}`);

  const ids = await lookupIds();
  const { chromium } = C.requirePlaywright();
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const authState = await realLogin(browser);
  C.log('signed in through the login form');

  const manifestFile = path.join(OUT, 'manifest.json');
  const manifest = loadManifest(manifestFile) || { results: [] };
  const results = [];
  const scenarios = SCENARIOS.filter((sc) => !ONLY || ONLY.includes(sc.name));

  try {
    for (const vpName of VP_NAMES) {
      const vp = VIEWPORTS[vpName];
      const { layout, ...ctxOpts } = vp;
      const contexts = {};
      const getCtx = async (auth) => {
        const key = auth ? 'auth' : 'anon';
        if (contexts[key]) return contexts[key];
        const ctx = await browser.newContext({ ...ctxOpts, colorScheme: 'dark', storageState: auth ? authState : undefined });
        await ctx.addInitScript((l) => {
          try { if (l) localStorage.setItem('layout', l); else localStorage.removeItem('layout'); } catch { /* ignore */ }
          // Hide the blinking text caret so screenshots are stable.
          document.addEventListener('DOMContentLoaded', () => {
            const st = document.createElement('style');
            st.setAttribute('data-harness', 'caret');
            st.textContent = '*, *::before, *::after { caret-color: transparent !important; }';
            document.head.appendChild(st);
          });
        }, layout || null);
        contexts[key] = ctx;
        return ctx;
      };

      for (const sc of scenarios) {
        const t0 = Date.now();
        const file = `${sc.name}-${vpName}.png`;
        const entry = { scenario: sc.name, viewport: vpName, file, url: null, status: 'ok', reason: null, consoleErrors: [], ms: 0 };
        if (sc.viewports && !sc.viewports.includes(vpName)) {
          entry.status = 'skipped';
          entry.reason = sc.skipReason || `not applicable at the ${vpName} viewport`;
          entry.file = null;
          results.push(entry);
          C.log(`skipped ${sc.name}-${vpName}  (${entry.reason})`);
          continue;
        }
        const ctx = await getCtx(sc.auth !== false);
        const page = await ctx.newPage();
        page.on('console', (m) => { if (m.type() === 'error') entry.consoleErrors.push(redact(m.text()).slice(0, 300)); });
        page.on('pageerror', (e) => entry.consoleErrors.push(`pageerror: ${redact(String(e.message || e)).slice(0, 300)}`));
        const s = { page, ctx, vp, vpName, ids };
        const snap = sc.playback && sc.touches ? await snapshotUserData(sc.touches(ids)) : null;
        try {
          await sc.run(s);
          entry.url = page.url();
          // A click or tap leaves the pointer over whatever renders there next, which
          // would capture a stray hover state. Outside the video player (where the
          // pointer keeps the controls showing) park it in the top-right corner.
          if (!/#\/video/.test(entry.url)) {
            const size = page.viewportSize();
            await page.mouse.move(size.width - 1, 1);
          }
          // Playwright's 'disabled' cancels animations tied to scrolling too, so a
          // scenario that relies on one keeps it running.
          await page.screenshot({ path: path.join(OUT, file), animations: sc.animations || 'disabled', caret: 'hide' });
        } catch (e) {
          entry.url = page.url();
          if (e instanceof Skip) {
            entry.status = 'skipped';
            entry.reason = e.message;
          } else {
            entry.status = 'failed';
            entry.reason = e.message.split('\n')[0].slice(0, 300);
            await page.screenshot({ path: path.join(OUT, `_failed-${file}`) }).catch(() => {});
          }
          entry.file = null;
        } finally {
          if (sc.cleanup) await sc.cleanup(s).catch(() => {});
          if (sc.playback) await stopAllPlayback().catch(() => {});
          await page.close().catch(() => {});
          if (snap) await restoreUserData(snap).catch((e) => C.log(`  warn: user data restore failed: ${e.message}`));
        }
        entry.ms = Date.now() - t0;
        results.push(entry);
        C.log(`${entry.status.padEnd(7)} ${sc.name}-${vpName}${entry.reason ? `  (${entry.reason})` : ''}${entry.consoleErrors.length ? `  [${entry.consoleErrors.length} console error(s)]` : ''}`);
      }
      for (const ctx of Object.values(contexts)) await ctx.close();
    }
  } finally {
    await browser.close();
  }

  // Merge with an existing manifest (replace same scenario+viewport).
  const keyOf = (r) => `${r.scenario}@${r.viewport}`;
  const merged = new Map((manifest.results || []).map((r) => [keyOf(r), r]));
  for (const r of results) merged.set(keyOf(r), r);
  const out = {
    generatedAt: new Date().toISOString(),
    server: C.JF_URL,
    jellyfinVersion: info.Version,
    customCss: { mode: cssMode, file: CSS_FILE ? cssLabel(CSS_FILE) : null, bytes: currentCss.length, sha256: cssSha },
    viewports: Object.fromEntries(Object.entries(VIEWPORTS).map(([k, v]) => [k, { ...v.viewport, deviceScaleFactor: v.deviceScaleFactor, isMobile: !!v.isMobile, layout: v.layout || 'default (modern)' }])),
    results: [...merged.values()].sort((a, b) => keyOf(a).localeCompare(keyOf(b))),
  };
  fs.writeFileSync(manifestFile, `${JSON.stringify(out, null, 2)}\n`);
  const ok = results.filter((r) => r.status === 'ok').length;
  const skipped = results.filter((r) => r.status === 'skipped').length;
  const failed = results.filter((r) => r.status === 'failed').length;
  C.log(`captured ${ok}, skipped ${skipped}, failed ${failed} -> ${OUT}`);
  if (failed) process.exitCode = 2;
}

main().catch((e) => {
  console.error(`capture: ${e.message}`);
  process.exit(1);
});
