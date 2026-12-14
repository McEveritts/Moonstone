# Moonstone Jellyfin visual-test harness

A reproducible, **disposable, loopback-only** Jellyfin 12.4 instance with a generated,
copyright-free library, plus a Playwright runner that screenshots the real Jellyfin web
client in 44 UI states (home, libraries, details, music, Live TV guide, readers, dialogs,
video OSD …). It is used to test the Moonstone Custom CSS theme against stock Jellyfin.

Everything here is fictional and generated: titles, people, posters (flat geometric SVG art
rendered by Chromium), videos (still frames at 2 fps + silent AAC), tones, lyrics, books,
photos, channels and guide data. Nothing is downloaded, and every remote metadata/image
fetcher is disabled.

## Requirements

- Debian/Ubuntu with the Jellyfin packages installed: `jellyfin-server` 12.x, `jellyfin-web`,
  `jellyfin-ffmpeg` (the system service does **not** need to run; the harness never touches
  it or `/etc/jellyfin`, `/var/lib/jellyfin`, `/var/cache/jellyfin`).
- Node.js 20 or newer (built and tested on 22).
- Playwright 1.59.x with Chromium: the repo's own dev dependency is used (`npm ci && npx playwright
  install chromium` in the repo root), or a `node_modules` directory named by `MOONSTONE_NODE_MODULES`.
- `curl` and `ss` (iproute2) for `start-server.sh`.
- ~0.5 GB disk for media.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `MOONSTONE_HARNESS_DIR` | `<repo>/.harness` (git-ignored) | All instance state: `media/`, `config/`, `data/`, `cache/`, `log/`, `run/`, `assets/`, `build/`, `recordings/`, `credentials.json` |
| `MOONSTONE_JF_PORT` | `18096` | Jellyfin HTTP port (bound to 127.0.0.1 only) |
| `MOONSTONE_STATIC_PORT` | `18097` | Live TV static/stream server port (127.0.0.1 only) |
| `MOONSTONE_FFMPEG` | `/usr/lib/jellyfin-ffmpeg/ffmpeg` | ffmpeg used for generation, streaming and by Jellyfin |
| `MOONSTONE_NODE_MODULES` | unset: the repo's `node_modules` | Where `playwright` is loaded from |
| `JELLYFIN_BIN` | `/usr/lib/jellyfin/bin/jellyfin` | Jellyfin server binary |
| `JELLYFIN_WEB_DIR` | `/usr/share/jellyfin/web` | jellyfin-web files |
| `JELLYFIN_JEMALLOC` | `/usr/lib/jellyfin/libjemalloc.so` | `LD_PRELOAD`ed if present |

## End-to-end

```bash
cd tools/harness
node generate-library.js            # ~35 s first time; re-runs skip existing files (--force to rebuild)
./start-server.sh                   # writes config/network.xml, starts static server + Jellyfin, verifies the bind
node provision.js                   # wizard, users, libraries, Live TV, scan, collections, playlists, user data
node capture.js --out ../../evidence/stock --no-css                       # desktop + mobile
node capture.js --out ../../evidence/stock --no-css --viewports tv --only home,video-osd
node capture.js --out ../../evidence/moonstone --css ../../moonstone.css  # theme under test
./stop-server.sh
```

Every step is idempotent: run `provision.js` again after a restart, or `capture.js` as often as you like.

## Files

| File | Purpose |
| --- | --- |
| `generate-library.js` | Renders art and builds movies, shows, music, books (EPUB + CBZ), photos and Live TV clips |
| `start-server.sh` / `stop-server.sh` | Start/stop the private Jellyfin instance and the static server (PID files in `run/`) |
| `static-server.js` | 127.0.0.1-only server for the M3U playlist, XMLTV guide (generated per request for now-2h…now+24h), logos, programme art and endless MPEG-TS channel streams (at most four at once) |
| `provision.js` | Configures the instance over the HTTP API (endpoints taken from the server's own `/api-docs/openapi.json`) |
| `capture.js` | Playwright screenshot runner; writes `<scenario>-<viewport>.png` and `manifest.json` |
| `lib/catalog.js` | The fictional catalogue (titles, cast, channels, programmes, users, seeded user state) |
| `lib/art.js` | Flat geometric artwork templates + Chromium renderer |
| `lib/livetv.js` | M3U and XMLTV builders |
| `lib/zip.js` | Dependency-free ZIP writer for EPUB/CBZ |
| `lib/common.js` | Paths, ports, env overrides, Jellyfin API client |

## Network safety

`start-server.sh` rewrites `config/network.xml` on every start: HTTP only on
`127.0.0.1:${MOONSTONE_JF_PORT}`, no HTTPS, IPv6 off, UPnP off, auto-discovery (UDP 7359) off,
remote access off. After start it checks the Jellyfin process's listeners with `ss` and stops the
server if anything listens beyond `127.0.0.1`. The static server binds `127.0.0.1` only. The
instance is meant to be thrown away: `./stop-server.sh && rm -rf "$MOONSTONE_HARNESS_DIR"`.

Local users: `start-server.sh` runs with `umask 077` and makes `$MOONSTONE_HARNESS_DIR` mode 0700,
so other accounts on the machine can't read the database (password hashes, API tokens). The
HTTP port is still open to every local account, and a brand-new instance shows Jellyfin's
startup wizard until `provision.js` completes it, so run `provision.js` straight after the
first start on a shared machine. If startup fails, `start-server.sh` stops whatever it started.
`stop-server.sh` signals a daemon's whole process group, and only when the pid in its pid file
still runs the harness command, so a stale pid file never stops an unrelated process.

Outbound traffic: a brand-new instance starts with Jellyfin's default plugin repository and may
fetch its manifest once before `provision.js` clears `PluginRepositories` and disables every
remote metadata and image fetcher. After provisioning the instance makes no outbound requests
of its own. Block egress for the Jellyfin process if you need a strictly offline first start.

## Credentials

`provision.js` generates random passwords (`crypto.randomBytes`) for the admin **Moonstone** and
the users **Alex** and **Sam** and stores them only in `$MOONSTONE_HARNESS_DIR/credentials.json`
(mode 0600). Nothing prints passwords or tokens. `capture.js` keeps the browser's signed-in
storage state in memory only.

## Library

- **Movies (12)** with `movie.nfo` (plot, tagline, rating, MPAA, genres, studio, director, writer,
  4-6 actors), `poster.jpg`, `fanart.jpg`, and `logo.png` for half of them. H.264 yuv420p 1080p at
  2 fps, 6-10 named chapters, 85-160 min. *The Quiet Harbor* has English + Spanish audio and
  subtitles; four more have English SRTs; *Glass Orchard* has 1080p + 720p versions.
- **Shows (3)**: *Harborlight* (2 seasons, 6 + 5 episodes), *The Cartographers*, *Kepler Night
  Shift* (5 each), with `tvshow.nfo`, `season.nfo`, season posters, episode NFOs and thumbs.
- **Music**: two albums (5 MP3 chord-tone tracks each, full ID3 tags, `folder.jpg`, artist art and
  `artist.nfo`); *Harbor Lights* has a 16-line synced `.lrc`.
- **Books**: an EPUB 3 (cover, nav, 3 chapters) and an 8-page CBZ with `ComicInfo.xml`.
- **Photos**: 8 generated landscapes (`homevideos` library).
- **Live TV**: 8 M3U channels (logos, numbers 101-108) with an XMLTV guide (news, series,
  sports, kids, movie categories, episode numbers, programme images). Provision records the
  programme airing now and schedules one future sports programme, so Recordings/Schedule are populated.
- **Cast headshots** are seeded into `data/metadata/People/<initial>/<name>/folder.jpg` and picked
  up by the *Refresh People* task.
- **Admin state**: resume points (two movies at 35 % / 70 %, one episode at 50 %), played items
  (so Next Up appears), 4 favourites (2 movies, a series, an album), the *Moonstone Picks*
  playlist and *The Coastal Trilogy* collection.

## capture.js

```
node capture.js --out <dir> [--css <file> | --no-css] [--only a,b] [--viewports desktop,mobile,tablet,tv] [--settle ms] [--list]
```

| Viewport | Size | Notes |
| --- | --- | --- |
| `desktop` | 1920×1080 @1x | default layout ("modern") |
| `mobile` | 390×844 @2x | `isMobile`, `hasTouch`, Android Chrome UA |
| `tablet` | 1180×820 @1x | |
| `tv` | 1920×1080 @1x | `localStorage.layout = "tv"` |

`--css` sets Branding → Custom CSS through `POST /System/Configuration/Branding` before capturing;
`--no-css` clears it; with neither the current value is kept (its SHA-256 is in the manifest).
Each scenario opens a fresh page, waits for network quiet, fonts, visible images, lazy card
backgrounds and spinners, then a settle delay; the text caret is hidden. Playback scenarios stop
playback through `POST /Sessions/{id}/Playing/Stop` and restore the touched items' user data,
so screenshots do not drift between runs. A scenario that cannot exist at a viewport is recorded
as `skipped` with a reason; errors are `failed` and leave a `_failed-*.png` for inspection.
`manifest.json` lists scenario, viewport, file, final URL, status/reason and console errors, and is
merged across runs that share an output folder.

Run `node capture.js --list` for the scenario names.

## Jellyfin 12.4 web notes (verified against the bundle and live DOM)

- Layout is stored in `localStorage["layout"]`; values `auto | desktop | desktop-legacy | modern |
  mobile | mobile-legacy | tv`. Default (no value, non-native shell) is `modern` (the React/MUI app),
  which chooses desktop or mobile from the user agent. `tv`, `*-legacy` use the legacy app.
- Hash routes: `#/home` (`?tab=1` favourites), `#/details?id=`, `#/movies|tv|music|books|homevideos|boxsets|playlists?topParentId=<viewId>&collectionType=…`,
  `#/livetv?collectionType=livetv&tab=0..5` (programs, guide, channels, recordings, schedule, series),
  `#/search`, `#/lyrics`, `#/queue`, `#/video`, `#/mypreferencesmenu`, `#/quickconnect`, `#/dashboard`, `#/dashboard/users`.
  `#/mypreferencesdisplay` needs `?userId=` (the harness clicks `.lnkDisplayPreferences` instead).
- React library toolbar buttons are found by `title`: `Filter`, `Sort`, `View settings`
  (menu items `Grid View` / `List View`). App-bar buttons: `aria-label="User Menu"`, `"Open Menu"`
  (drawer toggle, only at narrow widths).
- MUI menus/popovers are pre-rendered hidden in the DOM; always match with `>> visible=true`.
- Lazy card images keep `.lazy` after loading; unloaded ones still carry `data-src`.
- Video OSD: `.videoOsdBottom` (hidden state `.videoOsdBottom-hidden`), `.btnPause`,
  `.btnVideoOsdSettings`, `.btnSubtitles`; it stays up while paused and the pointer has moved.
  The volume popup is a body-level `.iconOsd.volumeOsd` raised by ArrowUp/ArrowDown on `#/video`
  (not available on mobile user agents). Up Next is `.upNextDialog` near the end of an episode.
- Photo cards in the React view carry `data-action="play"` on `.cardOverlayContainer` (slideshow);
  on touch layouts the card is a link to the photo's details page, whose Play button starts it.
