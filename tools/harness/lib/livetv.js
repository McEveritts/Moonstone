'use strict';
/**
 * Live TV playlist (M3U) and guide (XMLTV) builders.
 *
 * The guide is generated on request relative to "now" so it always covers
 * now-2h .. now+24h. Schedules are deterministic per channel and UTC day,
 * so repeated requests within a day return the same programmes.
 */
const { CHANNELS, PROGRAMS, CATEGORY_LABEL, slug } = require('./catalog');
const { rng } = require('./common');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

const EPISODE_TITLES = ['The Long Way Round', 'Second Signal', 'Low Water Mark', 'A Map of Small Places', 'Night Ferry', 'The Spare Key',
  'Under the Pier', 'Clockwork Weather', 'Open House', 'The Last Bell', 'Tin Lanterns', 'Field Day', 'High Tide', 'Paper Trail'];

function m3u(baseUrl) {
  const lines = ['#EXTM3U'];
  for (const c of CHANNELS) {
    lines.push(`#EXTINF:-1 tvg-id="${c.id}" tvg-chno="${c.number}" tvg-name="${c.name}" tvg-logo="${baseUrl}/livetv/logos/${c.id}.png" group-title="${CATEGORY_LABEL[c.category]}",${c.name}`);
    lines.push(`${baseUrl}/livetv/stream/${c.id}.ts`);
  }
  return `${lines.join('\n')}\n`;
}

function fmt(d) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}${p(d.getUTCMonth() + 1)}${p(d.getUTCDate())}${p(d.getUTCHours())}${p(d.getUTCMinutes())}${p(d.getUTCSeconds())} +0000`;
}

/** Deterministic programme list for one channel between [from, to). */
function schedule(channel, from, to) {
  const DAY = 86400000;
  const anchor = Math.floor((from - DAY) / DAY) * DAY; // UTC midnight a day before `from`
  const r = rng(`${channel.id}:${anchor}`);
  const pool = PROGRAMS[channel.category];
  const out = [];
  let t = anchor;
  let epCounter = Math.floor(r() * 40);
  while (t < to) {
    const [title, minutes, desc, episodic] = pool[Math.floor(r() * pool.length)];
    const start = t;
    const stop = t + minutes * 60000;
    t = stop;
    epCounter++;
    if (stop <= from) continue;
    out.push({
      title, desc, start, stop, episodic,
      category: CATEGORY_LABEL[channel.category],
      season: 1 + (epCounter % 3),
      episode: 1 + (epCounter % 12),
      subTitle: episodic ? EPISODE_TITLES[epCounter % EPISODE_TITLES.length] : null,
      isNew: r() > 0.7,
      year: 2014 + Math.floor(r() * 11),
    });
  }
  return out;
}

function xmltv(baseUrl, now = Date.now()) {
  const from = now - 2 * 3600000;
  const to = now + 24 * 3600000;
  const parts = ['<?xml version="1.0" encoding="UTF-8"?>', '<!DOCTYPE tv SYSTEM "xmltv.dtd">', '<tv generator-info-name="moonstone-harness">'];
  for (const c of CHANNELS) {
    parts.push(`  <channel id="${c.id}"><display-name>${esc(c.name)}</display-name><display-name>${c.number}</display-name><lcn>${c.number}</lcn><icon src="${baseUrl}/livetv/logos/${c.id}.png"/></channel>`);
  }
  for (const c of CHANNELS) {
    for (const p of schedule(c, from, to)) {
      const x = [`  <programme start="${fmt(new Date(p.start))}" stop="${fmt(new Date(p.stop))}" channel="${c.id}">`];
      x.push(`    <title lang="en">${esc(p.title)}</title>`);
      if (p.subTitle) x.push(`    <sub-title lang="en">${esc(p.subTitle)}</sub-title>`);
      x.push(`    <desc lang="en">${esc(p.desc)}</desc>`);
      x.push(`    <category lang="en">${p.category}</category>`);
      if (p.category === 'Movie') x.push(`    <date>${p.year}</date>`);
      if (p.episodic) {
        x.push(`    <episode-num system="xmltv_ns">${p.season - 1}.${p.episode - 1}.</episode-num>`);
        x.push(`    <episode-num system="onscreen">S${p.season} E${p.episode}</episode-num>`);
      }
      x.push(`    <icon src="${baseUrl}/livetv/art/${slug(p.title)}.jpg"/>`);
      x.push(p.isNew ? '    <new/>' : '    <previously-shown/>');
      x.push(`    <rating system="VCHIP"><value>${c.category === 'kids' ? 'TV-Y' : c.category === 'movie' ? 'TV-14' : 'TV-PG'}</value></rating>`);
      x.push('  </programme>');
      parts.push(x.join('\n'));
    }
  }
  parts.push('</tv>');
  return `${parts.join('\n')}\n`;
}

/** Unique programme titles (for generating programme art). */
function programTitles() {
  const set = new Map();
  for (const [cat, list] of Object.entries(PROGRAMS)) for (const [title] of list) set.set(title, cat);
  return [...set.entries()];
}

module.exports = { m3u, xmltv, programTitles };
