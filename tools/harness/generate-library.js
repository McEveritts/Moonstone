#!/usr/bin/env node
'use strict';
/**
 * generate-library.js - builds the fictional, copyright-free media library.
 *
 *   node generate-library.js [--force] [--jobs N] [--only art,movies,shows,music,books,photos,livetv]
 *
 * Output (under $MOONSTONE_HARNESS_DIR, default <repo>/.harness):
 *   media/movies  media/shows  media/music  media/books  media/photos   Jellyfin libraries
 *   media/livetv  (logos, programme art, looping MPEG-TS clips)        served by static-server.js
 *   assets/users  assets/people                                         avatars / cast headshots used by provision.js
 *   build/        intermediate video segments and silent audio (cache)
 *
 * Existing files are kept unless --force is given, so re-runs are cheap.
 * Videos are still images encoded at 2 fps (H.264 yuv420p, -tune stillimage,
 * 10 s GOP): a 10 s segment is encoded once per image and then concatenated
 * with stream copy to the full runtime, so a 2h40m movie takes seconds.
 */
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');
const C = require('./lib/common');
const K = require('./lib/catalog');
const { T, ArtRenderer } = require('./lib/art');
const { buildZip } = require('./lib/zip');
const { programTitles } = require('./lib/livetv');

const args = process.argv.slice(2);
const FORCE = args.includes('--force');
const JOBS = Number(argValue('--jobs') || 6);
const ONLY = (argValue('--only') || 'art,movies,shows,music,books,photos,livetv').split(',');

function argValue(name) {
  const i = args.indexOf(name);
  return i >= 0 ? args[i + 1] : null;
}

const MEDIA = C.paths.media;
const ASSETS = path.join(C.HARNESS_DIR, 'assets');
const BUILD = path.join(C.HARNESS_DIR, 'build');
const DIR = {
  movies: path.join(MEDIA, 'movies'), shows: path.join(MEDIA, 'shows'), music: path.join(MEDIA, 'music'),
  books: path.join(MEDIA, 'books'), photos: path.join(MEDIA, 'photos'), livetv: path.join(MEDIA, 'livetv'),
  users: path.join(ASSETS, 'users'), people: path.join(ASSETS, 'people'), segments: path.join(BUILD, 'segments'),
};

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const pad = (n, w = 2) => String(n).padStart(w, '0');
const need = (file) => FORCE || !fs.existsSync(file);

function writeText(file, text) {
  if (!need(file)) return;
  C.ensureDir(path.dirname(file));
  fs.writeFileSync(file, text);
}

/** Run ffmpeg; rejects with the tail of stderr on failure. */
function ffmpeg(argv) {
  return new Promise((resolve, reject) => {
    const p = spawn(C.FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...argv], { stdio: ['ignore', 'ignore', 'pipe'] });
    let err = '';
    p.stderr.on('data', (d) => { err += d; if (err.length > 8000) err = err.slice(-8000); });
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited ${code}: ${err.trim().split('\n').slice(-4).join(' | ')}`))));
  });
}

/** Simple promise pool. */
async function pool(tasks, n) {
  const queue = tasks.slice();
  const workers = Array.from({ length: Math.min(n, queue.length) }, async () => {
    for (let t = queue.shift(); t; t = queue.shift()) await t();
  });
  await Promise.all(workers);
}

// ---------------------------------------------------------------- naming

const movieDir = (m) => path.join(DIR.movies, K.fsName(`${m.title} (${m.year})`));
const movieBase = (m) => K.fsName(`${m.title} (${m.year})`);
const showDir = (s) => path.join(DIR.shows, K.fsName(`${s.title} (${s.year})`));
const seasonDir = (s, n) => path.join(showDir(s), `Season ${pad(n)}`);
const episodeBase = (s, n, e, title) => K.fsName(`${s.title} - S${pad(n)}E${pad(e)} - ${title}`);
const albumDir = (a) => path.join(DIR.music, K.fsName(a.artist), K.fsName(`${a.album} (${a.year})`));
const trackBase = (i, title) => `${pad(i + 1)} - ${K.fsName(title)}`;

// ---------------------------------------------------------------- art

function queueArt(r) {
  for (const m of K.MOVIES) {
    const d = movieDir(m);
    r.add(path.join(d, 'poster.jpg'), T.poster(m));
    r.add(path.join(d, 'fanart.jpg'), T.backdrop(m));
    if (m.logo) r.add(path.join(d, 'logo.png'), T.logo(m));
  }
  for (const s of K.SHOWS) {
    const d = showDir(s);
    r.add(path.join(d, 'poster.jpg'), T.poster(s));
    r.add(path.join(d, 'fanart.jpg'), T.backdrop(s));
    if (s.title === 'Harborlight') r.add(path.join(d, 'logo.png'), T.logo(s));
    for (const season of s.seasons) {
      r.add(path.join(seasonDir(s, season.n), 'poster.jpg'), T.poster({ ...s, label: `SEASON ${season.n}` }));
      season.episodes.forEach(([title], i) => {
        r.add(path.join(seasonDir(s, season.n), `${episodeBase(s, season.n, i + 1, title)}-thumb.jpg`),
          T.thumb({ title, motif: K.MOTIFS[(i + season.n) % K.MOTIFS.length], accent: s.accent, code: `S${pad(season.n)} · E${pad(i + 1)}` }));
      });
    }
  }
  for (const a of K.MUSIC) {
    r.add(path.join(albumDir(a), 'folder.jpg'), T.square({ title: a.album, subtitle: a.artist.toUpperCase(), motif: a.motif, accent: a.accent }));
    const artistDir = path.dirname(albumDir(a));
    r.add(path.join(artistDir, 'folder.jpg'), T.poster({ title: a.artist, year: a.genre.toUpperCase(), motif: a.motif === 'waves' ? 'rings' : 'skyline', accent: a.accent }));
    r.add(path.join(artistDir, 'fanart.jpg'), T.backdrop({ title: a.artist, motif: a.motif, accent: a.accent }));
  }
  const ep = K.BOOKS.epub;
  r.add(path.join(BUILD, 'epub-cover.jpg'), T.poster({ title: ep.title, year: ep.author.toUpperCase(), motif: ep.motif, accent: ep.accent }));
  const cb = K.BOOKS.cbz;
  r.add(path.join(BUILD, 'cbz-cover.jpg'), T.poster({ title: cb.title, year: cb.author.toUpperCase(), motif: cb.motif, accent: cb.accent }));
  for (let n = 1; n <= cb.pages; n++) {
    r.add(path.join(BUILD, 'comic', `page${pad(n)}.jpg`), T.comicPage({ title: cb.title, n, accent: cb.accent, motifs: K.MOTIFS }));
  }
  for (const [title, motif, accent] of K.PHOTOS) r.add(path.join(DIR.photos, `${K.fsName(title)}.jpg`), T.photo({ title, motif, accent }));
  for (const c of K.CHANNELS) {
    r.add(path.join(DIR.livetv, 'logos', `${c.id}.png`), T.channelLogo(c));
    r.add(path.join(BUILD, 'slates', `${c.id}.jpg`), T.slate(c));
  }
  programTitles().forEach(([title, cat], i) => {
    r.add(path.join(DIR.livetv, 'art', `${K.slug(title)}.jpg`), T.thumb({ title, motif: K.MOTIFS[i % K.MOTIFS.length], accent: Object.values(K.ACCENTS)[i % 7], code: K.CATEGORY_LABEL[cat].toUpperCase() }));
  });
  for (const u of K.USERS) r.add(path.join(DIR.users, `${u.name}.jpg`), T.avatar(u));
  K.PEOPLE.concat(K.DIRECTORS).forEach((name, i) => {
    r.add(path.join(DIR.people, `${name}.jpg`), T.person({ name, accent: Object.values(K.ACCENTS)[i % 7] }));
  });
}

// ---------------------------------------------------------------- video

const SILENCE_SECONDS = 3 * 3600;

const memo = new Map();
/** Memoise concurrent builds of the same cached intermediate. */
function once(key, fn) {
  if (!memo.has(key)) memo.set(key, fn());
  return memo.get(key);
}

function ensureSilence() {
  return once('silence', buildSilence);
}

async function buildSilence() {
  const file = path.join(BUILD, 'silence-stereo.m4a');
  if (fs.existsSync(file)) return file;
  C.ensureDir(BUILD);
  C.log('encoding 3h silent AAC stereo track (one-off)');
  await ffmpeg(['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo', '-t', String(SILENCE_SECONDS), '-c:a', 'aac', '-b:a', '64k', `${file}.tmp.m4a`]);
  fs.renameSync(`${file}.tmp.m4a`, file);
  return file;
}

/** A 10 s, 2 fps, single-GOP H.264 segment of a still image (cached). */
function ensureSegment(image, w, h) {
  return once(`seg:${image}:${w}x${h}`, () => buildSegment(image, w, h));
}

async function buildSegment(image, w, h) {
  const key = `${path.basename(path.dirname(image))}-${path.basename(image, path.extname(image))}-${w}x${h}`.replace(/[^A-Za-z0-9._-]+/g, '_');
  const file = path.join(DIR.segments, `${key}.mp4`);
  if (fs.existsSync(file) && !FORCE) return file;
  C.ensureDir(DIR.segments);
  await ffmpeg(['-loop', '1', '-framerate', '2', '-i', image, '-t', '10', '-vf', `scale=${w}:${h}:out_range=tv,format=yuv420p`, '-color_range', 'tv',
    '-c:v', 'libx264', '-preset', 'medium', '-tune', 'stillimage', '-crf', '24', '-profile:v', 'high', '-level', '4.1',
    '-g', '20', '-keyint_min', '20', '-sc_threshold', '0', '-r', '2', '-an', `${file}.tmp.mp4`]);
  fs.renameSync(`${file}.tmp.mp4`, file);
  return file;
}

const CHAPTER_NAMES = ['Opening', 'Arrival', 'First Signs', 'The Ledger', 'Crossing', 'Nightfall', 'Turning Point', 'Confrontation', 'Aftermath', 'Daybreak', 'Ending', 'End Credits'];

function chaptersMeta(title, seconds, count) {
  const r = C.rng(`chapters:${title}`);
  const marks = [0];
  for (let i = 1; i < count; i++) marks.push(Math.round((seconds * i) / count + (r() - 0.5) * (seconds / count) * 0.4));
  const names = CHAPTER_NAMES.slice(0, count - 1).concat('End Credits');
  let s = `;FFMETADATA1\ntitle=${title}\n`;
  marks.forEach((start, i) => {
    const end = i + 1 < marks.length ? marks[i + 1] : seconds;
    s += `\n[CHAPTER]\nTIMEBASE=1/1000\nSTART=${start * 1000}\nEND=${end * 1000}\ntitle=${names[i]}\n`;
  });
  return s;
}

/**
 * Build a full-length MP4 by concatenating a cached segment (stream copy)
 * plus 1-2 silent AAC tracks and optional chapters.
 */
async function buildVideo({ out, image, w, h, seconds, title, chapters = 0, audioLangs = ['eng'] }) {
  if (!need(out)) return false;
  const seg = await ensureSegment(image, w, h);
  const silence = await ensureSilence();
  C.ensureDir(path.dirname(out));
  const tmpBase = path.join(BUILD, 'tmp', K.slug(path.basename(out)));
  C.ensureDir(path.dirname(tmpBase));
  const list = `${tmpBase}.concat.txt`;
  const n = Math.ceil(seconds / 10) + 1;
  fs.writeFileSync(list, `ffconcat version 1.0\n${`file '${seg.replace(/'/g, "'\\''")}'\n`.repeat(n)}`);
  const argv = ['-f', 'concat', '-safe', '0', '-i', list, '-i', silence];
  let metaIndex = null;
  if (chapters) {
    const meta = `${tmpBase}.ffmeta`;
    fs.writeFileSync(meta, chaptersMeta(title, seconds, chapters));
    argv.push('-i', meta);
    metaIndex = 2;
  }
  argv.push('-map', '0:v');
  audioLangs.forEach(() => argv.push('-map', '1:a'));
  if (metaIndex !== null) argv.push('-map_metadata', String(metaIndex), '-map_chapters', String(metaIndex));
  argv.push('-c', 'copy', '-t', String(seconds), '-metadata', `title=${title}`);
  const LANG_TITLE = { eng: 'English', spa: 'Español' };
  audioLangs.forEach((lang, i) => argv.push(`-metadata:s:a:${i}`, `language=${lang}`, `-metadata:s:a:${i}`, `title=${LANG_TITLE[lang] || lang} Stereo`));
  argv.push(`-disposition:a:0`, 'default');
  argv.push('-movflags', '+faststart', `${out}.tmp.mp4`);
  await ffmpeg(argv);
  fs.renameSync(`${out}.tmp.mp4`, out);
  fs.rmSync(list, { force: true });
  return true;
}

const SUB_LINES = {
  eng: ['Did you hear that?', 'The tide comes in at six. We have until then.', 'I kept every ledger he ever wrote.', 'Nobody in this town forgets a promise.',
    'Turn the lamp toward the water.', 'You should not have come back here.', 'Then tell me what really happened.', 'Hold the line. Someone is answering.',
    'It was never about the boat.', 'We count the bells and we wait.'],
  spa: ['¿Oíste eso?', 'La marea sube a las seis. Tenemos hasta entonces.', 'Guardé cada libro de cuentas que escribió.', 'Nadie en este pueblo olvida una promesa.',
    'Gira la lámpara hacia el agua.', 'No deberías haber vuelto.', 'Entonces dime qué pasó de verdad.', 'Mantén la línea. Alguien responde.',
    'Nunca se trató del barco.', 'Contamos las campanas y esperamos.'],
};

function srt(lang, seconds) {
  const ts = (t) => {
    const ms = Math.round(t * 1000);
    return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
  };
  const cues = [];
  // Dense for the first 10 minutes (so OSD screenshots catch a cue), sparse afterwards.
  for (let t = 1; t < seconds - 10; t += t < 600 ? 8 : 75) cues.push([t, t + 6]);
  return cues.map(([a, b], i) => `${i + 1}\n${ts(a)} --> ${ts(b)}\n${SUB_LINES[lang][i % SUB_LINES[lang].length]}\n`).join('\n');
}

// ---------------------------------------------------------------- NFO

function actorsXml(cast) {
  return cast.map(([pi, role], i) => `  <actor>\n    <name>${esc(K.PEOPLE[pi])}</name>\n    <role>${esc(role)}</role>\n    <type>Actor</type>\n    <sortorder>${i}</sortorder>\n  </actor>`).join('\n');
}

function movieNfo(m, i) {
  const director = K.DIRECTORS[i % K.DIRECTORS.length];
  const studio = K.STUDIOS[i % K.STUDIOS.length];
  const month = pad(1 + (i * 5) % 12);
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<movie>
  <title>${esc(m.title)}</title>
  <sorttitle>${esc(m.title.replace(/^The /, ''))}</sorttitle>
  <year>${m.year}</year>
  <premiered>${m.year}-${month}-14</premiered>
  <releasedate>${m.year}-${month}-14</releasedate>
  <runtime>${m.minutes}</runtime>
  <mpaa>${m.mpaa}</mpaa>
  <rating>${m.rating}</rating>
  <criticrating>${m.critic}</criticrating>
  <tagline>${esc(m.tagline)}</tagline>
  <outline>${esc(m.plot.split('. ')[0])}.</outline>
  <plot>${esc(m.plot)}</plot>
${m.genres.map((g) => `  <genre>${esc(g)}</genre>`).join('\n')}
  <studio>${esc(studio)}</studio>
  <country>Fictionland</country>
  <director>${esc(director)}</director>
  <credits>${esc(K.DIRECTORS[(i + 2) % K.DIRECTORS.length])}</credits>
${actorsXml(m.cast)}
  <lockdata>false</lockdata>
</movie>
`;
}

function showNfo(s) {
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<tvshow>
  <title>${esc(s.title)}</title>
  <year>${s.year}</year>
  <premiered>${s.year}-03-01</premiered>
  <mpaa>${s.mpaa}</mpaa>
  <rating>${s.rating}</rating>
  <plot>${esc(s.plot)}</plot>
${s.genres.map((g) => `  <genre>${esc(g)}</genre>`).join('\n')}
  <studio>${esc(s.studio)}</studio>
  <status>${s.status}</status>
${actorsXml(s.cast)}
</tvshow>
`;
}

function seasonNfo(n) {
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n<season>\n  <title>Season ${n}</title>\n  <seasonnumber>${n}</seasonnumber>\n</season>\n`;
}

function episodeNfo(s, n, e, title, minutes) {
  const aired = new Date(Date.UTC(s.year + n - 1, 2, 1 + (e - 1) * 7)).toISOString().slice(0, 10);
  const plot = K.EPISODE_PLOTS[(e + n) % K.EPISODE_PLOTS.length];
  return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<episodedetails>
  <title>${esc(title)}</title>
  <showtitle>${esc(s.title)}</showtitle>
  <season>${n}</season>
  <episode>${e}</episode>
  <aired>${aired}</aired>
  <runtime>${minutes}</runtime>
  <rating>${(s.rating - 0.6 + ((e * 7) % 10) / 10).toFixed(1)}</rating>
  <plot>${esc(plot)}</plot>
  <director>${esc(K.DIRECTORS[(e + n) % K.DIRECTORS.length])}</director>
</episodedetails>
`;
}

// ---------------------------------------------------------------- sections

async function genMovies() {
  const tasks = [];
  K.MOVIES.forEach((m, i) => {
    const d = movieDir(m);
    const base = movieBase(m);
    const backdrop = path.join(d, 'fanart.jpg');
    writeText(path.join(d, 'movie.nfo'), movieNfo(m, i));
    const seconds = m.minutes * 60;
    const chapters = 6 + (i % 5);
    const versions = m.versions || [null];
    for (const v of versions) {
      const name = v ? `${base} - ${v}` : base;
      const [w, h] = v === '720p' ? [1280, 720] : [1920, 1080];
      tasks.push(async () => {
        if (await buildVideo({ out: path.join(d, `${name}.mp4`), image: backdrop, w, h, seconds, title: m.title, chapters, audioLangs: m.audioLangs || ['eng'] })) {
          C.log(`movie  ${name}.mp4`);
        }
      });
    }
    for (const lang of m.subs || []) {
      const code = lang === 'eng' ? 'en' : 'es';
      writeText(path.join(d, `${base}.${code}.srt`), srt(lang, seconds));
    }
  });
  await pool(tasks, JOBS);
}

async function genShows() {
  const tasks = [];
  for (const s of K.SHOWS) {
    writeText(path.join(showDir(s), 'tvshow.nfo'), showNfo(s));
    for (const season of s.seasons) {
      writeText(path.join(seasonDir(s, season.n), 'season.nfo'), seasonNfo(season.n));
      season.episodes.forEach(([title, minutes], i) => {
        const e = i + 1;
        const base = episodeBase(s, season.n, e, title);
        const dir = seasonDir(s, season.n);
        writeText(path.join(dir, `${base}.nfo`), episodeNfo(s, season.n, e, title, minutes));
        tasks.push(async () => {
          if (await buildVideo({ out: path.join(dir, `${base}.mp4`), image: path.join(showDir(s), 'fanart.jpg'), w: 1920, h: 1080, seconds: minutes * 60, title, chapters: 4 })) {
            C.log(`episode ${base}.mp4`);
          }
        });
      });
    }
  }
  await pool(tasks, JOBS);
}

async function genMusic() {
  const tasks = [];
  for (const a of K.MUSIC) {
    const d = albumDir(a);
    const artistDir = path.dirname(d);
    writeText(path.join(artistDir, 'artist.nfo'), `<?xml version="1.0" encoding="utf-8" standalone="yes"?>
<artist>
  <name>${esc(a.artist)}</name>
  <genre>${esc(a.genre)}</genre>
  <biography>${esc(`${a.artist} is a fictional ${a.genre.toLowerCase()} project created for the Moonstone test library. Every tone on "${a.album}" is a generated chord.`)}</biography>
</artist>
`);
    a.tracks.forEach(([title, seconds, freqs], i) => {
      const out = path.join(d, `${trackBase(i, title)}.mp3`);
      tasks.push(async () => {
        if (!need(out)) return;
        C.ensureDir(d);
        const inputs = [];
        freqs.forEach((f) => inputs.push('-f', 'lavfi', '-i', `sine=frequency=${f}:sample_rate=44100:duration=${seconds}`));
        const mix = `${freqs.map((_, k) => `[${k}:a]`).join('')}amix=inputs=${freqs.length}:normalize=0,volume=0.18,tremolo=f=0.5:d=0.35,afade=t=in:d=2,afade=t=out:st=${seconds - 3}:d=3,aformat=channel_layouts=stereo[a]`;
        await ffmpeg([...inputs, '-filter_complex', mix, '-map', '[a]', '-c:a', 'libmp3lame', '-b:a', '128k', '-id3v2_version', '3',
          '-metadata', `title=${title}`, '-metadata', `artist=${a.artist}`, '-metadata', `album_artist=${a.artist}`, '-metadata', `album=${a.album}`,
          '-metadata', `track=${i + 1}/${a.tracks.length}`, '-metadata', `date=${a.year}`, '-metadata', `genre=${a.genre}`, `${out}.tmp.mp3`]);
        fs.renameSync(`${out}.tmp.mp3`, out);
        C.log(`track  ${a.artist} - ${title}`);
      });
      if (a.lyricsTrack === i) {
        const lrc = [`[ti:${title}]`, `[ar:${a.artist}]`, `[al:${a.album}]`, '[by:moonstone-harness]', ''];
        K.LYRICS.forEach((line, k) => {
          const t = 6 + k * 10.5;
          lrc.push(`[${pad(Math.floor(t / 60))}:${pad(Math.floor(t % 60))}.${pad(Math.round((t % 1) * 100))}]${line}`);
        });
        writeText(path.join(d, `${trackBase(i, title)}.lrc`), `${lrc.join('\n')}\n`);
      }
    });
  }
  await pool(tasks, JOBS);
}

function genBooks() {
  const ep = K.BOOKS.epub;
  const epDir = path.join(DIR.books, K.fsName(ep.title));
  const epFile = path.join(epDir, `${K.fsName(ep.title)}.epub`);
  C.ensureDir(epDir);
  if (need(path.join(epDir, 'folder.jpg'))) fs.copyFileSync(path.join(BUILD, 'epub-cover.jpg'), path.join(epDir, 'folder.jpg'));
  if (need(epFile)) {
    const uid = 'urn:uuid:6f1d3a2e-5b7c-4e8a-9d10-3c2b1a0f9e8d';
    const css = 'body{font-family:serif;line-height:1.6;margin:5%}h1{font-family:sans-serif;font-size:1.6em;margin-top:2em}p{text-indent:1.4em;margin:0 0 .6em}.cover{text-align:center;margin:0}.cover img{max-width:100%;height:auto}';
    const xhtml = (title, body) => `<?xml version="1.0" encoding="utf-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="en" lang="en">\n<head><meta charset="utf-8"/><title>${esc(title)}</title><link rel="stylesheet" type="text/css" href="style.css"/></head>\n<body>${body}</body>\n</html>\n`;
    const chapters = ep.chapters.map(([t, paras], i) => ({ id: `ch${i + 1}`, file: `ch${i + 1}.xhtml`, title: t,
      html: xhtml(t, `<section epub:type="chapter"><h1>${i + 1}. ${esc(t)}</h1>${paras.concat(paras).map((p) => `<p>${esc(p)}</p>`).join('')}</section>`) }));
    const opf = `<?xml version="1.0" encoding="utf-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid" xml:lang="en">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">${uid}</dc:identifier>
    <dc:title>${esc(ep.title)}</dc:title>
    <dc:creator>${esc(ep.author)}</dc:creator>
    <dc:language>en</dc:language>
    <dc:date>${ep.year}-06-01</dc:date>
    <dc:publisher>Moonstone Harness Press</dc:publisher>
    <dc:description>A short fictional almanac generated for the Moonstone Jellyfin test library.</dc:description>
    <meta property="dcterms:modified">2024-01-01T00:00:00Z</meta>
    <meta name="cover" content="cover-image"/>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="ncx" href="toc.ncx" media-type="application/x-dtbncx+xml"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="cover-image" href="cover.jpg" media-type="image/jpeg" properties="cover-image"/>
    <item id="cover" href="cover.xhtml" media-type="application/xhtml+xml"/>
${chapters.map((c) => `    <item id="${c.id}" href="${c.file}" media-type="application/xhtml+xml"/>`).join('\n')}
  </manifest>
  <spine toc="ncx">
    <itemref idref="cover"/>
${chapters.map((c) => `    <itemref idref="${c.id}"/>`).join('\n')}
  </spine>
</package>
`;
    const nav = xhtml('Contents', `<nav epub:type="toc" id="toc"><h1>Contents</h1><ol>${chapters.map((c) => `<li><a href="${c.file}">${esc(c.title)}</a></li>`).join('')}</ol></nav>`);
    const ncx = `<?xml version="1.0" encoding="utf-8"?>
<ncx xmlns="http://www.daisy.org/z3986/2005/ncx/" version="2005-1">
  <head><meta name="dtb:uid" content="${uid}"/></head>
  <docTitle><text>${esc(ep.title)}</text></docTitle>
  <navMap>
${chapters.map((c, i) => `    <navPoint id="np${i + 1}" playOrder="${i + 1}"><navLabel><text>${esc(c.title)}</text></navLabel><content src="${c.file}"/></navPoint>`).join('\n')}
  </navMap>
</ncx>
`;
    const zip = buildZip([
      { name: 'mimetype', data: 'application/epub+zip', store: true },
      { name: 'META-INF/container.xml', data: '<?xml version="1.0" encoding="utf-8"?>\n<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>\n' },
      { name: 'OEBPS/content.opf', data: opf },
      { name: 'OEBPS/nav.xhtml', data: nav },
      { name: 'OEBPS/toc.ncx', data: ncx },
      { name: 'OEBPS/style.css', data: css },
      { name: 'OEBPS/cover.jpg', data: fs.readFileSync(path.join(BUILD, 'epub-cover.jpg')), store: true },
      { name: 'OEBPS/cover.xhtml', data: xhtml('Cover', '<div class="cover"><img src="cover.jpg" alt="Cover"/></div>') },
      ...chapters.map((c) => ({ name: `OEBPS/${c.file}`, data: c.html })),
    ]);
    fs.writeFileSync(epFile, zip);
    C.log(`book   ${path.basename(epFile)}`);
  }

  const cb = K.BOOKS.cbz;
  const cbDir = path.join(DIR.books, K.fsName(cb.title));
  const cbFile = path.join(cbDir, `${K.fsName(cb.title)}.cbz`);
  C.ensureDir(cbDir);
  if (need(path.join(cbDir, 'folder.jpg'))) fs.copyFileSync(path.join(BUILD, 'cbz-cover.jpg'), path.join(cbDir, 'folder.jpg'));
  if (need(cbFile)) {
    const entries = [];
    for (let n = 1; n <= cb.pages; n++) entries.push({ name: `page${pad(n)}.jpg`, data: fs.readFileSync(path.join(BUILD, 'comic', `page${pad(n)}.jpg`)), store: true });
    entries.push({ name: 'ComicInfo.xml', data: `<?xml version="1.0" encoding="utf-8"?>\n<ComicInfo><Title>${esc(cb.title)}</Title><Series>Starfold Courier</Series><Number>1</Number><Year>${cb.year}</Year><Writer>${esc(cb.author)}</Writer><Summary>A courier who delivers starlight takes one route too many.</Summary><PageCount>${cb.pages}</PageCount><LanguageISO>en</LanguageISO></ComicInfo>\n` });
    fs.writeFileSync(cbFile, buildZip(entries));
    C.log(`book   ${path.basename(cbFile)}`);
  }
}

async function genLiveTv() {
  const tasks = K.CHANNELS.map((c) => async () => {
    const out = path.join(DIR.livetv, 'streams', `${c.id}.ts`);
    if (!need(out)) return;
    C.ensureDir(path.dirname(out));
    // 20 s clip, 25 fps, 2 s GOP, silent stereo AAC: looped forever by static-server.js.
    await ffmpeg(['-loop', '1', '-framerate', '25', '-i', path.join(BUILD, 'slates', `${c.id}.jpg`), '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
      '-t', '20', '-vf', 'scale=out_range=tv,format=yuv420p', '-color_range', 'tv', '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'stillimage', '-crf', '26', '-g', '50', '-keyint_min', '50', '-sc_threshold', '0',
      '-c:a', 'aac', '-b:a', '96k', '-shortest', '-f', 'mpegts', `${out}.tmp`]);
    fs.renameSync(`${out}.tmp`, out);
    C.log(`stream ${c.id}.ts`);
  });
  await pool(tasks, JOBS);
}

// ---------------------------------------------------------------- main

function duSync(dir) {
  let total = 0;
  if (!fs.existsSync(dir)) return 0;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    total += e.isDirectory() ? duSync(p) : fs.statSync(p).size;
  }
  return total;
}

(async () => {
  const t0 = Date.now();
  if (!fs.existsSync(C.FFMPEG)) throw new Error(`ffmpeg not found at ${C.FFMPEG} (set MOONSTONE_FFMPEG)`);
  Object.values(DIR).forEach(C.ensureDir);
  C.log(`harness dir: ${C.HARNESS_DIR}${FORCE ? ' (force)' : ''}`);

  if (ONLY.includes('art')) {
    const r = new ArtRenderer(C.requirePlaywright(), { concurrency: 4 });
    queueArt(r);
    const n = await r.run({ force: FORCE });
    C.log(`art: rendered ${n} image(s)`);
  }
  if (ONLY.includes('movies')) await genMovies();
  if (ONLY.includes('shows')) await genShows();
  if (ONLY.includes('music')) await genMusic();
  if (ONLY.includes('books')) genBooks();
  if (ONLY.includes('photos')) C.log(`photos: ${fs.readdirSync(DIR.photos).length} file(s)`);
  if (ONLY.includes('livetv')) await genLiveTv();

  fs.rmSync(path.join(BUILD, 'tmp'), { recursive: true, force: true });
  const mb = (duSync(MEDIA) / 1048576).toFixed(1);
  C.log(`done in ${((Date.now() - t0) / 1000).toFixed(1)} s; media size ${mb} MiB`);
})().catch((e) => {
  console.error(`generate-library: ${e.message}`);
  process.exit(1);
});
