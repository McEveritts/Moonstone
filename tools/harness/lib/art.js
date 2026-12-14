'use strict';
/**
 * Generated artwork. Each image is an HTML page with an inline SVG motif,
 * rendered to JPG/PNG with headless Chromium (Playwright).
 *
 * Style: flat geometric, deep slate background, one accent per title,
 * no gradients, no photos, no logos of real brands.
 */
const fs = require('fs');
const path = require('path');
const { rng } = require('./common');

const BG = '#0c1018';
const PANEL = '#121826';
const MUTED = '#232c3d';
const MUTED2 = '#2f3a50';
const INK = '#e6e9f2';
const SUB = '#8b93a7';
const FONT = 'Inter, "Liberation Sans", "DejaVu Sans", Arial, sans-serif';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Motif SVG (viewBox 0 0 100 100). `bg` is used for cut-outs so the motif
 * stays flat on any background colour.
 */
function motifSvg(kind, accent, { bg = PANEL, seed = kind } = {}) {
  const r = rng(seed);
  let body = '';
  switch (kind) {
    case 'sunStripes': {
      body += `<circle cx="50" cy="50" r="38" fill="${accent}"/>`;
      for (let i = 0; i < 6; i++) {
        const y = 54 + i * 6.2;
        body += `<rect x="0" y="${y}" width="100" height="${1 + i * 0.7}" fill="${bg}"/>`;
      }
      break;
    }
    case 'rings': {
      for (let i = 0; i < 6; i++) {
        const rad = 44 - i * 7;
        body += `<circle cx="50" cy="50" r="${rad}" fill="none" stroke="${i % 2 === 0 ? accent : MUTED2}" stroke-width="3.2"/>`;
      }
      body += `<circle cx="50" cy="50" r="5" fill="${accent}"/>`;
      break;
    }
    case 'archDot': {
      body += `<path d="M22 92 V48 A28 28 0 0 1 78 48 V92 Z" fill="${MUTED}"/>`;
      body += `<path d="M32 92 V50 A18 18 0 0 1 68 50 V92 Z" fill="${accent}"/>`;
      body += `<circle cx="50" cy="16" r="7" fill="${accent}"/>`;
      body += `<rect x="12" y="92" width="76" height="3" fill="${MUTED2}"/>`;
      break;
    }
    case 'nestedSquares': {
      for (let i = 0; i < 4; i++) {
        const s = 84 - i * 18;
        const o = (100 - s) / 2;
        body += `<rect x="${o}" y="${o}" width="${s}" height="${s}" fill="none" stroke="${i % 2 ? MUTED2 : accent}" stroke-width="3"/>`;
      }
      body += `<rect x="41" y="41" width="18" height="18" fill="${accent}"/>`;
      break;
    }
    case 'skyline': {
      body += `<circle cx="74" cy="22" r="9" fill="${MUTED2}"/>`;
      let x = 6;
      while (x < 92) {
        const w = 5 + Math.floor(r() * 6);
        const h = 18 + Math.floor(r() * 56);
        body += `<rect x="${x}" y="${92 - h}" width="${w}" height="${h}" fill="${r() > 0.35 ? accent : MUTED2}"/>`;
        x += w + 2;
      }
      body += `<rect x="4" y="92" width="92" height="2.5" fill="${MUTED2}"/>`;
      break;
    }
    case 'diagonal': {
      const id = `c${Math.floor(r() * 1e6)}`;
      body += `<defs><clipPath id="${id}"><circle cx="50" cy="50" r="42"/></clipPath></defs>`;
      body += `<circle cx="50" cy="50" r="42" fill="${MUTED}"/>`;
      body += `<g clip-path="url(#${id})">`;
      for (let i = -100; i < 200; i += 14) body += `<rect x="${i}" y="-20" width="6" height="160" fill="${accent}" transform="rotate(35 50 50)"/>`;
      body += '</g>';
      break;
    }
    case 'crescent': {
      body += `<circle cx="50" cy="50" r="38" fill="${accent}"/>`;
      body += `<circle cx="64" cy="40" r="32" fill="${bg}"/>`;
      body += `<circle cx="80" cy="76" r="3" fill="${MUTED2}"/><circle cx="86" cy="18" r="2" fill="${MUTED2}"/><circle cx="18" cy="14" r="2.4" fill="${MUTED2}"/>`;
      break;
    }
    case 'waves': {
      for (let i = 0; i < 6; i++) {
        const y = 22 + i * 12;
        let d = `M0 ${y}`;
        for (let x = 0; x <= 100; x += 12.5) d += ` Q ${x + 6.25} ${y + (i % 2 ? 6 : -6)} ${x + 12.5} ${y}`;
        body += `<path d="${d}" fill="none" stroke="${i % 2 ? MUTED2 : accent}" stroke-width="3.2" stroke-linecap="round"/>`;
      }
      break;
    }
    case 'dotGrid':
    default: {
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 7; gx++) {
          const on = r() > 0.72;
          body += `<circle cx="${14 + gx * 12}" cy="${14 + gy * 12}" r="${on ? 4.2 : 2.6}" fill="${on ? accent : MUTED2}"/>`;
        }
      }
      body += `<circle cx="50" cy="50" r="9" fill="${accent}"/>`;
      break;
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100" width="100%" height="100%">${body}</svg>`;
}

function page(w, h, inner, { transparent = false } = {}) {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;width:${w}px;height:${h}px;overflow:hidden;background:${transparent ? 'transparent' : BG};font-family:${FONT};color:${INK};-webkit-font-smoothing:antialiased}
    *{box-sizing:border-box}
    .abs{position:absolute}
  </style></head><body>${inner}</body></html>`;
}

/** Templates return { w, h, html, type } */
const T = {
  poster({ title, year, motif, accent, label }) {
    const w = 600, h = 900;
    const size = title.length > 18 ? 50 : 58;
    return { w, h, type: 'jpeg', html: page(w, h, `
      <div class="abs" style="left:28px;top:28px;right:28px;bottom:28px;background:${PANEL}"></div>
      <div class="abs" style="left:90px;top:110px;width:420px;height:420px">${motifSvg(motif, accent, { seed: title })}</div>
      <div class="abs" style="left:60px;top:604px;width:48px;height:6px;background:${accent}"></div>
      <div class="abs" style="left:60px;right:60px;top:630px;font-size:${size}px;font-weight:800;line-height:1.02;letter-spacing:-1.5px">${esc(title)}</div>
      <div class="abs" style="left:60px;bottom:64px;font-size:22px;font-weight:600;color:${SUB};letter-spacing:3px">${esc(label || year)}</div>`) };
  },
  backdrop({ title, motif, accent }) {
    const w = 1920, h = 1080;
    return { w, h, type: 'jpeg', html: page(w, h, `
      <div class="abs" style="left:1040px;top:0;width:880px;height:1080px;background:${PANEL}"></div>
      <div class="abs" style="left:1150px;top:170px;width:740px;height:740px">${motifSvg(motif, accent, { seed: title })}</div>
      <div class="abs" style="left:1040px;top:0;width:10px;height:1080px;background:${accent}"></div>`) };
  },
  thumb({ title, motif, accent, code }) {
    const w = 640, h = 360;
    return { w, h, type: 'jpeg', html: page(w, h, `
      <div class="abs" style="left:0;top:0;width:640px;height:360px;background:${PANEL}"></div>
      <div class="abs" style="left:380px;top:40px;width:280px;height:280px">${motifSvg(motif, accent, { seed: title + code })}</div>
      <div class="abs" style="left:36px;top:226px;width:36px;height:5px;background:${accent}"></div>
      <div class="abs" style="left:36px;top:244px;width:340px;font-size:34px;font-weight:800;line-height:1.05;letter-spacing:-0.5px">${esc(title)}</div>
      <div class="abs" style="left:36px;top:36px;font-size:16px;font-weight:700;color:${SUB};letter-spacing:3px">${esc(code || '')}</div>`) };
  },
  square({ title, subtitle, motif, accent }) {
    const w = 600, h = 600;
    return { w, h, type: 'jpeg', html: page(w, h, `
      <div class="abs" style="left:0;top:0;width:600px;height:600px;background:${PANEL}"></div>
      <div class="abs" style="left:150px;top:60px;width:300px;height:300px">${motifSvg(motif, accent, { seed: title })}</div>
      <div class="abs" style="left:48px;top:410px;width:40px;height:5px;background:${accent}"></div>
      <div class="abs" style="left:48px;right:48px;top:430px;font-size:44px;font-weight:800;letter-spacing:-1px;line-height:1.05">${esc(title)}</div>
      <div class="abs" style="left:48px;top:${title.length > 18 ? 536 : 492}px;font-size:20px;font-weight:600;color:${SUB};letter-spacing:2px">${esc(subtitle || '')}</div>`) };
  },
  logo({ title, accent }) {
    const w = 800, h = 310;
    return { w, h, type: 'png', transparent: true, html: page(w, h, `
      <div class="abs" style="left:0;right:0;top:0;bottom:0;display:flex;align-items:center;justify-content:center;flex-direction:column">
        <div style="font-size:${title.length > 16 ? 76 : 96}px;font-weight:900;letter-spacing:-3px;line-height:0.95;text-align:center;color:${INK};text-transform:uppercase">${esc(title)}</div>
        <div style="margin-top:18px;width:120px;height:8px;background:${accent}"></div>
      </div>`, { transparent: true }) };
  },
  avatar({ name, motif, accent }) {
    const w = 256, h = 256;
    return { w, h, type: 'jpeg', html: page(w, h, `
      <div class="abs" style="left:0;top:0;width:256px;height:256px;background:${PANEL}"></div>
      <div class="abs" style="left:28px;top:28px;width:200px;height:200px;opacity:0.9">${motifSvg(motif, accent, { seed: name })}</div>
      <div class="abs" style="left:0;right:0;top:0;bottom:0;display:flex;align-items:center;justify-content:center;font-size:110px;font-weight:900;color:${INK};text-shadow:0 0 0 ${BG}">
        <span style="background:${BG};padding:0 22px;line-height:1.1">${esc(name[0])}</span></div>`) };
  },
  person({ name, accent }) {
    const w = 400, h = 600;
    const initials = name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2);
    return { w, h, type: 'jpeg', html: page(w, h, `
      <div class="abs" style="left:0;top:0;width:400px;height:600px;background:${PANEL}"></div>
      <svg class="abs" style="left:0;top:0" width="400" height="600" viewBox="0 0 400 600">
        <circle cx="200" cy="230" r="96" fill="${MUTED2}"/>
        <path d="M60 600 C60 430 120 370 200 370 C280 370 340 430 340 600 Z" fill="${MUTED2}"/>
        <circle cx="200" cy="230" r="118" fill="none" stroke="${accent}" stroke-width="8"/>
      </svg>
      <div class="abs" style="left:0;right:0;top:190px;text-align:center;font-size:72px;font-weight:800;color:${INK}">${esc(initials)}</div>`) };
  },
  photo({ title, motif, accent }) {
    const w = 1600, h = 1067;
    const r = rng(title);
    let hills = '';
    for (let i = 0; i < 3; i++) {
      const y = 700 + i * 90;
      hills += `<rect x="0" y="${y}" width="1600" height="${400 - i * 90}" fill="${[MUTED, MUTED2, PANEL][i]}"/>`;
    }
    const mx = 300 + Math.floor(r() * 900);
    return { w, h, type: 'jpeg', html: page(w, h, `
      <svg class="abs" style="left:0;top:0" width="1600" height="1067">${hills}</svg>
      <div class="abs" style="left:${mx}px;top:170px;width:520px;height:520px">${motifSvg(motif, accent, { bg: BG, seed: title })}</div>
      <div class="abs" style="left:64px;bottom:56px;font-size:28px;font-weight:700;color:${SUB};letter-spacing:4px;text-transform:uppercase">${esc(title)}</div>`) };
  },
  comicPage({ title, n, accent, motifs }) {
    const w = 1000, h = 1500;
    const r = rng(`${title}-${n}`);
    const panels = [];
    // Simple three-tier layout with one split tier.
    const tiers = [[40, 40, 920, 440], [40, 500, 448, 460], [512, 500, 448, 460], [40, 980, 920, 440]];
    tiers.forEach(([x, y, pw, ph], i) => {
      const m = motifs[(n + i) % motifs.length];
      const lines = ['Courier, do you copy?', 'The fold is open.', 'Deliver it before moonrise.', 'Not this route again...', 'Hold on to something!', 'Package secured.', 'Who signs for starlight?', 'Three minutes to jump.'];
      const say = lines[Math.floor(r() * lines.length)];
      const size = Math.min(pw, ph) * 0.62;
      panels.push(`
        <div class="abs" style="left:${x}px;top:${y}px;width:${pw}px;height:${ph}px;background:${PANEL};border:6px solid ${INK}"></div>
        <div class="abs" style="left:${x + (pw - size) / 2 + (r() - 0.5) * 80}px;top:${y + ph - size - 30}px;width:${size}px;height:${size}px">${motifSvg(m, accent, { seed: `${n}-${i}` })}</div>
        <div class="abs" style="left:${x + 30}px;top:${y + 28}px;max-width:${pw * 0.62}px;background:${INK};color:${BG};font-size:30px;font-weight:800;padding:14px 22px;border-radius:28px">${esc(say)}</div>`);
    });
    return { w, h, type: 'jpeg', html: page(w, h, `<div class="abs" style="left:0;top:0;width:1000px;height:1500px;background:${BG}"></div>${panels.join('')}
      <div class="abs" style="right:44px;bottom:12px;font-size:22px;font-weight:700;color:${SUB}">${n}</div>`) };
  },
  channelLogo({ name, number, motif, accent }) {
    const w = 256, h = 256;
    return { w, h, type: 'png', transparent: true, html: page(w, h, `
      <div class="abs" style="left:58px;top:18px;width:140px;height:140px">${motifSvg(motif, accent, { bg: BG, seed: name })}</div>
      <div class="abs" style="left:0;right:0;top:166px;text-align:center;font-size:${name.length > 12 ? 26 : 30}px;font-weight:900;letter-spacing:-0.5px;color:${INK};line-height:1">${esc(name)}</div>
      <div class="abs" style="left:0;right:0;top:206px;text-align:center;font-size:22px;font-weight:700;color:${accent}">${esc(number)}</div>`, { transparent: true }) };
  },
  slate({ name, number, motif, accent }) {
    const w = 1280, h = 720;
    return { w, h, type: 'jpeg', html: page(w, h, `
      <div class="abs" style="left:0;top:0;width:1280px;height:720px;background:${PANEL}"></div>
      <div class="abs" style="left:760px;top:120px;width:480px;height:480px">${motifSvg(motif, accent, { seed: name })}</div>
      <div class="abs" style="left:80px;top:250px;width:48px;height:8px;background:${accent}"></div>
      <div class="abs" style="left:80px;top:280px;font-size:84px;font-weight:900;letter-spacing:-2px;line-height:1">${esc(name)}</div>
      <div class="abs" style="left:80px;top:390px;font-size:30px;font-weight:700;color:${SUB};letter-spacing:4px">CH ${esc(number)} · LIVE</div>`) };
  },
};

/** Renders template jobs with a small pool of Chromium pages. */
class ArtRenderer {
  constructor(playwright, { concurrency = 4 } = {}) {
    this.pw = playwright;
    this.concurrency = concurrency;
    this.queue = [];
  }

  add(file, spec) { this.queue.push({ file, spec }); }

  async run({ force = false, onProgress } = {}) {
    const jobs = this.queue.filter((j) => force || !fs.existsSync(j.file));
    this.queue = [];
    if (!jobs.length) return 0;
    const browser = await this.pw.chromium.launch();
    let done = 0;
    try {
      const worker = async () => {
        const pg = await browser.newPage();
        for (;;) {
          const job = jobs.shift();
          if (!job) break;
          const { w, h, html, type, transparent } = job.spec;
          await pg.setViewportSize({ width: w, height: h });
          await pg.setContent(html, { waitUntil: 'load' });
          fs.mkdirSync(path.dirname(job.file), { recursive: true });
          const tmp = `${job.file}.tmp`;
          await pg.screenshot({ path: tmp, type, quality: type === 'jpeg' ? 90 : undefined, omitBackground: !!transparent, clip: { x: 0, y: 0, width: w, height: h } });
          fs.renameSync(tmp, job.file);
          done++;
          if (onProgress) onProgress(done);
        }
        await pg.close();
      };
      await Promise.all(Array.from({ length: this.concurrency }, worker));
    } finally {
      await browser.close();
    }
    return done;
  }
}

module.exports = { T, motifSvg, ArtRenderer, BG, PANEL };
