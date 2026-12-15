/**
 * Browser component tests: render Jellyfin 12.4 markup with moonstone.css in
 * Chromium and assert the McHub v0.2.0 look (computed styles) and the
 * behaviour contract (transitionend still fires, also with reduced motion).
 *
 *   node --test --test-timeout=120000 scripts/testComponents.js
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');
const { before, after, test } = require('node:test');
const { chromium } = require('playwright');

const theme = fs.readFileSync(path.join(__dirname, '..', 'moonstone.css'), 'utf8');

// Minimal stand-ins for the upstream rules the tests depend on.
const upstream = `
  html { font-size: 93%; }
  .hide { display: none !important; }
  .cardBox { margin: .6em; }
  .videoOsdBottom { position: fixed; left: 0; right: 0; bottom: 0; display: flex;
    background: linear-gradient(0deg, rgba(16,16,16,.75), rgba(16,16,16,0)); transition: opacity .3s ease-out; }
  .videoOsdBottom-hidden { opacity: 0; }
  .osdControls { flex-grow: 1; }
  .iconOsd { position: fixed; right: 3%; top: 7%; backdrop-filter: blur(5px); background: rgba(0,0,0,.8);
    transition: opacity .2s ease-out; }
  .iconOsd-hidden { opacity: 0; }
  .emby-button { outline: none !important; font-weight: 600; }
  .navMenuOption-selected { background: #00a4dc !important; }
  .dialog { box-shadow: 0 16px 24px 2px rgba(0,0,0,.14); }
`;

// With MOONSTONE_UPSTREAM_DIR set to a built Jellyfin Web (such as
// /usr/share/jellyfin/web), every page also loads the stylesheets Jellyfin
// always loads: the ones index.html links, and the base and dark display
// themes. They follow the stand-ins, so the real rules win any tie.
function realUpstreamCss(dir) {
  if (!dir || !fs.existsSync(path.join(dir, 'index.html'))) return '';
  const index = fs.readFileSync(path.join(dir, 'index.html'), 'utf8');
  const linked = [...index.matchAll(/<link[^>]+href="([^"?]+\.css)[^"]*"[^>]*rel="stylesheet"/g)].map((m) => m[1]);
  const files = [...linked, 'themes/_base/theme.css', 'themes/dark/theme.css'].filter((f) => fs.existsSync(path.join(dir, f)));
  return files.map((f) => `<style data-upstream="${f}">${fs.readFileSync(path.join(dir, f), 'utf8')}</style>`).join('');
}
const realUpstream = realUpstreamCss(process.env.MOONSTONE_UPSTREAM_DIR);
if (realUpstream) {
  const sheets = [...realUpstream.matchAll(/data-upstream="([^"]+)"/g)].map((m) => m[1]);
  console.log(`# with Jellyfin's own stylesheets: ${sheets.join(', ')}`);
} else if (process.env.MOONSTONE_UPSTREAM_DIR) {
  console.log('# MOONSTONE_UPSTREAM_DIR has no built index.html; using the stand-ins only');
}

// upstreamHead holds per-test stand-ins for upstream rules and goes before the
// theme, as Jellyfin's own stylesheets do; extraHead goes after it. With the
// real stylesheets loaded, the theme and extraHead move into the body, where
// Jellyfin 12.4 renders Custom CSS (the server's first, then the user's).
// css replaces the theme, for tests that model an engine reading it differently.
function page(body, { htmlClass = 'layout-desktop', extraHead = '', upstreamHead = '', css = theme } = {}) {
  if (realUpstream) {
    return `<!doctype html><html dir="ltr" class="${htmlClass}"><head><meta charset="utf-8">
<style>${upstream}</style>${upstreamHead}${realUpstream}</head><body><style>${css}</style>${extraHead}${body}</body></html>`;
  }
  return `<!doctype html><html dir="ltr" class="${htmlClass}"><head><meta charset="utf-8">
<style>${upstream}</style>${upstreamHead}<style>${css}</style>${extraHead}</head><body>${body}</body></html>`;
}

function resolveChromiumExecutable() {
  if (process.env.MOONSTONE_CHROMIUM_PATH) return process.env.MOONSTONE_CHROMIUM_PATH;
  const defaultPath = chromium.executablePath();
  if (defaultPath && fs.existsSync(defaultPath)) return undefined;
  const cacheDir = path.join(process.env.HOME || '', '.cache', 'ms-playwright');
  if (fs.existsSync(cacheDir)) {
    for (const entry of fs.readdirSync(cacheDir).sort().reverse()) {
      const shell = path.join(cacheDir, entry, 'chrome-headless-shell-linux64', 'chrome-headless-shell');
      if (entry.startsWith('chromium_headless_shell-') && fs.existsSync(shell)) return shell;
      const full = path.join(cacheDir, entry, 'chrome-linux64', 'chrome');
      if (entry.startsWith('chromium-') && fs.existsSync(full)) return full;
    }
  }
  return undefined;
}

let browser;

before(async () => {
  // Chromium's socket paths break under a very long TMPDIR, so give the
  // browser a short one without changing this process's environment.
  const browserEnv = { ...process.env };
  if ((browserEnv.TMPDIR || '').length > 60 && fs.existsSync('/tmp')) browserEnv.TMPDIR = '/tmp';
  browser = await chromium.launch({ executablePath: resolveChromiumExecutable(), args: ['--no-sandbox'], env: browserEnv });
});

after(async () => {
  if (browser) await browser.close();
});

async function render(html, opts = {}) {
  const context = await browser.newContext({
    viewport: opts.viewport || { width: 1440, height: 900 },
    reducedMotion: opts.reducedMotion || 'no-preference',
    forcedColors: opts.forcedColors || 'none',
    hasTouch: Boolean(opts.hasTouch)
  });
  const p = await context.newPage();
  await p.setContent(html);
  return { p, close: () => context.close() };
}

async function styles(p, selector, props) {
  return p.$eval(selector, (el, list) => {
    const cs = getComputedStyle(el);
    const out = {};
    for (const prop of list) out[prop] = cs.getPropertyValue(prop).trim();
    return out;
  }, props);
}

test('canvas, body text and the embedded font', async () => {
  const { p, close } = await render(page('<p id="t">Moonstone</p>'));
  try {
    const root = await styles(p, 'html', ['background-color']);
    assert.equal(root['background-color'], 'rgb(7, 9, 14)', 'the canvas is painted on the root');
    const s = await styles(p, 'body', ['background-color', 'font-family']);
    assert.equal(s['background-color'], 'rgba(0, 0, 0, 0)', 'an opaque body would cover the z-index -1 backdrop layer');
    assert.match(s['font-family'], /^"Moonstone Inter"/);
    const loaded = await p.evaluate(async () => {
      await document.fonts.load('600 16px "Moonstone Inter"');
      return document.fonts.check('600 16px "Moonstone Inter"');
    });
    assert.equal(loaded, true, 'embedded Inter loads from the data: URI');
  } finally {
    await close();
  }
});

test('the regional Noto Sans family follows the UI language as in stock Jellyfin, also with the System font preset', async () => {
  // Jellyfin 12.4's per-language stacks, as in its 73560.*.css.
  const ORDER = {
    en: ['HK', 'JP', 'KR', 'SC', 'TC'],
    ja: ['JP', 'HK', 'KR', 'SC', 'TC'],
    'ja-JP': ['JP', 'HK', 'KR', 'SC', 'TC'],
    ko: ['KR', 'HK', 'JP', 'SC', 'TC'],
    'zh-CN': ['SC', 'HK', 'JP', 'KR', 'TC'],
    'zh-TW': ['TC', 'HK', 'JP', 'KR', 'SC'],
    'zh-HK': ['HK', 'JP', 'KR', 'SC', 'TC']
  };
  const stack = (o) => `Noto Sans,${o.map((r) => `Noto Sans ${r}`).join(',')},sans-serif`;
  const stock = `<style>html{font-family:${stack(ORDER.en)}}${['ja', 'ko', 'zh-CN', 'zh-TW', 'zh-HK']
    .map((l) => `html[lang|=${l}]{font-family:${stack(ORDER[l])}}`).join('')}</style>`;
  const presets = fs.readFileSync(path.join(__dirname, '..', 'docs', 'presets.md'), 'utf8');
  const systemFont = [...presets.matchAll(/^```css\n([\s\S]*?)^```/gm)].map((m) => m[1]).find((css) => /PRESET: SYSTEM FONT/.test(css));
  assert.ok(systemFont, 'presets.md has the System font preset');
  for (const [label, extraHead, lead] of [
    ['Moonstone', '', 'Moonstone Inter, Noto Sans'],
    ['System font preset', `<style>${systemFont}</style>`, 'Noto Sans']
  ]) {
    const { p, close } = await render(page('<p id="t">漢字 ひらがな 한글</p>', { upstreamHead: stock, extraHead }));
    try {
      for (const [lang, order] of Object.entries(ORDER)) {
        const family = await p.evaluate((l) => {
          document.documentElement.lang = l;
          return getComputedStyle(document.getElementById('t')).fontFamily.replace(/"/g, '');
        }, lang);
        const expected = `${lead}, ${order.map((r) => `Noto Sans ${r}`).join(', ')}, `;
        assert.ok(family.startsWith(expected), `${label}, lang="${lang}": ${family}`);
      }
    } finally {
      await close();
    }
  }
});

/** One rendered pixel as [R, G, B], read from a 1x1 PNG screenshot (8-bit RGB or RGBA). */
async function rgbAt(p, x, y) {
  const png = await p.screenshot({ clip: { x, y, width: 1, height: 1 } });
  const chunks = [];
  for (let i = 8; i < png.length;) {
    const len = png.readUInt32BE(i);
    if (png.toString('latin1', i + 4, i + 8) === 'IDAT') chunks.push(png.subarray(i + 8, i + 8 + len));
    i += len + 12;
  }
  // [filter byte, R, G, B(, A)]: a row's first pixel is stored as is whatever the filter.
  return [...zlib.inflateSync(Buffer.concat(chunks)).subarray(1, 4)];
}

/** Red channel of one rendered pixel. */
async function redAt(p, x, y) {
  return (await rgbAt(p, x, y))[0];
}

test('backdrops show through a flat veil: 90% on pages, 50% on the item-page hero band; a splash screen stays behind sign-in', async () => {
  // A red backdrop on Jellyfin's z-index -1 layer under the fixed background layer.
  const fixture = (pageClass, id) => page(`
    <div class="backdropContainer" style="position:fixed;inset:0;z-index:-1;background:rgb(200,40,40)"></div>
    <div class="backgroundContainer withBackdrop" style="position:fixed;inset:0"></div>
    <div${id ? ` id="${id}"` : ''} class="page ${pageClass}"><div class="itemBackdrop" style="height:200px"></div></div>`);
  // [page classes, veil, expected red channel: 200 * (1 - a) + 7 * a, page id]
  for (const [pageClass, veil, red, id] of [
    ['libraryPage homePage', 'rgba(7, 9, 14, 0.9)', 26],
    ['libraryPage itemDetailPage noBackdropTransparency', 'rgba(7, 9, 14, 0.5)', 104],
    ['libraryPage itemDetailPage noBackdropTransparency hide', 'rgba(7, 9, 14, 0.9)', 26],
    ['page standalonePage', 'rgb(7, 9, 14)', 7, 'loginPage'],
  ]) {
    const { p, close } = await render(fixture(pageClass, id));
    try {
      const s = await styles(p, '.backgroundContainer', ['background-color', 'opacity']);
      assert.equal(s['background-color'], veil, pageClass);
      assert.equal(s.opacity, '1');
      const r = await redAt(p, 20, 20);
      assert.ok(Math.abs(r - red) <= 3, `${pageClass}: backdrop shows through the veil (red ${r}, expected ~${red})`);
    } finally {
      await close();
    }
  }
});

test('MUI palette bridge resolves to McHub values', async () => {
  const { p, close } = await render(page('<div id="x"></div>', {
    extraHead: '<style>[data-theme="dark"]{--jf-palette-primary-main:#00a4dc;--jf-palette-background-paper:#202020}</style>'
  }));
  try {
    await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    const v = await p.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      return [cs.getPropertyValue('--jf-palette-primary-main').trim(), cs.getPropertyValue('--jf-palette-background-paper').trim()];
    });
    assert.deepEqual(v, ['#5856eb', '#0c1018']);
  } finally {
    await close();
  }
});

test('header is flat canvas chrome with a hairline and a 600 page title', async () => {
  const { p, close } = await render(page(`
    <div class="skinHeader skinHeader-withBackground skinHeader-blurred">
      <div class="flex align-items-center flex-grow headerTop">
        <div class="headerLeft"><h3 class="pageTitle">Movies</h3></div>
        <div class="headerRight"><button is="paper-icon-button-light" class="headerButton headerButtonRight headerSearchButton paper-icon-button-light"><span class="material-icons search"></span></button></div>
      </div>
    </div>`));
  try {
    const h = await styles(p, '.skinHeader', ['background-color', 'border-bottom-color', 'border-bottom-width', 'backdrop-filter', 'box-shadow']);
    assert.equal(h['background-color'], 'rgb(7, 9, 14)');
    assert.equal(h['border-bottom-color'], 'rgb(22, 29, 43)');
    assert.equal(h['border-bottom-width'], '1px');
    assert.equal(h['backdrop-filter'], 'none');
    assert.equal(h['box-shadow'], 'none');
    const t = await styles(p, '.pageTitle', ['font-weight', 'color']);
    assert.equal(t['font-weight'], '600');
    assert.equal(t.color, 'rgb(241, 245, 249)');
    const b = await styles(p, '.headerSearchButton', ['width', 'height', 'border-radius']);
    assert.deepEqual([b.width, b.height, b['border-radius']], ['40px', '40px', '6px']);
  } finally {
    await close();
  }
});

test('modern app bar (12.4 default layout): quiet library links, current library in accent-soft', async () => {
  // Markup as Jellyfin 12.4 renders it (MUI AppBar > Toolbar > Stack of link buttons).
  const link = (label, color, size = 'Medium') =>
    `<a class="MuiButtonBase-root MuiButton-root MuiButton-text MuiButton-text${color} MuiButton-size${size} MuiButton-textSize${size} MuiButton-color${color}" href="#/">${label}</a>`;
  const { p, close } = await render(page(`
    <header class="MuiPaper-root MuiPaper-elevation MuiPaper-elevation0 MuiAppBar-root MuiAppBar-colorTransparent MuiAppBar-positionFixed">
      <div class="MuiToolbar-root MuiToolbar-gutters MuiToolbar-dense">
        <div class="MuiStack-root">
          <span id="server">${link('Moonstone', 'Inherit', 'Large')}</span>
          <span id="other">${link('Shows', 'Inherit')}</span>
          <span id="current">${link('Movies', 'Primary')}</span>
        </div>
        <button id="search" class="MuiButtonBase-root MuiIconButton-root MuiIconButton-colorInherit MuiIconButton-sizeLarge">S</button>
      </div>
    </header>`, {
    extraHead: '<style>.MuiButton-colorPrimary{color:#00a4dc}.MuiAppBar-root{background:#202020;box-shadow:0 2px 4px #000}</style>'
  }));
  try {
    const bar = await styles(p, 'header', ['background-color', 'border-bottom-color', 'box-shadow']);
    assert.equal(bar['background-color'], 'rgb(7, 9, 14)');
    assert.equal(bar['border-bottom-color'], 'rgb(22, 29, 43)');
    assert.equal(bar['box-shadow'], 'none');
    const other = await styles(p, '#other a', ['color', 'font-weight']);
    assert.equal(other.color, 'rgb(162, 177, 198)', 'inactive library links use --ms-fg-muted');
    assert.equal(other['font-weight'], '500');
    const server = await styles(p, '#server a', ['color', 'font-weight']);
    assert.equal(server.color, 'rgb(241, 245, 249)');
    assert.equal(server['font-weight'], '600');
    const current = await styles(p, '#current a', ['color', 'background-color']);
    assert.equal(current.color, 'rgb(199, 210, 254)', 'current library uses --ms-accent-fg');
    assert.equal(current['background-color'], 'rgba(99, 102, 241, 0.14)', 'current library uses --ms-accent-soft');
    const icon = await styles(p, '#search', ['color']);
    assert.equal(icon.color, 'rgb(162, 177, 198)');
    await p.hover('#other a');
    await p.waitForTimeout(400);
    const hovered = await styles(p, '#other a', ['color', 'background-color']);
    assert.equal(hovered.color, 'rgb(241, 245, 249)');
    assert.equal(hovered['background-color'], 'rgb(18, 24, 38)');
  } finally {
    await close();
  }
});

test('an accent preset recolours classic and MUI surfaces through the tokens', async () => {
  const preset = ':root{--ms-accent:#34d399!important;--ms-accent-strong:#047857!important;--ms-accent-strong-rgb:4 120 87!important;--ms-accent-soft:rgba(16, 185, 129, 0.14)!important;--ms-accent-fg:#a7f3d0!important}';
  const { p, close } = await render(page(`
    <button is="emby-button" class="raised button-submit emby-button" id="submit">Save</button>
    <header class="MuiAppBar-root"><a class="MuiButton-root MuiButton-text MuiButton-textPrimary MuiButton-colorPrimary" id="current">Movies</a></header>`, {
    extraHead: `<style>[data-theme="dark"]{--jf-palette-primary-main:#00a4dc}</style><style>${preset}</style>`
  }));
  try {
    await p.evaluate(() => document.documentElement.setAttribute('data-theme', 'dark'));
    const v = await p.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      return [cs.getPropertyValue('--jf-palette-primary-main').trim(), cs.getPropertyValue('--jf-palette-primary-mainChannel').trim()];
    });
    assert.deepEqual(v, ['#047857', '4 120 87'], 'the MUI bridge follows the preset');
    assert.equal((await styles(p, '#submit', ['background-color']))['background-color'], 'rgb(4, 120, 87)');
    assert.equal((await styles(p, '#current', ['color']))['color'], 'rgb(167, 243, 208)');
  } finally {
    await close();
  }
});

const drawerMarkup = `
    <div class="mainDrawer touch-menu-la drawer-open" style="width:260px;left:0">
      <div class="mainDrawer-scrollContainer">
        <a class="navMenuOption lnkMediaFolder" href="#/home"><span class="material-icons navMenuOptionIcon home"></span><span class="navMenuOptionText">Home</span></a>
        <a class="lnkMediaFolder navMenuOption navMenuOption-selected" href="#/movies"><span class="material-icons navMenuOptionIcon movie"></span><span class="sectionName navMenuOptionText">Movies</span></a>
      </div>
    </div>`;

test('drawer: flush 40px rows, accent-soft active row with a 3px indigo bar', async () => {
  // Jellyfin's own per-direction row padding, which the theme has to outweigh.
  const upstreamHead = `<style>
    .navMenuOption { align-items: center; display: flex !important; font-weight: 400 !important; }
    [dir=ltr] .navMenuOption { padding: .9em 0 .9em 2.4em !important; }
    [dir=rtl] .navMenuOption { padding: .9em 2.4em .9em 0 !important; }
  </style>`;
  const { p, close } = await render(page(drawerMarkup, { upstreamHead }));
  try {
    const d = await styles(p, '.mainDrawer', ['width', 'background-color']);
    assert.equal(d.width, '232px');
    assert.equal(d['background-color'], 'rgb(7, 9, 14)');
    const row = await styles(p, '.navMenuOption:not(.navMenuOption-selected)', ['min-height', 'padding-left', 'padding-right', 'padding-top', 'border-radius', 'font-weight']);
    assert.equal(row['min-height'], '40px');
    assert.deepEqual([row['padding-left'], row['padding-right'], row['padding-top']], ['26px', '26px', '0px'], "the inset beats Jellyfin's own row padding");
    const height = await p.$eval('.navMenuOption:not(.navMenuOption-selected)', (el) => Math.round(el.getBoundingClientRect().height));
    assert.equal(height, 40, 'rows are 40px tall');
    assert.equal(row['border-radius'], '0px');
    assert.equal(row['font-weight'], '500');
    const active = await styles(p, '.navMenuOption-selected', ['background-color', 'font-weight']);
    assert.equal(active['background-color'], 'rgba(99, 102, 241, 0.14)');
    assert.equal(active['font-weight'], '600');
    const bar = await p.$eval('.navMenuOption-selected', (el) => {
      const cs = getComputedStyle(el, '::before');
      return [cs.width, cs.backgroundColor, cs.position];
    });
    assert.deepEqual(bar, ['3px', 'rgb(129, 140, 248)', 'absolute']);
    const icon = await styles(p, '.navMenuOption-selected .navMenuOptionIcon', ['color']);
    assert.equal(icon.color, 'rgb(45, 212, 191)', 'library icons use McHub teal');
  } finally {
    await close();
  }
});

test('drawer: on a touch screen it keeps the width navdrawer.js swipes against', async () => {
  const { p, close } = await render(page(drawerMarkup), { hasTouch: true, viewport: { width: 412, height: 915 } });
  try {
    const d = await styles(p, '.mainDrawer', ['width', 'background-color']);
    assert.equal(d.width, '260px', 'the inline width from navdrawer.js wins');
    assert.equal(d['background-color'], 'rgb(7, 9, 14)', 'and it still gets the McHub look');
  } finally {
    await close();
  }
});

test('media card: surface-1 tile, 12px radius, hairline, flush art, 600 title', async () => {
  const { p, close } = await render(page(`
    <div class="itemsContainer vertical-wrap">
      <div class="card portraitCard card-hoverable card-withuserdata" style="width:180px">
        <div class="cardBox cardBox-bottompadded">
          <div class="cardScalable">
            <div class="cardPadder cardPadder-portrait"></div>
            <a class="cardImageContainer coveredImage cardContent itemAction defaultCardBackground defaultCardBackground3" href="#"><span class="cardImageIcon material-icons movie"></span>
              <div class="cardIndicators"><div class="playedIndicator indicator"><span class="material-icons indicatorIcon check"></span></div></div>
              <div class="innerCardFooter fullInnerCardFooter innerCardFooterClear"><div class="itemProgressBar"><div class="itemProgressBarForeground" style="width:40%"></div></div></div>
            </a>
            <div class="cardOverlayContainer itemAction"><button class="cardOverlayButton cardOverlayButton-hover itemAction paper-icon-button-light cardOverlayFab-primary"><span class="material-icons cardOverlayButtonIcon cardOverlayButtonIcon-hover play_arrow"></span></button></div>
          </div>
          <div class="cardFooter"><div class="cardText cardTextCentered cardText-first"><bdi>Arrival</bdi></div><div class="cardText cardTextCentered cardText-secondary"><bdi>2016</bdi></div></div>
        </div>
      </div>
    </div>`));
  try {
    const box = await styles(p, '.cardBox', ['background-color', 'border-top-width', 'border-top-color', 'border-top-left-radius', 'overflow', 'box-shadow']);
    assert.equal(box['background-color'], 'rgb(12, 16, 24)');
    assert.equal(box['border-top-width'], '1px');
    assert.equal(box['border-top-color'], 'rgb(22, 29, 43)');
    assert.equal(box['border-top-left-radius'], '12px');
    assert.equal(box.overflow, 'hidden');
    assert.equal(box['box-shadow'], 'none');
    const art = await styles(p, '.cardImageContainer', ['border-top-left-radius']);
    assert.equal(art['border-top-left-radius'], '0px');
    const title = await styles(p, '.cardText-first', ['font-weight', 'color', 'text-align']);
    assert.equal(title['font-weight'], '600');
    assert.equal(title.color, 'rgb(241, 245, 249)');
    assert.equal(title['text-align'], 'start');
    const meta = await styles(p, '.cardText-secondary', ['color']);
    assert.equal(meta.color, 'rgb(162, 177, 198)');
    const badge = await styles(p, '.playedIndicator', ['width', 'height', 'border-top-left-radius', 'color']);
    assert.deepEqual([badge.width, badge.height, badge['border-top-left-radius']], ['24px', '24px', '4px']);
    assert.equal(badge.color, 'rgb(52, 211, 153)');
    const bar = await styles(p, '.itemProgressBar', ['height']);
    assert.equal(bar.height, '3px');
    const fill = await styles(p, '.itemProgressBarForeground', ['background-color']);
    assert.equal(fill['background-color'], 'rgb(129, 140, 248)');
    const play = await styles(p, '.cardOverlayFab-primary', ['width', 'border-top-left-radius', 'background-color']);
    assert.deepEqual([play.width, play['border-top-left-radius'], play['background-color']], ['44px', '50%', 'rgb(88, 86, 235)']);
  } finally {
    await close();
  }
});

test('played checks are in the ok tone and favourite hearts in the bad tone, in classic and React rows alike; the states differ in more than hue', async () => {
  const check = '<path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"></path>';
  const heart = '<path d="m12 21.35-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54z"></path>';
  const reactButton = (id, title, testid, on) => `<button id="${id}" class="MuiButtonBase-root MuiIconButton-root MuiIconButton-sizeSmall listItemButton" type="button" data-action="none" title="${title}"><svg class="MuiSvgIcon-root${on ? ' MuiSvgIcon-colorError' : ''} MuiSvgIcon-fontSizeMedium" viewBox="0 0 24 24" data-testid="${testid}">${testid === 'CheckIcon' ? check : heart}</svg></button>`;
  // MUI colours an icon from a runtime style; this stands in for it.
  const muiIcons = '<style>.MuiSvgIcon-root { width: 1em; height: 1em; fill: currentColor; } .MuiSvgIcon-colorError { color: var(--jf-palette-error-main, #d32f2f); }'
    + '.material-icons.favorite:before { content: "\\e87d"; } .material-icons.check:before { content: "\\e5ca"; }'
    + '.MuiButtonBase-root, .paper-icon-button-light { background-color: transparent; border: 0; }</style>';
  const { p, close } = await render(page(`
    <div class="listItem">
      <div class="listItemBody"><div class="listItemBodyText">Arrival</div></div>
      <div class="listViewUserDataButtons">
        <button is="emby-playstatebutton" type="button" class="listItemButton paper-icon-button-light playstatebutton-played" data-action="none" data-played="true" title="Watched" id="cplayedButton"><span id="cplayed" class="material-icons check playstatebutton-icon-played" aria-hidden="true"></span></button>
        <button is="emby-ratingbutton" type="button" class="listItemButton paper-icon-button-light ratingbutton-withrating" data-isfavorite="true" title="Favorite" id="cfavButton"><span id="cfav" class="material-icons favorite ratingbutton-icon-withrating" aria-hidden="true"></span></button>
        <button is="emby-ratingbutton" type="button" class="listItemButton paper-icon-button-light" data-isfavorite="false" title="Add to favorites" id="cunfavButton"><span id="cunfav" class="material-icons favorite" aria-hidden="true"></span></button>
      </div>
    </div>
    <div class="listItem MuiListItem-root">
      <div class="listItemBody"><div class="listItemBodyText">Arrival</div></div>
      <div class="listViewUserDataButtons MuiBox-root">
        ${reactButton('rplayed', 'Watched', 'CheckIcon', true)}
        ${reactButton('rfav', 'Favorite', 'FavoriteIcon', true)}
        ${reactButton('runplayed', 'Mark played', 'CheckIcon', false)}
        ${reactButton('runfav', 'Add to favorites', 'FavoriteIcon', false)}
      </div>
    </div>
    <div class="card" style="width:180px"><div class="cardBox"><div class="cardScalable" style="height:240px">
      <div class="cardOverlayContainer"><div class="MuiButtonGroup-root cardOverlayButton-br">
        ${reactButton('oplayed', 'Watched', 'CheckIcon', true).replace('listItemButton', 'cardOverlayButton')}
      </div></div>
    </div></div></div>`, { upstreamHead: muiIcons }));
  try {
    const color = (sel) => p.$eval(sel, (el) => getComputedStyle(el).color);
    const ok = 'rgb(52, 211, 153)';
    const bad = 'rgb(251, 113, 133)';
    const muted = 'rgb(162, 177, 198)';
    assert.equal(await color('#cplayed'), ok, 'classic played check');
    assert.equal(await color('#cfav'), bad, 'classic favourite heart');
    assert.equal(await color('#rplayed svg'), ok, 'React played check');
    assert.equal(await color('#rfav svg'), bad, 'React favourite heart');
    assert.equal(await color('#runplayed svg'), muted, 'React check, not played');
    assert.equal(await color('#runfav svg'), muted, 'React heart, not a favourite');
    assert.equal(await color('#oplayed svg'), ok, 'React played check on a card');
    // The heart is empty until it is a favourite, and an on state sits on a fill of its tone.
    const glyph = (sel) => p.$eval(sel, (el) => getComputedStyle(el, '::before').content);
    assert.equal(await glyph('#cfav'), '"\ue87d"', 'classic favourite: the filled heart');
    assert.equal(await glyph('#cunfav'), '"\ue87e"', 'classic heart, not a favourite: the empty heart');
    const paint = (sel) => p.$eval(sel, (el) => [getComputedStyle(el).fill, getComputedStyle(el).stroke]);
    assert.deepEqual(await paint('#rfav svg'), [bad, 'none'], 'React favourite: a filled heart');
    assert.deepEqual(await paint('#runfav svg'), ['none', muted], 'React heart, not a favourite: drawn as an outline');
    const fill = (sel) => p.$eval(sel, (el) => getComputedStyle(el).backgroundColor);
    const okTint = 'rgba(52, 211, 153, 0.16)';
    const badTint = 'rgba(251, 113, 133, 0.15)';
    assert.equal(await fill('#cplayedButton'), okTint, 'classic played button');
    assert.equal(await fill('#cfavButton'), badTint, 'classic favourite button');
    assert.equal(await fill('#rplayed'), okTint, 'React played button');
    assert.equal(await fill('#rfav'), badTint, 'React favourite button');
    for (const sel of ['#cunfavButton', '#runplayed', '#runfav']) assert.equal(await fill(sel), 'rgba(0, 0, 0, 0)', `${sel} stays clear`);
  } finally {
    await close();
  }
});

test('keyboard focus on a card draws the McHub focus ring', async () => {
  const { p, close } = await render(page(`
    <div class="card portraitCard" tabindex="0" id="c"><div class="cardBox"><div class="cardScalable"><div class="cardPadder cardPadder-portrait"></div></div></div></div>`));
  try {
    await p.keyboard.press('Tab');
    await p.waitForTimeout(400); // let the 140ms border transition settle
    const s = await styles(p, '#c > .cardBox', ['outline-style', 'outline-width', 'outline-color', 'border-top-color']);
    assert.equal(s['outline-style'], 'solid');
    assert.equal(s['outline-width'], '2px');
    assert.equal(s['outline-color'], 'rgb(165, 180, 252)');
    assert.equal(s['border-top-color'], 'rgb(165, 180, 252)');
  } finally {
    await close();
  }
});

for (const engine of ['current', 'without :focus-visible']) {
  test(`TV layout: remote focus draws a 3px ring on cards, buttons, rows, tabs and dialog options (an engine ${engine === 'current' ? 'with' : 'without'} :focus-visible)`, async () => {
    // An engine without :focus-visible drops every rule whose selector list
    // names it; the TV layout's .show-focus rules are kept apart so they
    // survive it.
    const css = engine === 'current' ? theme : theme.replace(/:focus-visible/g, ':focus-unsupported');
    if (engine !== 'current') assert.notEqual(css, theme);
    const { p, close } = await render(page(`
      <button type="button" class="card portraitCard show-focus show-animation" id="card"><div class="cardBox cardBox-bottompadded"><div class="cardScalable"><div class="cardPadder cardPadder-portrait"></div></div></div></button>
      <button type="button" class="card backdropCard show-focus" id="visual"><div class="cardBox visualCardBox"><div class="cardScalable"><div class="cardPadder cardPadder-backdrop"></div></div></div></button>
      <button is="emby-button" class="emby-button raised show-focus" id="button">Play</button>
      <a class="navMenuOption show-focus" tabindex="0" id="nav"><span class="navMenuOptionText">Movies</span></a>
      <div class="listItem show-focus" tabindex="0" id="row"><div class="listItemBody">Episode</div></div>
      <div class="mainDetailButtons"><button is="emby-button" class="button-flat detailButton emby-button show-focus" id="detail"><span class="material-icons detailButton-icon check"></span></button></div>
      <div class="emby-tabs-slider"><button type="button" is="emby-button" class="emby-tab-button emby-button show-focus" id="tab"><div class="emby-button-foreground">Shows</div></button></div>
      <button class="paper-icon-button-light show-focus" id="icon"><span class="material-icons more_vert"></span></button>
      <div class="dialog"><label class="radio-label-block mdl-radio mdl-js-radio show-focus" id="option"><input type="radio" is="emby-radio" name="SortBy" class="mdl-radio__button" id="optionInput"><span class="radioButtonLabel mdl-radio__label">Name</span></label></div>`,
    { htmlClass: 'layout-tv', css }), { reducedMotion: 'reduce' });
    try {
      for (const [sel, ring] of [['#card', '#card > .cardBox'], ['#visual', '#visual > .cardBox'], ['#button', '#button'], ['#nav', '#nav'],
        ['#row', '#row'], ['#detail', '#detail'], ['#tab', '#tab'], ['#icon', '#icon'], ['#optionInput', '#option']]) {
        await p.focus(sel);
        // Reduced motion leaves every property a 1ms transition; let it end.
        await p.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
        const s = await styles(p, ring, ['outline-style', 'outline-color', 'outline-width']);
        assert.deepEqual([s['outline-style'], s['outline-color'], s['outline-width']], ['solid', 'rgb(165, 180, 252)', '3px'], `${sel} keeps a 3px focus ring`);
      }
    } finally {
      await close();
    }
  });
}

test('buttons: surface-2 secondary, accent-strong primary, weight 500, radius 6', async () => {
  const { p, close } = await render(page(`
    <button is="emby-button" class="raised emby-button" id="sec">Cancel</button>
    <button is="emby-button" class="raised button-submit emby-button" id="pri">Save</button>`));
  try {
    const sec = await styles(p, '#sec', ['background-color', 'border-top-left-radius', 'font-weight', 'color']);
    assert.equal(sec['background-color'], 'rgb(18, 24, 38)');
    assert.equal(sec['border-top-left-radius'], '6px');
    assert.equal(sec['font-weight'], '500');
    const pri = await styles(p, '#pri', ['background-color', 'color']);
    assert.equal(pri['background-color'], 'rgb(88, 86, 235)');
    assert.equal(pri.color, 'rgb(255, 255, 255)');
  } finally {
    await close();
  }
});

// Jellyfin's own hover rules, which apply on every device (from the dark
// display theme and the main stylesheet; MUI's are set back on touch screens
// by MUI itself).
const hoverUpstream = `<style>
  .paper-icon-button-light, .listItem, .button-link { background: transparent; border: 0; }
  .textActionButton { background: transparent; border: 0 !important; text-decoration: none; }
  .fab:hover, .raised:hover, a[data-role=button]:hover { background: #616161; }
  .button-submit:hover { background: #00729a; }
  .selectionCommandsPanel .paper-icon-button-light:not(:disabled):focus,
  .selectionCommandsPanel .paper-icon-button-light:not(:disabled):hover { background-color: #00729a; }
  .listItem:hover { background-color: hsla(0, 0%, 100%, .08); }
  .button-flat:hover, .button-link { color: #00a4dc; }
  .navMenuOption:hover { background: hsla(0, 0%, 100%, .08); }
  .emby-tab-button.show-focus:focus, .emby-tab-button:hover { color: #00a4dc; }
  .button-link:hover { text-decoration: underline; }
  .listItemImageButton:hover { background: rgba(0, 164, 220, .2); color: #00a4dc; transform: scale(1.2); }
  .textActionButton:hover { text-decoration: underline; }
  .cardOverlayContainer > .cardOverlayFab-primary:hover { transform: scale(1.4); }
  @media (hover: hover) and (pointer: fine) { .paper-icon-button-light:hover:not(:disabled) { background-color: rgba(0, 164, 220, .2); } }
</style>`;

const hoverMarkup = `
  <div id="away" style="height: 40px;">away</div>
  <div class="mainDrawer-scrollContainer" style="width: 260px;">
    <a class="navMenuOption" id="nav"><span class="material-icons navMenuOptionIcon movie"></span><span class="navMenuOptionText">Movies</span></a>
    <a class="navMenuOption navMenuOption-selected" id="navsel"><span class="material-icons navMenuOptionIcon tv"></span><span class="navMenuOptionText">Shows</span></a>
  </div>
  <div class="emby-tabs-slider"><button class="emby-tab-button" id="tab">Suggestions</button></div>
  <button is="emby-button" class="emby-button button-flat" id="flat">Flat</button>
  <button is="emby-button" class="emby-button raised" id="raised">Raised</button>
  <button is="emby-button" class="emby-button raised button-submit" id="submit">Save</button>
  <a class="button-link" id="link">Series name</a>
  <a id="plain">Plain link</a>
  <button class="textActionButton" id="textaction">Title</button>
  <button class="alphaPickerButton" id="alpha">A</button>
  <div class="listItem" id="row" style="width: 400px;">
    <div class="listItemImage"><button class="listItemImageButton paper-icon-button-light" id="rowplay"><span class="material-icons listItemImageButton-icon play_arrow"></span></button></div>
    <div class="listItemBody"><div class="listItemBodyText">Episode</div></div>
    <button class="listItemButton paper-icon-button-light" id="rowmore"><span class="material-icons more_vert"></span></button>
  </div>
  <div class="selectionCommandsPanel"><button class="paper-icon-button-light" id="selbtn"><span class="material-icons more_vert"></span></button></div>
  <div class="cardOverlayContainer" style="position: relative; width: 160px; height: 120px;">
    <button class="cardOverlayFab-primary paper-icon-button-light" id="fab" style="position: absolute; left: 50%; top: 50%;"><span class="material-icons cardOverlayButtonIcon play_arrow"></span></button>
  </div>
  <div class="cardOverlayButton-br"><button class="cardOverlayButton paper-icon-button-light" id="cardbtn"><span class="material-icons cardOverlayButtonIcon more_vert"></span></button></div>
  <div class="emby-scrollbuttons"><button class="emby-scrollbuttons-button paper-icon-button-light" id="scroll"><span class="material-icons chevron_right"></span></button></div>
  <div class="mainDetailButtons"><button is="emby-button" class="button-flat detailButton emby-button" id="detail"><span class="material-icons detailButton-icon more_horiz"></span></button></div>
  <div class="nowPlayingBar" style="position: static;"><button class="paper-icon-button-light mediaButton" id="npb"><span class="material-icons skip_next"></span></button></div>
  <button class="MuiButtonBase-root MuiIconButton-root" id="muiicon"><svg class="MuiSvgIcon-root" width="24" height="24"></svg></button>
  <button class="MuiButtonBase-root MuiButton-root MuiButton-contained MuiButton-containedPrimary" id="muicontained">Play</button>
  <button class="MuiButtonBase-root MuiButton-root MuiButton-text MuiButton-textPrimary" id="muitext">More</button>
  <ul class="MuiList-root"><li class="MuiButtonBase-root MuiMenuItem-root" tabindex="-1" id="muimenu">Sort</li></ul>
  <div class="MuiDrawer-paper"><div class="MuiButtonBase-root MuiListItemButton-root" id="muinav">Home</div></div>
  <div class="MuiPaper-root MuiCard-root" id="muicard" style="height: 40px;">Card</div>
  <input class="emby-input" id="input" value="Name">`;

const hoverTargets = ['#nav', '#navsel', '#tab', '#flat', '#raised', '#submit', '#link', '#plain', '#textaction', '#alpha',
  '#row', '#rowplay', '#rowmore', '#selbtn', '#fab', '#cardbtn', '#scroll', '#detail', '#npb', '#muiicon', '#muicontained',
  '#muitext', '#muimenu', '#muinav', '#muicard', '#input'];
const hoverProps = ['background-color', 'color', 'transform', 'text-decoration-line', 'border-top-color', 'opacity'];

test('hover looks follow a mouse: on a touch screen a tap leaves every control at rest, Jellyfin\'s own hover rules included', async () => {
  const { p, close } = await render(page(hoverMarkup, { upstreamHead: hoverUpstream }), {
    reducedMotion: 'reduce', hasTouch: true, viewport: { width: 900, height: 1400 }
  });
  try {
    assert.equal(await p.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches), false, 'a touch screen');
    const look = (sel) => p.$eval(sel, (el, props) => {
      const read = (node) => props.map((prop) => getComputedStyle(node).getPropertyValue(prop)).join(' | ');
      const icon = el.querySelector('.navMenuOptionIcon, .material-icons, svg');
      return icon ? `${read(el)} || ${read(icon)}` : read(el);
    }, hoverProps);
    for (const sel of hoverTargets) {
      await p.tap('#away');
      await p.evaluate(() => document.activeElement && document.activeElement.blur());
      const rest = await look(sel);
      await p.tap(sel);
      await p.evaluate(() => document.activeElement && document.activeElement.blur());
      await p.waitForTimeout(60); // let any 1ms transition finish
      assert.equal(await p.$eval(sel, (el) => el.matches(':hover')), true, `${sel} is hovered after the tap`);
      assert.equal(await look(sel), rest, `${sel} keeps its resting look after a tap`);
    }
  } finally {
    await close();
  }
});

test('hover looks follow a mouse: a mouse still gets the hover fills', async () => {
  const { p, close } = await render(page(hoverMarkup, { upstreamHead: hoverUpstream }), { reducedMotion: 'reduce', viewport: { width: 900, height: 1400 } });
  try {
    assert.equal(await p.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches), true, 'a mouse');
    const expected = {
      '#nav': ['background-color', 'rgb(14, 19, 29)'],
      '#navsel': ['background-color', 'rgba(99, 102, 241, 0.14)'],
      '#tab': ['color', 'rgb(241, 245, 249)'],
      '#flat': ['background-color', 'rgb(18, 24, 38)'],
      '#raised': ['background-color', 'rgb(24, 32, 50)'],
      '#submit': ['background-color', 'rgb(79, 70, 229)'],
      '#row': ['background-color', 'rgb(14, 19, 29)'],
      '#selbtn': ['background-color', 'rgb(24, 32, 50)'],
      '#detail': ['background-color', 'rgb(24, 32, 50)'],
      '#muiicon': ['background-color', 'rgb(18, 24, 38)'],
      '#muicontained': ['background-color', 'rgb(79, 70, 229)'],
      '#muinav': ['background-color', 'rgb(14, 19, 29)']
    };
    for (const [sel, [prop, value]] of Object.entries(expected)) {
      await p.hover(sel);
      await p.waitForTimeout(60); // let the 1ms transition finish
      assert.equal((await styles(p, sel, [prop]))[prop], value, `${sel} ${prop} under the mouse`);
    }
    await p.hover('#nav');
    await p.waitForTimeout(60);
    assert.equal((await styles(p, '#nav .navMenuOptionIcon', ['color'])).color, 'rgb(45, 212, 191)', 'the hovered row\'s icon takes its destination colour');
    await p.hover('#rowplay');
    assert.equal((await styles(p, '#rowplay', ['transform'])).transform, 'none', 'Jellyfin\'s zoom on the play disc stays off');
  } finally {
    await close();
  }
});

const detailButtonsMarkup = `
  <div class="mainDetailButtons" style="display: flex;">
    <button is="emby-button" type="button" class="button-flat btnPlay detailButton emby-button" id="play"><span class="material-icons detailButton-icon play_arrow"></span></button>
    <button is="emby-playstatebutton" type="button" class="button-flat btnPlaystate detailButton emby-button" id="played"><span class="material-icons detailButton-icon check playstatebutton-icon-played"></span></button>
    <button is="emby-playstatebutton" type="button" class="button-flat btnPlaystate detailButton emby-button" id="unplayed"><span class="material-icons detailButton-icon check playstatebutton-icon-unplayed"></span></button>
    <button is="emby-ratingbutton" type="button" class="button-flat btnUserRating detailButton emby-button" id="fav"><span class="material-icons detailButton-icon favorite ratingbutton-icon-withrating"></span></button>
    <button is="emby-ratingbutton" type="button" class="button-flat btnUserRating detailButton emby-button" id="unfav"><span class="material-icons detailButton-icon favorite"></span></button>
  </div>
  <div id="away" style="height: 40px;">away</div>`;

test('item page: Played and Favorite keep their state under the mouse and with focus, and their icons carry it without :has()', async () => {
  const okTint = 'rgba(52, 211, 153, 0.16)';
  const badTint = 'rgba(251, 113, 133, 0.15)';
  const ok = 'rgb(52, 211, 153)';
  const bad = 'rgb(251, 113, 133)';
  const okFg = 'rgb(167, 243, 208)';
  const fill = async (p, sel) => {
    await p.waitForTimeout(60); // let the 1ms transition finish
    return (await styles(p, sel, ['background-color']))['background-color'];
  };
  const iconColour = async (p, sel) => (await styles(p, `${sel} .detailButton-icon`, ['color'])).color;
  const { p, close } = await render(page(detailButtonsMarkup), { reducedMotion: 'reduce' });
  try {
    assert.deepEqual([await fill(p, '#played'), await fill(p, '#fav'), await fill(p, '#unplayed')], [okTint, badTint, 'rgb(18, 24, 38)']);
    assert.deepEqual([await iconColour(p, '#played'), await iconColour(p, '#fav'), await iconColour(p, '#unplayed')], [ok, bad, 'rgb(241, 245, 249)']);
    await p.hover('#played');
    assert.equal(await fill(p, '#played'), 'rgba(52, 211, 153, 0.24)', 'a hovered Played button keeps its green, a step brighter');
    await p.hover('#fav');
    assert.equal(await fill(p, '#fav'), 'rgba(251, 113, 133, 0.23)', 'a hovered Favorite button keeps its red, a step brighter');
    await p.hover('#unplayed');
    assert.equal(await fill(p, '#unplayed'), 'rgb(24, 32, 50)', 'other buttons step up to surface-3');
    // Remote focus outranks a state and its hover tint; the icon still shows the state.
    await p.$eval('#played', (el) => { el.classList.add('show-focus'); el.focus(); });
    await p.hover('#played');
    assert.equal(await fill(p, '#played'), 'rgb(88, 86, 235)', 'a focused Played button takes the focus fill');
    assert.equal(await iconColour(p, '#played'), okFg, 'and its icon stays high-contrast green');
  } finally {
    await close();
  }
  // An engine without :has() drops the tinted fills, but the icons still tell.
  const noHas = theme.replace(/:has\(/g, ':has-unsupported(');
  const old = await render(page(detailButtonsMarkup, { css: noHas }), { reducedMotion: 'reduce' });
  try {
    assert.equal(await fill(old.p, '#played'), 'rgb(18, 24, 38)', 'no tint without :has()');
    assert.deepEqual([await iconColour(old.p, '#played'), await iconColour(old.p, '#fav'), await iconColour(old.p, '#unplayed')], [ok, bad, 'rgb(241, 245, 249)']);
  } finally {
    await old.close();
  }
});

test('now playing page: play/pause is an accent disc with a plain glyph, not a white circle', async () => {
  // Upstream maps these icon classes to Material's filled-circle glyphs (e035, e038).
  // Upstream's sizing rules too; the icon box stands in for Material's 1em glyph cell.
  const icons = '<style>.material-icons.pause_circle_filled:before{content:"\\e035"}'
    + '.material-icons.play_circle_filled:before{content:"\\e038"}'
    + '.nowPlayingInfoButtons{display:flex;align-items:center;font-size:1.5em}'
    + '.paper-icon-button-light{display:inline-flex;align-items:center;box-sizing:border-box;border:0;padding:.556em}'
    + '.btnPlayPause{font-size:2em;padding:0}'
    + '.paper-icon-button-light>.material-icons{font-size:1.6695652174em;display:inline-block;width:1em;height:1em;line-height:1}</style>';
  const { p, close } = await render(page(`
    <div class="nowPlayingInfoButtons" id="row">
      <button is="paper-icon-button-light" class="btnPlayPause btnPlayStateCommand autoSize paper-icon-button-light" id="pp"><span class="material-icons pause_circle_filled" id="pause"></span></button>
      <button is="paper-icon-button-light" class="btnPlayPause btnPlayStateCommand autoSize paper-icon-button-light"><span class="material-icons play_circle_filled" id="play"></span></button>
    </div>
    <div class="nowPlayingBar"><button is="paper-icon-button-light" class="playPauseButton mediaButton paper-icon-button-light show-focus" id="dock"><span class="material-icons pause"></span></button></div>
    <main><div class="page libraryPage nowPlayingPage" style="height:300px"><div class="remoteControlContent" id="npc" style="height:100%"></div></div></main>`,
  { extraHead: icons }));
  try {
    const btn = await styles(p, '#pp', ['background-color', 'color', 'border-top-left-radius']);
    assert.equal(btn['background-color'], 'rgb(88, 86, 235)');
    assert.equal(btn.color, 'rgb(255, 255, 255)');
    assert.equal(btn['border-top-left-radius'], '50%');
    const glyphs = await p.evaluate(() => ['#pause', '#play']
      .map((s) => getComputedStyle(document.querySelector(s), '::before').content));
    assert.deepEqual(glyphs, ['""', '""'], 'the plain pause and play glyphs replace the filled circles');
    // The disc matches the circle stock draws: 20/24 of stock's icon box.
    const size = await p.evaluate(() => {
      const b = document.querySelector('#pp');
      const r = b.getBoundingClientRect();
      const s = getComputedStyle(b);
      const row = parseFloat(getComputedStyle(document.querySelector('#row')).fontSize);
      return {
        w: r.width, h: r.height, stockCircle: row * 2 * 1.6695652174 * 20 / 24,
        outer: r.width + parseFloat(s.marginLeft) + parseFloat(s.marginRight),
        outerH: r.height + parseFloat(s.marginTop) + parseFloat(s.marginBottom), stockBox: row * 2 * 1.6695652174,
      };
    });
    assert.ok(Math.abs(size.w - size.stockCircle) < 0.5 && Math.abs(size.h - size.stockCircle) < 0.5,
      `disc ${size.w}x${size.h} should match the stock circle, ${size.stockCircle.toFixed(2)}px`);
    // Its margins make up the rest of stock's button box, so the controls keep stock's layout.
    assert.ok(Math.abs(size.outer - size.stockBox) < 0.5 && Math.abs(size.outerH - size.stockBox) < 0.5,
      `disc plus margins ${size.outer}x${size.outerH} should match stock's button, ${size.stockBox.toFixed(2)}px`);
    // On phones the page is one screen tall: the inset under the app bar comes out of
    // that height instead of pushing the controls under the playlist bar.
    const npc = await p.evaluate(() => {
      const e = document.querySelector('#npc');
      return { h: e.getBoundingClientRect().height, pad: getComputedStyle(e).paddingTop };
    });
    assert.equal(npc.pad, '14.88px', 'the content starts 1rem under the app bar');
    assert.equal(npc.h, 300, 'the inset does not make the page taller than the screen');
    // Focus keeps the accent fill on both play buttons and adds the ring.
    await p.evaluate(() => document.querySelector('#pp').classList.add('show-focus'));
    for (const id of ['#pp', '#dock']) {
      await p.focus(id);
      await p.waitForTimeout(400);
      const f = await styles(p, id, ['background-color', 'color', 'outline-style']);
      assert.equal(f['background-color'], 'rgb(88, 86, 235)', `${id} keeps the accent fill when focused`);
      assert.equal(f.color, 'rgb(255, 255, 255)');
      assert.equal(f['outline-style'], 'solid');
    }
  } finally {
    await close();
  }
});

test('fields: sunken fill, control border, indigo focus outline', async () => {
  const { p, close } = await render(page(`
    <div class="inputContainer"><label class="inputLabel inputLabelUnfocused" for="i">User</label>
    <input is="emby-input" class="emby-input" id="i" type="text"></div>`));
  try {
    const s = await styles(p, '#i', ['background-color', 'border-top-color', 'border-top-width', 'border-top-left-radius']);
    assert.equal(s['background-color'], 'rgb(9, 12, 19)');
    assert.equal(s['border-top-color'], 'rgb(95, 113, 145)');
    assert.equal(s['border-top-width'], '1px');
    assert.equal(s['border-top-left-radius'], '6px');
    await p.focus('#i');
    await p.waitForTimeout(400);
    const f = await styles(p, '#i', ['border-top-color', 'outline-style', 'outline-color']);
    assert.equal(f['border-top-color'], 'rgb(165, 180, 252)');
    assert.equal(f['outline-style'], 'solid');
    assert.equal(f['outline-color'], 'rgb(165, 180, 252)');
  } finally {
    await close();
  }
});

test('select chevron sits inside the field, vertically centred, in every layout', async () => {
  for (const htmlClass of ['layout-desktop', 'layout-tv']) {
    const { p, close } = await render(page(`
      <div class="selectContainer" style="position:relative;width:400px">
        <label class="selectLabel" for="s">Display language</label>
        <select is="emby-select" class="emby-select emby-select-withcolor" id="s"><option>Auto</option></select>
        <div class="fieldDescription">Translating Jellyfin is an ongoing project.</div>
        <div class="selectArrowContainer"><span class="selectArrow material-icons keyboard_arrow_down"></span></div>
      </div>`, { htmlClass }));
    try {
      const arrow = await styles(p, '.selectArrowContainer', ['display']);
      assert.equal(arrow.display, 'none', `${htmlClass}: Jellyfin's offset arrow is hidden`);
      const sel = await styles(p, '#s', ['background-image', 'background-position-y', 'background-repeat', 'background-color']);
      assert.match(sel['background-image'], /^url\("data:image\/svg\+xml/, `${htmlClass}: chevron drawn in the field`);
      assert.equal(sel['background-position-y'], '50%');
      assert.equal(sel['background-repeat'], 'no-repeat');
      assert.equal(sel['background-color'], 'rgb(9, 12, 19)');
      await p.$eval('#s', (el) => { el.disabled = true; });
      assert.equal((await styles(p, '#s', ['background-image']))['background-image'], 'none', 'no chevron on a disabled select');
    } finally {
      await close();
    }
  }
});

test('MUI selects draw the same chevron as Jellyfin\'s own selects, not a filled triangle', async () => {
  const { p, close } = await render(page(`
    <div class="MuiInputBase-root MuiFilledInput-root MuiSelect-root" style="position: relative; width: 300px; height: 56px; background: #090c13;">
      <svg class="MuiSvgIcon-root MuiSvgIcon-fontSizeMedium MuiSelect-icon MuiSelect-iconFilled" focusable="false" aria-hidden="true" viewBox="0 0 24 24" data-testid="ArrowDropDownIcon"
        style="position: absolute; left: 100px; top: 10px; width: 48px; height: 48px;"><path d="M7 10l5 5 5-5z"></path></svg>
    </div>`, { upstreamHead: '<style>.MuiSvgIcon-root { fill: currentColor; }</style>' }));
  try {
    // At 48px one unit is 2px: the top's middle (12, 10.5) and the centre of
    // the old triangle (12, 12) stay empty; a side's middle (9.5, 12.5) is drawn.
    const origin = await p.$eval('.MuiSelect-icon', (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top]; });
    const at = (ux, uy) => rgbAt(p, Math.round(origin[0] + ux * 2), Math.round(origin[1] + uy * 2));
    const field = [9, 12, 19];
    assert.deepEqual(await at(12, 10.5), field, 'no top edge');
    assert.deepEqual(await at(12, 12), field, 'no filled triangle');
    assert.deepEqual(await at(9.5, 12.5), [162, 177, 198], 'a sloped side in fg-muted');
  } finally {
    await close();
  }
});

test('dialogs: overlay surface, 12px radius, popover shadow, flat canvas scrim', async () => {
  const { p, close } = await render(page(`
    <div class="dialogBackdrop dialogBackdropOpened"></div>
    <div class="dialogContainer"><div class="focuscontainer dialog formDialog opened">
      <div class="formDialogHeader"><h3 class="formDialogHeaderTitle">Edit</h3></div>
    </div></div>`));
  try {
    const d = await styles(p, '.dialog', ['background-color', 'border-top-left-radius', 'box-shadow']);
    assert.equal(d['background-color'], 'rgb(17, 22, 36)');
    assert.equal(d['border-top-left-radius'], '12px');
    assert.equal(d['box-shadow'], 'rgba(0, 0, 0, 0.9) 0px 24px 60px -20px');
    const b = await styles(p, '.dialogBackdrop', ['background-color', 'opacity']);
    assert.equal(b['background-color'], 'rgba(7, 9, 14, 0.7)', 'the scrim is the canvas, so the dimmed page keeps its hue');
    assert.equal(b.opacity, '1');
    const t = await styles(p, '.formDialogHeaderTitle', ['font-weight']);
    assert.equal(t['font-weight'], '600');
  } finally {
    await close();
  }
});

test('player OSD: transparent frames, flat header bar and dock island, no gradient', async () => {
  const { p, close } = await render(page(`
    <div class="skinHeader focuscontainer-x skinHeader-withBackground osdHeader"><div class="flex align-items-center flex-grow headerTop">
      <div class="headerLeft"><h3 class="pageTitle">The Quiet Harbor</h3></div><div class="headerRight"></div>
    </div></div>
    <div class="videoOsdBottom videoOsdBottom-maincontrols"><div class="osdControls">
      <div class="flex flex-direction-row align-items-center" dir="ltr">
        <div class="osdTextContainer startTimeText osdPositionText" style="margin:0 .25em 0 0">0:01</div>
        <div class="sliderContainer flex-grow" style="margin:.5em 0 .25em"></div>
        <div class="osdTextContainer endTimeText osdDurationText" style="margin:0 0 0 .25em">-1:51:59</div>
      </div>
      <div class="buttons focuscontainer-x"><button is="paper-icon-button-light" class="btnRewind autoSize paper-icon-button-light"><span class="xlargePaperIconButton material-icons fast_rewind"></span></button><button is="paper-icon-button-light" class="btnPause autoSize paper-icon-button-light"><span class="xlargePaperIconButton material-icons pause"></span></button></div>
    </div></div>`));
  try {
    const header = await styles(p, '.osdHeader', ['background-image', 'background-color', 'pointer-events']);
    assert.deepEqual([header['background-image'], header['background-color'], header['pointer-events']],
      ['none', 'rgba(0, 0, 0, 0)', 'none'], 'the header frame is transparent and lets clicks through');
    const bar = await styles(p, '.osdHeader .headerTop', ['background-color', 'border-top-left-radius', 'border-top-color']);
    assert.deepEqual([bar['background-color'], bar['border-top-left-radius'], bar['border-top-color']],
      ['rgba(12, 16, 24, 0.94)', '8px', 'rgba(148, 163, 184, 0.14)'], 'the classic header row is the dock surface');
    const frame = await styles(p, '.videoOsdBottom', ['background-image', 'background-color']);
    assert.equal(frame['background-image'], 'none');
    assert.equal(frame['background-color'], 'rgba(0, 0, 0, 0)');
    const dock = await styles(p, '.osdControls', ['background-color', 'border-top-left-radius', 'box-shadow', 'border-top-color']);
    assert.equal(dock['background-color'], 'rgba(12, 16, 24, 0.94)');
    assert.equal(dock['border-top-left-radius'], '8px');
    assert.equal(dock['box-shadow'], 'rgba(0, 0, 0, 0.9) 0px 24px 60px -20px');
    assert.equal(dock['border-top-color'], 'rgba(148, 163, 184, 0.14)');
    const btn = await styles(p, '.btnPause', ['min-width', 'min-height', 'border-top-left-radius']);
    assert.deepEqual([btn['min-width'], btn['min-height'], btn['border-top-left-radius']], ['44px', '44px', '6px']);
    const look = ['background-color', 'border-top-width', 'border-top-style', 'color'];
    const [pause, rewind] = [await styles(p, '.btnPause', look), await styles(p, '.btnRewind', look)];
    assert.deepEqual(pause, rewind, 'play/pause is a bare glyph like the rest of the dock, as in McHub');
    assert.equal(pause['background-color'], 'rgba(0, 0, 0, 0)');
    const pad = ['padding-left', 'padding-right'];
    const [start, end] = [await styles(p, '.startTimeText', pad), await styles(p, '.endTimeText', pad)];
    assert.deepEqual([start['padding-left'], end['padding-right']], ['4px', '4px'], 'both times sit 4px in from the dock edge');
    assert.deepEqual([start['padding-right'], end['padding-left']], ['0px', '0px']);
    await p.keyboard.press('Tab');
    const ring = await styles(p, '.btnRewind', ['outline-style', 'outline-width', 'outline-offset']);
    assert.deepEqual([ring['outline-style'], ring['outline-width'], ring['outline-offset']], ['solid', '2px', '-2px'],
      'keyboard focus draws the ring inside a dock button');
  } finally {
    await close();
  }
});

test('player top bar: the SyncPlay and Cast buttons sit behind a hairline, apart from the title', async () => {
  const { p, close } = await render(page(`
    <div class="MuiToolbar-root MuiToolbar-dense videoOsd-appBar" style="display: flex; align-items: center; gap: 8px;">
      <button class="MuiButtonBase-root MuiIconButton-root" id="back">&larr;</button>
      <p class="MuiTypography-root MuiTypography-body1" id="title">The Quiet Harbor (2017)</p>
      <div class="MuiBox-root" id="actions" style="display: flex;"><button class="MuiButtonBase-root MuiIconButton-root">S</button><button class="MuiButtonBase-root MuiIconButton-root">C</button></div>
    </div>
    <div class="MuiToolbar-root videoOsd-appBar" style="display: flex;"><div class="MuiBox-root" id="none"></div></div>`));
  try {
    const rule = await p.$eval('#actions', (el) => { const b = getComputedStyle(el, '::before'); return [b.content, b.width, b.height, b.backgroundColor]; });
    assert.deepEqual(rule, ['""', '1px', '24px', 'rgba(148, 163, 184, 0.24)']);
    const [title, first] = await p.$eval('#actions', (el) => [document.getElementById('title').getBoundingClientRect().right, el.firstElementChild.getBoundingClientRect().left]);
    assert.ok(first - title >= 20, `the first button starts ${first - title}px after the title`);
    assert.equal(await p.$eval('#none', (el) => getComputedStyle(el, '::before').content), 'none', 'no hairline without buttons');
  } finally {
    await close();
  }
});

test('subtitles move above the dock only while the controls show; their appearance is untouched', async () => {
  // Jellyfin keeps cached pages in the DOM and hides them with .hide; only the
  // player page that is showing may lift the captions.
  const fixture = ({ osdClass, viewport, stale = '', subtitleStyle = '' }) => render(page(`
    ${stale ? `<div id="videoOsdPage" class="page libraryPage hide"><div class="videoOsdBottom ${stale}"><div class="osdControls">x</div></div></div>` : ''}
    <div class="videoSubtitles"${subtitleStyle ? ` style="${subtitleStyle}"` : ''}><div class="videoSubtitlesInner" style="color:#ff0;background-color:rgba(0,0,0,.8);font-family:Arial">Did you hear that?</div></div>
    <div id="videoOsdPage" class="page libraryPage"><div class="videoOsdBottom ${osdClass}"><div class="osdControls">x</div></div></div>`), { viewport, reducedMotion: 'reduce' });
  const desktop = { width: 1440, height: 900 };
  for (const [label, opts, lift] of [
    ['controls showing', { osdClass: 'videoOsdBottom-maincontrols', viewport: desktop, subtitleStyle: 'bottom: 0px;' }, -118],
    ['controls showing on a phone', { osdClass: 'videoOsdBottom-maincontrols', viewport: { width: 390, height: 844 } }, -105],
    ['controls hidden', { osdClass: 'videoOsdBottom-maincontrols videoOsdBottom-hidden', viewport: desktop }, 0],
    ['controls hidden and removed', { osdClass: 'videoOsdBottom-maincontrols videoOsdBottom-hidden hide', viewport: desktop }, 0],
    ['a cached, hidden player page still holds a showing dock', {
      osdClass: 'videoOsdBottom-maincontrols videoOsdBottom-hidden hide', viewport: desktop, stale: 'videoOsdBottom-maincontrols' }, 0],
    ['captions anchored to the top', { osdClass: 'videoOsdBottom-maincontrols', viewport: desktop, subtitleStyle: 'top: 0px;' }, 0],
  ]) {
    const { p, close } = await fixture(opts);
    try {
      await p.waitForTimeout(50);
      const ty = await p.$eval('.videoSubtitles', (el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
      assert.equal(ty, lift, label);
      const inner = await styles(p, '.videoSubtitlesInner', ['color', 'background-color', 'font-family', 'text-shadow']);
      assert.deepEqual([inner.color, inner['background-color'], inner['text-shadow']], ['rgb(255, 255, 0)', 'rgba(0, 0, 0, 0.8)', 'none']);
      assert.equal(inner['font-family'], 'Arial', 'subtitle text keeps the font Jellyfin gives it');
    } finally {
      await close();
    }
  }
});

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`OSD and volume pill still fire transitionend (reduced motion: ${reducedMotion})`, async () => {
    const { p, close } = await render(page(`
      <div class="videoOsdBottom"><div class="osdControls">x</div></div>
      <div class="iconOsd volumeOsd"><span class="material-icons iconOsdIcon volume_up"></span><div class="iconOsdProgressOuter"><div class="iconOsdProgressInner" style="width:40%"></div></div></div>`), { reducedMotion });
    try {
      const fired = await p.evaluate(async () => {
        const wait = (el, cls) => new Promise((resolve) => {
          const timer = setTimeout(() => resolve(false), 2000);
          el.addEventListener('transitionend', () => { clearTimeout(timer); resolve(true); }, { once: true });
          requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add(cls)));
        });
        const osd = document.querySelector('.videoOsdBottom');
        const pill = document.querySelector('.iconOsd');
        return [await wait(osd, 'videoOsdBottom-hidden'), await wait(pill, 'iconOsd-hidden')];
      });
      assert.deepEqual(fired, [true, true]);
      const pill = await styles(p, '.iconOsd', ['backdrop-filter', 'border-top-left-radius']);
      assert.equal(pill['backdrop-filter'], 'none');
      assert.equal(pill['border-top-left-radius'], '8px');
    } finally {
      await close();
    }
  });
}

test('reduced motion shortens every theme transition to 1ms, including the !important ones', async () => {
  const markup = `
    <div class="skinHeader"><button class="headerButton paper-icon-button-light">h</button></div>
    <div class="videoOsdBottom"><div class="osdControls"><button class="paper-icon-button-light">p</button></div></div>
    <div class="iconOsd volumeOsd"></div>
    <div class="upNextContainer"></div>
    <div class="skip-button">Skip</div>
    <button class="emby-button raised">Play</button>
    <div class="card"><div class="cardBox">c</div></div>
    <div class="listItem">l</div>
    <div class="videoSubtitles">s</div>`;
  const selectors = ['.skinHeader .headerButton', '.videoOsdBottom', '.videoOsdBottom .paper-icon-button-light', '.iconOsd',
    '.upNextContainer', '.skip-button', '.emby-button', '.cardBox', '.listItem', '.videoSubtitles'];
  const durations = async (reducedMotion) => {
    const { p, close } = await render(page(markup), { reducedMotion });
    try {
      return await p.evaluate((sels) => Object.fromEntries(sels.map((sel) =>
        [sel, getComputedStyle(document.querySelector(sel)).transitionDuration])), selectors);
    } finally {
      await close();
    }
  };
  const normal = await durations('no-preference');
  assert.equal(normal['.videoOsdBottom'], '0.3s', 'the dock keeps its opacity fade normally');
  const reduced = await durations('reduce');
  for (const sel of selectors) {
    assert.ok(reduced[sel].split(',').every((d) => d.trim() === '0.001s'), `${sel}: ${reduced[sel]}`);
  }
});

test('reduced motion: fade-ins end at once and the SyncPlay icon holds still; selects and rows never grow on focus', async () => {
  const animated = `
    .backdropImageFadeIn { animation: backdrop-fadein .8s ease-in normal both; }
    @keyframes backdrop-fadein { from { opacity: 0; } to { opacity: 1; } }
    .syncPlayIconCircle.infinitePulse { animation: infinite-pulse 1.5s infinite; }
    @keyframes infinite-pulse { from { transform: scale(.95); } to { transform: scale(1); } }
    .spin { animation: spin 2s linear infinite; }
    @keyframes spin { to { transform: rotate(360deg); } }
    .emby-select-focusscale { transition: transform .18s ease-out !important; }
    .emby-select-focusscale:focus { transform: scale(1.04); z-index: 1; }
    .listItem-focusscale { transition: transform .2s ease-out; }
    .listItem-focusscale:focus { transform: scale(1.025); }`;
  const markup = `
    <div class="backdropContainer"><div class="backdropImage displayingBackdropImage backdropImageFadeIn"></div></div>
    <div class="syncPlayContainer"><div id="syncPlayIcon" class="syncPlayIconCircle infinitePulse" style="visibility: visible">
      <span class="primary-icon material-icons sync spin"></span></div></div>
    <div class="selectContainer"><select is="emby-select" class="emby-select-withcolor emby-select emby-select-focusscale"><option>A</option></select></div>
    <button type="button" class="listItem listItem-button listItem-focusscale show-focus" id="row"><div class="listItemBody">Episode</div></button>`;
  for (const reducedMotion of ['no-preference', 'reduce']) {
    const { p, close } = await render(page(markup, { upstreamHead: `<style>${animated}</style>` }), { reducedMotion });
    try {
      await p.focus('#row');
      await p.waitForTimeout(250);
      const rowScale = await p.$eval('#row', (el) => getComputedStyle(el).transform);
      await p.focus('.emby-select-focusscale');
      await p.waitForTimeout(250);
      const got = await p.evaluate((rowScale) => {
        const cs = (sel) => getComputedStyle(document.querySelector(sel));
        let ended = false;
        const fade = document.querySelector('.backdropImageFadeIn');
        return new Promise((resolve) => {
          fade.addEventListener('animationend', () => { ended = true; });
          // Re-run the fade so animationend can be seen.
          fade.classList.remove('backdropImageFadeIn');
          void fade.offsetWidth;
          fade.classList.add('backdropImageFadeIn');
          setTimeout(() => resolve({
            fadeDuration: cs('.backdropImageFadeIn').animationDuration,
            fadeEnded: ended,
            pulse: cs('.syncPlayIconCircle').animationPlayState,
            spin: cs('.syncPlayIconCircle .spin').animationPlayState,
            focusScale: cs('.emby-select-focusscale').transform,
            rowScale: rowScale
          }), 200);
        });
      }, rowScale);
      assert.equal(got.focusScale, 'none', 'a focused select keeps its size; the ring marks focus');
      assert.equal(got.rowScale, 'none', 'a focused row keeps its size');
      if (reducedMotion === 'reduce') {
        assert.equal(got.fadeDuration, '0.001s');
        assert.equal(got.fadeEnded, true, 'Jellyfin still gets the backdrop\'s animationend');
        assert.deepEqual([got.pulse, got.spin], ['paused', 'paused'], 'the SyncPlay icon holds still');
      } else {
        assert.equal(got.fadeDuration, '0.8s');
        assert.deepEqual([got.pulse, got.spin], ['running', 'running']);
      }
    } finally {
      await close();
    }
  }
});

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`Up Next and the skip button hide on their own fade, whatever happens inside them (reduced motion: ${reducedMotion})`, async () => {
    const { p, close } = await render(page(`
      <div class="upNextContainer upNextDialog">
        <h2 class="upNextDialog-nextVideoText">Next episode playing in <span class="upNextDialog-countdownText">10 seconds</span></h2>
        <h3 class="upNextDialog-title">Episode 2</h3>
        <div class="upNextDialog-buttons">
          <button type="button" is="emby-button" class="raised raised-mini btnStartNow upNextDialog-button emby-button">Start now</button>
          <button type="button" is="emby-button" class="raised raised-mini btnHide upNextDialog-button emby-button">Hide</button>
        </div>
      </div>
      <div class="skip-button-container"><button is="emby-button" class="skip-button emby-button">Skip intro<span class="material-icons skip_next" aria-hidden="true"></span></button></div>`), { reducedMotion });
    try {
      // What the theme lets move: the two cards fade their opacity, and nothing
      // inside them has a transition that could end first.
      const t = await p.evaluate(() => {
        const props = (el) => getComputedStyle(el).transitionProperty;
        const inside = [...document.querySelectorAll('.upNextContainer *, .skip-button *')];
        return {
          upNext: props(document.querySelector('.upNextContainer')),
          skip: props(document.querySelector('.skip-button')),
          inside: [...new Set(inside.map((el) => props(el)))]
        };
      });
      assert.deepEqual([t.upNext, t.skip, t.inside], ['opacity', 'opacity', ['none']]);

      // Jellyfin's upNextDialog: on Hide, wait once for transitionend on the
      // container and add .hide to the event's target.
      await p.evaluate(() => {
        const box = document.querySelector('.upNextContainer');
        document.querySelector('.btnHide').addEventListener('click', () => {
          box.addEventListener('transitionend', (e) => e.target.classList.add('hide'), { once: true });
          void box.offsetWidth;
          box.classList.add('upNextDialog-hidden');
        });
      });
      // A held mouse click: hover and press start the button's own state changes.
      await p.hover('.btnHide');
      await p.mouse.down();
      await p.waitForTimeout(300);
      await p.mouse.up();
      await p.waitForTimeout(700);
      const after = await p.evaluate(() => ({
        box: document.querySelector('.upNextContainer').classList.contains('hide'),
        button: document.querySelector('.btnHide').classList.contains('hide')
      }));
      assert.deepEqual(after, { box: true, button: false }, 'the card is hidden, not the button inside it');
    } finally {
      await close();
    }
  });
}

test('Jellyfin\'s own focus rules don\'t round the theme\'s corners or colour a clicked card', async () => {
  // Jellyfin 12.4's rules, verbatim apart from the fallbacks.
  const focusUpstream = `<style>
    .guide-date-tab-button.show-focus:focus{border-radius:.15em!important;transform:none!important}
    .listItem:focus{border-radius:.2em}
    .card:focus .cardBox.visualCardBox,.card:focus .cardBox:not(.visualCardBox) .cardScalable{border-color:var(--jf-palette-secondary-main,#00a4dc)!important;border-radius:.2em}
    .personCard .cardScalable{border:1px solid transparent;border-radius:50%!important}
  </style>`;
  const { p, close } = await render(page(`
    <div class="tvguide"><div class="guideDateTabsSlider"><button is="emby-button" class="guide-date-tab-button emby-tab-button show-focus">Mon</button></div></div>
    <div class="listItem listItem-border" tabindex="0">Row</div>
    <div class="itemsContainer" style="display: flex; gap: 40px; padding: 40px;">
      <button class="card backdropCard" style="width: 200px; border: 0; padding: 0; background: none;"><div class="cardBox visualCardBox"><div class="cardScalable"><div class="cardPadder-backdrop"></div></div><div class="cardText">Visual</div></div></button>
      <button class="card personCard" style="width: 120px; border: 0; padding: 0; background: none;"><div class="cardBox"><div class="cardScalable"><div class="cardPadder-square"></div></div></div></button>
    </div>
    <div id="away" style="height: 40px;">away</div>`, { upstreamHead: focusUpstream }));
  try {
    await p.focus('.guide-date-tab-button');
    const tab = await styles(p, '.guide-date-tab-button', ['border-top-left-radius']);
    assert.equal(tab['border-top-left-radius'], '6px', 'remote focus keeps the 6px chip corner');

    await p.focus('.listItem');
    const row = await styles(p, '.listItem', ['border-top-left-radius']);
    assert.equal(row['border-top-left-radius'], '0px', 'a focused row stays square');

    // A mouse click focuses the card without :focus-visible.
    await p.click('.backdropCard');
    await p.mouse.move(5, 5);
    await p.waitForTimeout(250);
    const clicked = await styles(p, '.backdropCard .visualCardBox', ['border-top-color', 'outline-style']);
    assert.deepEqual([clicked['border-top-color'], clicked['outline-style']], ['rgb(22, 29, 43)', 'none'],
      'a clicked visual card keeps its hairline and gets no ring');
    await p.click('.personCard');
    await p.mouse.move(5, 5);
    await p.waitForTimeout(250);
    const person = await styles(p, '.personCard .cardScalable', ['border-top-color']);
    assert.equal(person['border-top-color'], 'rgba(0, 0, 0, 0)', 'a clicked person card gets no accent ring');

    // Keyboard focus still marks the card.
    await p.focus('#away');
    await p.keyboard.press('Shift+Tab');
    await p.keyboard.press('Shift+Tab');
    await p.keyboard.press('Tab');
    await p.waitForTimeout(250);
    const keyed = await p.evaluate(() => {
      const el = document.activeElement;
      const box = el.querySelector('.visualCardBox');
      return { isCard: el.classList.contains('backdropCard'), border: box && getComputedStyle(box).borderTopColor, outline: box && getComputedStyle(box).outlineStyle };
    });
    assert.deepEqual(keyed, { isCard: true, border: 'rgb(165, 180, 252)', outline: 'solid' });
  } finally {
    await close();
  }
});

test('forced colours: buttons keep a border, the drawer and tabs keep their selection marks', async () => {
  const { p, close } = await render(page(`
    <div id="canvas" style="background-color: Canvas">x</div>
    <button is="emby-button" class="emby-button raised button-submit block">Sign in</button>
    <button is="emby-button" class="emby-button raised">Cancel</button>
    <div class="cardBox"><div class="cardScalable">c</div></div>
    <div class="skinHeader osdHeader"><div class="headerTop">t</div></div>
    <div class="MuiDrawer-paper"><div class="MuiListItemButton-root Mui-selected">Home</div></div>
    <div class="mainDrawer"><a class="navMenuOption navMenuOption-selected">Home</a></div>
    <div class="tvguide"><div class="programCell programCell-active" style="position: relative; display: flex; width: 200px; height: 40px;"><div class="guideProgramName" id="airing" style="position: relative; flex-grow: 1;">News</div></div></div>
    <div class="listItem" id="playing"><div class="listItemImage playlistIndexIndicatorImage"></div><div class="listItemBody">Departure Bell</div></div>
    <div class="MuiTabs-root"><span class="MuiTabs-indicator" id="tabbar" style="display: block; width: 60px; height: 2px;"></span></div>
    <div class="selectContainer"><select is="emby-select" class="emby-select-withcolor emby-select"><option>Auto</option></select></div>`), { forcedColors: 'active' });
  try {
    const select = await styles(p, '.emby-select-withcolor', ['background-image', 'appearance']);
    assert.deepEqual([select['background-image'], select.appearance], ['none', 'auto'],
      'forced colours can\'t recolour the SVG chevron, so selects show the browser\'s own arrow');
    for (const sel of ['.button-submit', '.emby-button.raised:not(.button-submit)', '.cardBox', '.skinHeader.osdHeader .headerTop']) {
      const b = await styles(p, sel, ['border-top-width', 'border-top-style']);
      assert.deepEqual([b['border-top-width'], b['border-top-style']], ['1px', 'solid'], sel);
    }
    const marks = await p.evaluate(() => {
      const canvas = getComputedStyle(document.getElementById('canvas')).backgroundColor;
      const mark = (sel) => getComputedStyle(document.querySelector(sel), '::before').backgroundColor;
      return { canvas, drawer: mark('.MuiDrawer-paper .Mui-selected'), legacy: mark('.navMenuOption-selected'),
        airing: mark('#airing'), playing: mark('#playing'), tab: getComputedStyle(document.getElementById('tabbar')).backgroundColor };
    });
    assert.notEqual(marks.drawer, marks.canvas, 'the modern drawer selection bar stays visible');
    assert.notEqual(marks.legacy, marks.canvas, 'the classic drawer selection bar stays visible');
    assert.notEqual(marks.airing, marks.canvas, 'the guide\'s on-air bar stays visible');
    assert.notEqual(marks.playing, marks.canvas, 'the playing track\'s bar stays visible');
    assert.notEqual(marks.tab, marks.canvas, 'the tab underline stays visible');
  } finally {
    await close();
  }
});

test('touch targets: 44px by default, 48px on a touch screen, 56px in the TV layout on either', async () => {
  for (const [label, htmlClass, opts, want] of [
    ['mouse', '', {}, '44px'],
    ['touch', '', { hasTouch: true }, '48px'],
    ['TV, mouse', 'layout-tv', {}, '56px'],
    ['TV, touch', 'layout-tv', { hasTouch: true }, '56px'],
  ]) {
    const { p, close } = await render(page('<p>x</p>', { htmlClass }), opts);
    try {
      const got = await p.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--ms-touch-target').trim());
      assert.equal(got, want, label);
    } finally {
      await close();
    }
  }
});

test('item page actions: the glyph fills about half the button, on the desktop and in the TV layout', async () => {
  const upstreamHead = `<style>
    .layout-tv { font-size: 125%; }
    .emby-button { font-size: inherit; font-family: inherit; }
    .mainDetailButtons { display: flex; font-size: 108%; }
    .detailButton { display: flex; flex-direction: column; align-items: center; justify-content: center; padding: .7em .8em !important; }
    .detailButton-icon { font-size: 1.6em !important; height: 1em; width: 1em; }
  </style>`;
  for (const htmlClass of ['layout-desktop', 'layout-tv']) {
    const { p, close } = await render(page(`
      <div class="mainDetailButtons">
        <button is="emby-button" class="button-flat btnPlay detailButton emby-button" id="play"><span class="material-icons detailButton-icon play_arrow"></span></button>
        <button is="emby-button" class="button-flat btnUserRating detailButton emby-button" id="fav"><span class="material-icons detailButton-icon favorite"></span></button>
      </div>`, { htmlClass, upstreamHead }));
    try {
      for (const id of ['play', 'fav']) {
        const [button, glyph] = await p.$eval(`#${id}`, (b) => [b.getBoundingClientRect().height, parseFloat(getComputedStyle(b.firstElementChild).fontSize)]);
        const share = glyph / button;
        assert.ok(share >= 0.45 && share <= 0.55, `${htmlClass} #${id}: a ${glyph}px glyph in a ${button}px button`);
      }
    } finally {
      await close();
    }
  }
});

test('list rows: the 60px thumbnail carries 18px badges with 14px glyphs; a poster keeps 24px ones', async () => {
  const upstreamHead = `<style>
    .indicator, .playedIndicator, .mediaSourceIndicator { display: flex; align-items: center; justify-content: center; }
    .indicatorIcon { font-size: 1.6em; height: auto; width: auto; }
    .MuiSvgIcon-root { width: 1em; height: 1em; font-size: 1.5rem; flex-shrink: 0; fill: currentColor; }
  </style>`;
  const check = '<svg class="MuiSvgIcon-root MuiSvgIcon-fontSizeMedium indicatorIcon" viewBox="0 0 24 24" data-testid="CheckIcon"><path d="M9 16.17 4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41z"></path></svg>';
  const { p, close } = await render(page(`
    <div class="listItem MuiListItem-root">
      <div class="listItemImage itemAction MuiBox-root" style="position: relative; width: 60px; height: 60px;">
        <div class="mediaSourceIndicator MuiBox-root" id="versions" style="position: absolute; top: 4px; left: 4px;">2</div>
        <div class="indicators listItemIndicators MuiBox-root" style="position: absolute; top: 5px; right: 5px;"><div class="playedIndicator indicator MuiBox-root" id="rowPlayed">${check}</div></div>
      </div>
    </div>
    <div class="card"><div class="cardBox"><div class="cardScalable" style="position: relative; width: 180px; height: 270px;">
      <div class="cardIndicators"><div class="playedIndicator indicator MuiBox-root" id="posterPlayed">${check}</div></div>
    </div></div></div>`, { upstreamHead }));
  try {
    const size = (sel) => p.$eval(sel, (el) => {
      const r = el.getBoundingClientRect(); const icon = el.querySelector('svg');
      return [Math.round(r.width), Math.round(r.height), icon ? Math.round(icon.getBoundingClientRect().width) : null];
    });
    assert.deepEqual(await size('#rowPlayed'), [18, 18, 14], 'the played tick on a row thumbnail');
    assert.deepEqual((await size('#versions')).slice(1, 2), [18], 'the version count on a row thumbnail');
    assert.ok((await size('#versions'))[0] >= 18, 'and it widens to fit its digits');
    assert.deepEqual((await size('#posterPlayed')).slice(0, 2), [24, 24], 'a poster keeps its 24px badge');
  } finally {
    await close();
  }
});

test('item page chips: the rating, the runtime and the quality facts are one filled chip style', async () => {
  // Jellyfin draws the rating with a border of its own.
  const upstreamHead = '<style>.mediaInfoOfficialRating { border: .09em solid currentColor; padding: 0 .6em; } .mediaInfoText { padding: .22em .5em; }</style>';
  const { p, close } = await render(page(`
    <div class="itemMiscInfo itemMiscInfo-primary">
      <div class="mediaInfoItem">2023</div><div class="mediaInfoItem">1h 55m</div>
      <div class="mediaInfoItem mediaInfoText mediaInfoOfficialRating" id="rating">PG-13</div>
      <div class="mediaInfoItem mediaInfoText" id="hd">HD</div>
    </div>`, { upstreamHead }));
  try {
    const look = async (sel) => {
      const s = await styles(p, sel, ['background-color', 'border-top-width', 'border-top-left-radius', 'height']);
      return [s['background-color'], s['border-top-width'], s['border-top-left-radius']];
    };
    const chip = ['rgb(18, 24, 38)', '0px', '4px'];
    assert.deepEqual(await look('#rating'), chip, 'the rating is a filled chip, not an outlined one');
    assert.deepEqual(await look('#hd'), chip, 'as are the quality facts');
  } finally {
    await close();
  }
});

test('item page facts: empty wrappers take no grid cell; a fact rendered straight into the group stays', async () => {
  const { p, close } = await render(page(`
    <div class="itemDetailsGroup">
      <div id="wrapped"><div class="detailsGroupItem"><div class="label">Genres</div><div class="content focuscontainer-x"><a class="button-link" href="#">Drama</a></div></div></div>
      <div id="empty"></div>
      <div id="noFact"><span></span></div>
      <div class="detailsGroupItem" id="direct"><div class="label">Studios</div><div class="content">Harbor Films</div></div>
    </div>`));
  try {
    const shown = await p.evaluate(() => Object.fromEntries(['wrapped', 'empty', 'noFact', 'direct'].map((id) => [id, getComputedStyle(document.getElementById(id)).display !== 'none'])));
    assert.deepEqual(shown, { wrapped: true, empty: false, noFact: false, direct: true });
  } finally {
    await close();
  }
});

test('sign-in panel: 420px surface-1 card with a 2px accent-strong top rule', async () => {
  const { p, close } = await render(page(`
    <div id="loginPage" class="page standalonePage backdropPage"><div class="padded-left padded-right padded-bottom-page margin-auto-y">
      <form class="manualLoginForm margin-auto-x">
        <div class="padded-left padded-right flex align-items-center justify-content-center"><h1 class="sectionTitle">Please sign in</h1></div>
        <button is="emby-button" type="submit" class="raised button-submit block emby-button"><span>Sign In</span></button>
      </form>
    </div></div>`));
  try {
    const f = await styles(p, '.manualLoginForm', ['max-width', 'background-color', 'border-top-width', 'border-top-color', 'border-top-left-radius', 'padding-top']);
    assert.equal(f['max-width'], '420px');
    assert.equal(f['background-color'], 'rgb(12, 16, 24)');
    assert.equal(f['border-top-width'], '1px');
    assert.equal(f['border-top-color'], 'rgb(22, 29, 43)');
    assert.equal(f['border-top-left-radius'], '12px');
    assert.equal(f['padding-top'], '32px');
    const bar = await p.$eval('.manualLoginForm', (el) => {
      const b = getComputedStyle(el, '::before');
      return [b.height, b.backgroundColor];
    });
    assert.deepEqual(bar, ['2px', 'rgb(88, 86, 235)']);
    const h = await styles(p, '.manualLoginForm .sectionTitle', ['font-weight']);
    assert.equal(h['font-weight'], '600');
  } finally {
    await close();
  }
});

const listItemUpstream = `<style>
  .listItem { display: flex; align-items: center; box-sizing: border-box; }
  .listItem-button { width: 100%; }
</style>`;

const actionSheetMarkup = `
  <div class="dialogBackdrop dialogBackdropOpened"></div>
  <div class="dialogContainer"><div class="focuscontainer dialog actionsheet-not-fullscreen actionSheet centeredDialog opened" style="position: fixed; margin: 0; left: 200px; top: 120px;">
    <div class="actionSheetContent"><div class="actionSheetScroller scrollY">
      <button is="emby-button" type="button" class="listItem listItem-button actionSheetMenuItem emby-button" data-id="resume"><div class="listItemBody actionsheetListItemBody"><div class="listItemBodyText actionSheetItemText">Resume from 12:04</div></div></button>
      <button is="emby-button" type="button" class="listItem listItem-button actionSheetMenuItem emby-button" data-id="delete"><span class="actionsheetMenuItemIcon listItemIcon listItemIcon-transparent material-icons delete" aria-hidden="true"></span><div class="listItemBody actionsheetListItemBody"><div class="listItemBodyText actionSheetItemText">Delete</div></div></button>
    </div></div>
  </div></div>`;

test('action sheet: menu corners, no scrim beside its button, rows inside the sheet, delete in the bad tone, focus ring', async () => {
  const { p, close } = await render(page(actionSheetMarkup, { upstreamHead: listItemUpstream }), { reducedMotion: 'reduce' });
  try {
    const sheet = await styles(p, '.actionSheet', ['border-top-left-radius']);
    assert.equal(sheet['border-top-left-radius'], '8px', 'menus have 8px corners');
    const scrim = await styles(p, '.dialogBackdrop', ['background-color']);
    assert.equal(scrim['background-color'], 'rgba(0, 0, 0, 0)', 'a menu opened beside its button leaves the page undimmed');
    const insets = await p.evaluate(() => {
      const box = document.querySelector('.actionSheetScroller').getBoundingClientRect();
      return [...document.querySelectorAll('.actionSheetMenuItem')].map((row) => {
        const r = row.getBoundingClientRect();
        return [Math.round(r.left - box.left), Math.round(box.right - r.right)];
      });
    });
    assert.deepEqual(insets, [[6, 6], [6, 6]], 'each full-width row is inset 6px on both sides, not pushed past the edge');
    const del = await styles(p, '[data-id="delete"]', ['color']);
    const icon = await styles(p, '[data-id="delete"] .actionsheetMenuItemIcon', ['color']);
    assert.deepEqual([del.color, icon.color], ['rgb(251, 113, 133)', 'rgb(251, 113, 133)']);
    await p.focus('[data-id="resume"]');
    await p.waitForTimeout(50);
    const f = await styles(p, '[data-id="resume"]', ['background-color', 'outline-style', 'outline-width', 'outline-color', 'outline-offset']);
    assert.deepEqual([f['background-color'], f['outline-style'], f['outline-width'], f['outline-color'], f['outline-offset']],
      ['rgba(99, 102, 241, 0.14)', 'solid', '2px', 'rgb(165, 180, 252)', '-2px'], 'the row Enter would choose is marked');
    await p.focus('[data-id="delete"]');
    await p.hover('[data-id="delete"]');
    await p.waitForTimeout(50);
    const delFocused = await styles(p, '[data-id="delete"]', ['color', 'background-color']);
    assert.equal(delFocused.color, 'rgb(251, 113, 133)', 'Delete keeps its tone when focused and hovered, like its icon');
  } finally {
    await close();
  }
  const touch = await render(page(actionSheetMarkup, { upstreamHead: listItemUpstream }), { hasTouch: true, viewport: { width: 412, height: 915 } });
  try {
    const row = await styles(touch.p, '[data-id="resume"]', ['min-height']);
    assert.equal(row['min-height'], '44px', 'touch rows meet the 44px target');
    await touch.p.hover('[data-id="resume"]');
    const under = await styles(touch.p, '[data-id="resume"]', ['background-color']);
    assert.equal(under['background-color'], 'rgba(0, 0, 0, 0)', 'the row under the finger does not look chosen');
  } finally {
    await touch.close();
  }
});

test('player menus open upwards from just above the dock while the player page shows', async () => {
  // Menus opened with border: true (SyncPlay's and Play On) get bordered rows.
  const rows = (n, rowClass = '') => Array.from({ length: n }, (_, i) => `<button class="listItem listItem-button actionSheetMenuItem${rowClass}">Track ${i + 1}</button>`).join('');
  const fixture = ({ pageClass = 'page', sheetClass = 'actionsheet-not-fullscreen', viewport, count = 3, rowClass = '' }) => render(page(`
    <div id="videoOsdPage" class="${pageClass}"><div class="videoOsdBottom videoOsdBottom-maincontrols"><div class="osdControls">x</div></div></div>
    <div class="dialogContainer"><div class="focuscontainer dialog ${sheetClass} actionSheet opened" style="position: fixed; margin: 0; left: 40px; top: 500px;">
      <div class="actionSheetContent"><div class="actionSheetScroller">${rows(count, rowClass)}</div></div>
    </div></div>`, { upstreamHead: listItemUpstream }), { viewport });
  const desktop = { width: 1440, height: 900 };
  const phone = { width: 390, height: 844 };
  const byButton = (r) => assert.equal(r.left, 40, "Jellyfin's horizontal placement is kept");
  for (const [label, opts, check, across = byButton] of [
    ['desktop: bottom edge 8px above the 118px dock clearance', { viewport: desktop }, (r) => assert.equal(r.bottom, 900 - 126)],
    ['phone: bottom edge 8px above the 105px dock clearance, end edge on the dock\'s', { viewport: phone },
      (r) => assert.equal(r.bottom, 844 - 113), (r) => assert.equal(r.right, 390 - 8)],
    ['phone, right to left: the end edge is the left one', { viewport: phone, dir: 'rtl' },
      (r) => assert.equal(r.bottom, 844 - 113), (r) => assert.equal(r.left, 8)],
    ['a long menu stops 16px short of the top', { viewport: desktop, count: 60 }, (r) => assert.deepEqual([r.top, r.bottom], [16, 900 - 126])],
    ['a cached, hidden player page leaves menus where Jellyfin put them', { viewport: desktop, pageClass: 'page hide' }, (r) => assert.equal(r.top, 500)],
    ['full-screen sheets (TV layout) are left alone', { viewport: desktop, sheetClass: 'actionsheet-fullscreen' }, (r) => assert.equal(r.top, 500)],
    ['the SyncPlay menu stays by its button in the top bar', { viewport: desktop, sheetClass: 'actionsheet-not-fullscreen syncPlayGroupMenu' }, (r) => assert.equal(r.top, 500)],
    ['the Play On menu (TV and legacy top bar) stays by its button', { viewport: desktop, rowClass: ' listItem-border' }, (r) => assert.equal(r.top, 500)],
  ]) {
    const { p, close } = await fixture(opts);
    try {
      if (opts.dir) await p.evaluate((dir) => { document.documentElement.dir = dir; }, opts.dir);
      const r = await p.$eval('.actionSheet', (el) => {
        const b = el.getBoundingClientRect();
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left), right: Math.round(b.right) };
      });
      check(r);
      across(r);
    } catch (err) {
      err.message = `${label}: ${err.message}`;
      throw err;
    } finally {
      await close();
    }
  }
});

test('chapter markers: muted notches, and the one at the very start is hidden under the thumb', async () => {
  const { p, close } = await render(page(`
    <div class="sliderMarkerContainer" style="position: relative; width: 600px; height: 8px;">
      <span class="sliderMarker" aria-hidden="true"></span><span class="sliderMarker" aria-hidden="true"></span><span class="sliderMarker" aria-hidden="true"></span>
    </div>`));
  try {
    // Set the way emby-slider does: style.left = `calc(${percent}% - ${width / 2}px)`.
    const seen = await p.evaluate(() => {
      const markers = [...document.querySelectorAll('.sliderMarker')];
      [[0, 'watched'], [0.5, 'watched'], [42.5, 'unwatched']].forEach(([pct, state], i) => {
        markers[i].style.left = `calc(${pct}% - 1px)`;
        markers[i].classList.add(state);
      });
      return markers.map((m) => [getComputedStyle(m).visibility, getComputedStyle(m).backgroundColor, getComputedStyle(m).height]);
    });
    assert.deepEqual(seen, [
      ['hidden', 'rgb(7, 9, 14)', '4px'],
      ['visible', 'rgb(7, 9, 14)', '4px'],
      ['visible', 'rgb(12, 16, 24)', '4px'],
    ]);
  } finally {
    await close();
  }
  // In the player the markers share a relative slider container with the
  // track, which runs through its middle; each marker centres on that line.
  const slider = await render(page(`
    <div class="sliderContainer" style="position: relative; width: 600px; height: 18px;">
      <div class="sliderMarkerContainer" style="position: absolute; left: 0; right: 0;"><span class="sliderMarker unwatched" style="left: calc(40% - 1px);"></span></div>
    </div>`, { upstreamHead: '<style>.sliderMarker { position: absolute; height: 12px; transform: translate3d(0, 25%, 0); width: 2px; }</style>' }));
  try {
    const centres = await slider.p.evaluate(() => {
      const c = document.querySelector('.sliderContainer').getBoundingClientRect();
      const m = document.querySelector('.sliderMarker').getBoundingClientRect();
      return [(c.top + c.bottom) / 2, (m.top + m.bottom) / 2];
    });
    assert.equal(centres[1], centres[0], 'a marker is centred on the track, not hung above it');
  } finally {
    await slider.close();
  }
});

test('episode rows: McHub cards; the image play button is an indigo play disc, in the corner on phones', async () => {
  const upstreamHead = `${listItemUpstream}<style>
    .vertical-list { display: flex; flex-direction: column; }
    .listItem-content { display: flex; align-items: center; width: 100%; }
    .listItemImage { display: flex; flex-shrink: 0; position: relative; }
    .listItemImage-large { height: 13vw; width: 19.5vw; margin-right: .75em; }
    .listItemIndicators { align-items: center; display: flex; position: absolute; right: .324em; top: .324em; }
    @media (max-width: 64em) {
      .listItemImage-large { height: 16vw; width: 22vw; }
      .listItemImageButton, .listItemIndicators { font-size: .6em !important; }
    }
    .listItemImageButton { align-self: center; background: rgba(0,0,0,.4); color: hsla(0,0%,100%,.6); display: flex; font-size: 1.6em; margin: auto; transition: .2s ease-out; }
    .listItemImageButton:hover { background: rgba(0,164,220,.2); color: #00a4dc; transform: scale(1.2); }
    .listItemImageButton-icon { align-items: center; border-radius: 100em; display: flex; justify-content: center; padding: .2em; }
  </style>`;
  const markup = page(`
    <div class="itemsContainer vertical-list">
      <div class="listItem listItem-largeImage listItem-withContentWrapper"><div class="listItem-content">
        <div class="listItemImage listItemImage-large itemAction"><div class="indicators listItemIndicators"><div class="playedIndicator indicator"><span class="material-icons indicatorIcon check" aria-hidden="true"></span></div></div><button is="paper-icon-button-light" class="listItemImageButton itemAction paper-icon-button-light" data-action="resume"><span class="material-icons listItemImageButton-icon play_arrow" aria-hidden="true"></span></button></div>
        <div class="listItemBody"><div class="listItemBodyText">1. The Lantern Keeper</div><div class="listItemBodyText secondary">47m</div></div>
      </div></div>
    </div>`, { upstreamHead });
  const { p, close } = await render(markup, { reducedMotion: 'reduce' });
  try {
    const row = await styles(p, '.listItem-largeImage', ['background-color', 'border-top-width', 'border-top-color', 'border-top-left-radius', 'padding-top']);
    assert.deepEqual([row['background-color'], row['border-top-width'], row['border-top-color'], row['border-top-left-radius'], row['padding-top']],
      ['rgb(12, 16, 24)', '1px', 'rgb(22, 29, 43)', '12px', '12px']);
    const title = await styles(p, '.listItemBody > .listItemBodyText:first-child', ['font-weight', 'color']);
    assert.deepEqual([title['font-weight'], title.color], ['600', 'rgb(241, 245, 249)']);
    const ratio = await p.$eval('.listItemImage-large', (el) => { const b = el.getBoundingClientRect(); return Math.round((b.width / b.height) * 100) / 100; });
    assert.equal(ratio, 1.78, 'the still keeps its 16:9 shape, uncropped');
    const btn = await styles(p, '.listItemImageButton', ['width', 'height', 'background-color', 'color', 'border-top-left-radius']);
    assert.deepEqual([btn.width, btn.height, btn['background-color'], btn.color, btn['border-top-left-radius']],
      ['44px', '44px', 'rgb(88, 86, 235)', 'rgb(255, 255, 255)', '50%'], "McHub's indigo play disc");
    await p.hover('.listItemImageButton');
    await p.waitForTimeout(50);
    const hover = await styles(p, '.listItemImageButton', ['background-color', 'color', 'transform']);
    assert.deepEqual([hover['background-color'], hover.color, hover.transform], ['rgb(79, 70, 229)', 'rgb(255, 255, 255)', 'none']);
  } finally {
    await close();
  }
  const phone = await render(markup, { reducedMotion: 'reduce', hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    const geo = await phone.p.evaluate(() => {
      const rect = (s) => document.querySelector(s).getBoundingClientRect();
      const img = rect('.listItemImage-large'); const btn = rect('.listItemImageButton'); const badge = rect('.playedIndicator');
      return {
        button: [Math.round(btn.width), Math.round(btn.height), Math.round(btn.left - img.left), Math.round(img.bottom - btn.bottom)],
        badge: [Math.round(badge.width), Math.round(badge.height), Math.round(img.right - badge.right), Math.round(badge.top - img.top)],
        apart: btn.right < badge.left && btn.top > badge.bottom,
        ratio: Math.round((img.width / img.height) * 100) / 100,
      };
    });
    assert.equal(geo.ratio, 1.78, 'phones: the still keeps its 16:9 shape too');
    assert.deepEqual(geo.button, [28, 28, 4, 4], 'phones: a 28px button 4px inside the bottom-left corner');
    assert.deepEqual(geo.badge, [20, 20, 4, 4], 'phones: a 20px badge 4px inside the top-right corner');
    assert.ok(geo.apart, 'the button and the badge sit diagonally apart');
    // An unplayed count widens to fit two digits; the played tick stays square.
    const count = await phone.p.evaluate(() => {
      document.querySelector('.listItemIndicators').insertAdjacentHTML('afterbegin', '<div class="countIndicator indicator" id="count">12</div>');
      const el = document.getElementById('count'); const b = el.getBoundingClientRect();
      return { cut: el.scrollWidth > el.clientWidth, height: Math.round(b.height), wider: b.width > 20 };
    });
    assert.deepEqual(count, { cut: false, height: 20, wider: true }, 'phones: a two-digit count is not cut');
    await phone.p.evaluate(() => document.getElementById('count').remove());
    // Right to left, the two swap sides (Jellyfin's own badge rule says right).
    await phone.p.evaluate(() => { document.documentElement.dir = 'rtl'; });
    const rtl = await phone.p.evaluate(() => {
      const rect = (s) => document.querySelector(s).getBoundingClientRect();
      const img = rect('.listItemImage-large'); const btn = rect('.listItemImageButton'); const badge = rect('.playedIndicator');
      return { button: [Math.round(img.right - btn.right), Math.round(img.bottom - btn.bottom)], badge: [Math.round(badge.left - img.left), Math.round(badge.top - img.top)] };
    });
    assert.deepEqual(rtl, { button: [4, 4], badge: [4, 4] }, 'right to left: the button at the bottom right, the badge at the top left');
  } finally {
    await phone.close();
  }
  // An engine without aspect-ratio keeps Jellyfin's 3:2 box instead of collapsing it.
  const noRatio = await render(page(markup.slice(markup.indexOf('<body>') + 6, markup.indexOf('</body>')).replace(/<style>[\s\S]*?<\/style>/, ''), {
    upstreamHead, css: theme.replace(/aspect-ratio/g, 'aspect-ratio-unsupported')
  }), { reducedMotion: 'reduce' });
  try {
    const box = await noRatio.p.$eval('.listItemImage-large', (el) => { const b = el.getBoundingClientRect(); return [Math.round((b.width / b.height) * 100) / 100, Math.round(b.height)]; });
    assert.equal(box[0], 1.5, "without aspect-ratio the still keeps Jellyfin's 3:2 box");
  } finally {
    await noRatio.close();
  }
});

test('links: help and description links are underlined in indigo; series and season links keep their heading colour and weight', async () => {
  const { p, close } = await render(page(`
    <div class="fieldDescription">Read <a href="#" id="doc">the subtitle guide</a> first.</div>
    <p><a class="MuiTypography-root MuiTypography-inherit MuiLink-root MuiLink-underlineAlways" href="#" id="mui">Help</a></p>
    <div class="nameContainer"><h1 class="parentName focuscontainer-x" id="title"><bdi><a is="emby-linkbutton" href="#" class="button-link itemAction emby-button" style="color: inherit;" id="titleLink">Harborlight</a></bdi></h1>
    <h3 class="parentName focuscontainer-x" id="h"><a is="emby-linkbutton" href="#" class="button-link emby-button" style="color: inherit;" id="series">The Quiet Harbor</a></h3></div>`, {
    upstreamHead: '<style>.emby-button { text-decoration: none; } .button-link:hover { text-decoration: underline; }</style>',
  }), { reducedMotion: 'reduce' });
  try {
    for (const id of ['#doc', '#mui']) {
      const a = await styles(p, id, ['color', 'text-decoration-line']);
      assert.deepEqual([a.color, a['text-decoration-line']], ['rgb(129, 140, 248)', 'underline'], id);
    }
    const heading = await styles(p, '#h', ['color']);
    const link = await styles(p, '#series', ['color', 'text-decoration-line']);
    assert.equal(link.color, heading.color, 'the series name keeps the heading colour');
    const title = await styles(p, '#titleLink', ['font-weight', 'font-size']);
    assert.deepEqual([title['font-weight'], title['font-size']], ['600', (await styles(p, '#title', ['font-size']))['font-size']],
      'a season or episode page title that is a link has the 600 weight of every item title');
    assert.equal(link['text-decoration-line'], 'none');
    await p.hover('#series');
    await p.waitForTimeout(50);
    const hover = await styles(p, '#series', ['text-decoration-line', 'text-decoration-color']);
    assert.deepEqual([hover['text-decoration-line'], hover['text-decoration-color']], ['underline', 'rgb(129, 140, 248)']);
  } finally {
    await close();
  }
});

test('sign-in user picker: three avatars a row in the 420px panel, whose footer holds the other actions', async () => {
  const user = (name) => `<button type="button" class="card squareCard scalableCard squareCard-scalable"><div class="cardBox cardBox-bottompadded">
    <div class="cardScalable visualCardBox-cardScalable"><div class="cardPadder cardPadder-square"></div><div class="cardContent"><div class="cardImage flex align-items-center justify-content-center defaultCardBackground"><span class="material-icons cardImageIcon person" aria-hidden="true"></span></div></div></div>
    <div class="cardFooter visualCardBox-cardFooter"><div class="cardText singleCardText cardTextCentered">${name}</div></div></div></button>`;
  const { p, close } = await render(page(`
    <div id="loginPage" class="page standalonePage backdropPage"><div class="padded-left padded-right padded-bottom-page margin-auto-y">
      <form class="manualLoginForm margin-auto-x hide"></form>
      <div class="visualLoginForm margin-auto-x"><h1>Who's watching?</h1>
        <div id="divUsers" class="itemsContainer padded-top vertical-wrap centered">${['Alex', 'Jordan', 'Sam'].map(user).join('')}</div>
      </div>
      <div class="readOnlyContent">
        <button is="emby-button" type="button" class="raised block btnManual emby-button"><span>Manual Login</span></button>
        <button is="emby-button" type="button" class="raised block btnForgotPassword emby-button"><span>Forgot Password</span></button>
      </div>
    </div></div>`));
  try {
    const g = await p.evaluate(() => {
      const r = (el) => el.getBoundingClientRect();
      const form = r(document.querySelector('.visualLoginForm'));
      const list = document.querySelector('#divUsers');
      const inner = list.clientWidth - parseFloat(getComputedStyle(list).paddingLeft) - parseFloat(getComputedStyle(list).paddingRight);
      const cards = [...list.children].map((c) => r(c));
      const buttons = [...document.querySelectorAll('.readOnlyContent .raised.block')].map((b) => r(b));
      return {
        formWidth: form.width,
        rows: new Set(cards.map((c) => Math.round(c.top))).size,
        cardWidths: cards.map((c) => Math.round(c.width * 10) / 10),
        expected: Math.round(((inner - 24) / 3) * 10) / 10,
        buttonInsets: buttons.map((b) => [Math.round(b.left - form.left), Math.round(form.right - b.right)]),
        title: getComputedStyle(document.querySelector('.visualLoginForm > h1')).textAlign,
      };
    });
    const footer = await p.evaluate(() => {
      const form = document.querySelector('.visualLoginForm'); const foot = document.querySelector('.readOnlyContent');
      const f = getComputedStyle(form); const o = getComputedStyle(foot);
      const b = getComputedStyle(foot, '::before');
      return {
        gap: Math.round(foot.getBoundingClientRect().top - form.getBoundingClientRect().bottom),
        width: Math.round(foot.getBoundingClientRect().width),
        fills: [f.backgroundColor, o.backgroundColor],
        seam: [f.borderBottomLeftRadius, f.borderBottomWidth, o.borderTopWidth, b.borderTopWidth, b.borderTopColor],
        sides: [o.borderLeftWidth, o.borderLeftColor, o.borderBottomWidth, o.borderBottomLeftRadius],
      };
    });
    assert.equal(g.formWidth, 420);
    assert.equal(g.rows, 1, 'three users share one row');
    assert.deepEqual(g.cardWidths, [g.expected, g.expected, g.expected]);
    assert.deepEqual(g.buttonInsets, [[33, 33], [33, 33]], 'inset by the panel border and padding, like the buttons inside it');
    assert.equal(g.title, 'start', 'the title starts at the panel edge, as in the manual form');
    assert.deepEqual([footer.gap, footer.width], [0, 420], 'the actions continue the panel, with no gap');
    assert.deepEqual(footer.fills, ['rgb(12, 16, 24)', 'rgb(12, 16, 24)']);
    assert.deepEqual(footer.seam, ['0px', '0px', '0px', '1px', 'rgb(22, 29, 43)'], 'one inset hairline between the form and its footer');
    assert.deepEqual(footer.sides, ['1px', 'rgb(22, 29, 43)', '1px', '12px'], 'the footer closes the panel');
  } finally {
    await close();
  }
});

test('sign-in on TV: the user picker and the manual form are one wider panel, so it keeps its width between steps', async () => {
  const { p, close } = await render(page(`
    <div id="loginPage" class="page standalonePage backdropPage"><div class="padded-left padded-right padded-bottom-page margin-auto-y">
      <form class="manualLoginForm margin-auto-x hide"><div class="inputContainer"><input is="emby-input" type="text" id="txtManualName"></div></form>
      <div class="visualLoginForm margin-auto-x"><h1>Who's watching?</h1>
        <div id="divUsers" class="itemsContainer padded-top vertical-wrap centered"><button type="button" class="card squareCard scalableCard"><div class="cardBox"></div></button></div>
      </div>
      <div class="readOnlyContent"><button is="emby-button" type="button" class="raised block btnManual emby-button"><span>Manual Login</span></button></div>
    </div></div>`, { htmlClass: 'layout-tv', upstreamHead: '<style>.layout-tv { font-size: 125%; }</style>' }), { viewport: { width: 1920, height: 1080 } });
  try {
    const measure = () => p.evaluate(() => {
      const shown = document.querySelector('.manualLoginForm:not(.hide), .visualLoginForm:not(.hide)');
      return {
        panel: Math.round(shown.getBoundingClientRect().width),
        footer: Math.round(document.querySelector('.readOnlyContent').getBoundingClientRect().width),
        em: Math.round(32 * parseFloat(getComputedStyle(shown).fontSize)),
      };
    });
    const users = await measure();
    await p.evaluate(() => {
      document.querySelector('.visualLoginForm').classList.add('hide');
      document.querySelector('.manualLoginForm').classList.remove('hide');
    });
    const manual = await measure();
    assert.equal(users.panel, users.em, 'the user picker is 32em wide');
    assert.ok(users.panel > 420, 'wider than the desktop panel, for 10-foot avatars');
    assert.deepEqual([manual.panel, manual.footer, users.footer], [users.panel, users.panel, users.panel], 'every step and its footer share the width');
  } finally {
    await close();
  }
});

test('alphabet rail: no panel behind the letters on a phone, a surface-1 panel elsewhere; on a touch phone each letter is a 24px-wide target', async () => {
  const muiToggle = '<style>.MuiButtonBase-root { box-sizing: border-box; padding: 0 4px; border: 0; font: inherit; }</style>';
  const letters = '#ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((l) => `<button class="MuiButtonBase-root MuiToggleButton-root MuiToggleButton-sizeSmall MuiToggleButtonGroup-grouped" value="${l}">${l}</button>`).join('');
  const rail = `
    <div class="mainAnimatedPage"><div class="padded-bottom-page">
      <div class="itemsContainer padded-right" id="grid"></div>
      <div class="alphaPicker-fixed-right">
        <div class="MuiPaper-root MuiPaper-elevation MuiPaper-rounded MuiPaper-elevation1" id="rail"><div class="MuiToggleButtonGroup-root MuiToggleButtonGroup-vertical" style="display: flex; flex-direction: column;">
          ${letters}
        </div></div>
      </div>
    </div></div>`;
  for (const [label, viewport, opts, bg, letter] of [
    ['phone, touch', { width: 390, height: 844 }, { hasTouch: true }, 'rgba(0, 0, 0, 0)', { width: 24, minHeight: '22.7407px', pad: '26px' }],
    ['short phone, touch', { width: 375, height: 667 }, { hasTouch: true }, 'rgba(0, 0, 0, 0)', { width: 24, minHeight: '20px', pad: '26px' }],
    ['phone, mouse', { width: 390, height: 844 }, {}, 'rgba(0, 0, 0, 0)', { pad: '22px' }],
    ['desktop', { width: 1440, height: 900 }, {}, 'rgb(12, 16, 24)', {}],
  ]) {
    const { p, close } = await render(page(rail, { upstreamHead: muiToggle }), { viewport, ...opts });
    try {
      const s = await styles(p, '#rail', ['background-color']);
      assert.equal(s['background-color'], bg, label);
      const box = await styles(p, '.MuiToggleButton-root', ['border-top-color']);
      assert.equal(box['border-top-color'], 'rgba(0, 0, 0, 0)', `${label}: letters have no box`);
      if (letter.pad) assert.equal((await styles(p, '#grid', ['padding-inline-end']))['padding-inline-end'], letter.pad, `${label}: the grid keeps clear of the rail`);
      if (letter.width) {
        // 27 letters of (100vh - 230px) / 27, from about 160px down, end some
        // 90px above the bottom of the screen, clear of the now playing bar.
        const got = await p.$$eval('.MuiToggleButton-root', (bs) => ({ w: Math.min(...bs.map((b) => b.getBoundingClientRect().width)),
          minHeight: getComputedStyle(bs[0]).minHeight }));
        assert.ok(got.w >= letter.width, `${label}: letters ${got.w}px wide`);
        assert.equal(got.minHeight.replace(/(\.\d{4})\d+/, '$1'), letter.minHeight, `${label}: letter height`);
      }
    } finally {
      await close();
    }
  }
});

test('filter panel: 6px below its button; its sections read as menu rows, with hairlines only around an open section', async () => {
  const upstreamHead = `<style>
    .MuiAccordion-root { border-radius: 4px; background-color: #1c1c1c; }
    .MuiAccordionSummary-root { display: flex; min-height: 48px; padding: 0 16px; background-color: rgba(255,255,255,.05); }
    .MuiAccordionSummary-content { display: flex; flex-grow: 1; margin: 12px 0; }
  </style>`;
  const section = (id, label) => `<div class="MuiPaper-root MuiPaper-elevation MuiPaper-rounded MuiPaper-elevation1 MuiAccordion-root MuiAccordion-rounded MuiAccordion-gutters" id="${id}">
    <div class="MuiButtonBase-root MuiAccordionSummary-root MuiAccordionSummary-gutters" role="button" tabindex="0"><div class="MuiAccordionSummary-content MuiAccordionSummary-contentGutters"><p class="MuiTypography-root MuiTypography-body1">${label}</p></div></div></div>`;
  const { p, close } = await render(page(`
    <div class="MuiPopover-root"><div class="MuiPaper-root MuiPaper-elevation MuiPaper-rounded MuiPaper-elevation8 MuiPopover-paper" style="max-height: 50%;">
      ${section('s1', 'Filters')}${section('s2', 'Genres')}${section('s3', 'Years')}${section('s4', 'Studios')}
    </div></div>
    <div class="MuiPopover-root MuiMenu-root"><div class="MuiPaper-root MuiPaper-elevation MuiPaper-rounded MuiPaper-elevation8 MuiPopover-paper MuiMenu-paper" id="menu"><ul role="menu"></ul></div></div>
    <div class="MuiPopover-root MuiMenu-root"><div class="MuiPaper-root MuiPaper-elevation MuiPaper-rounded MuiPaper-elevation8 MuiPopover-paper MuiMenu-paper" id="selectMenu"><ul role="listbox"></ul></div></div>`, { upstreamHead }));
  try {
    await p.evaluate(() => document.getElementById('s3').classList.add('Mui-expanded'));
    const gaps = [
      (await styles(p, '.MuiPopover-paper:not(.MuiMenu-paper)', ['margin-top']))['margin-top'],
      (await styles(p, '#menu', ['margin-top']))['margin-top'],
      (await styles(p, '#selectMenu', ['margin-top']))['margin-top'],
    ];
    assert.deepEqual(gaps, ['6px', '6px', '0px'], 'panels and dropdown menus float 6px below their button; select listboxes stay anchored');
    const first = await styles(p, '#s1', ['background-color', 'border-top-width', 'border-top-left-radius']);
    assert.deepEqual([first['background-color'], first['border-top-width'], first['border-top-left-radius']], ['rgba(0, 0, 0, 0)', '0px', '0px']);
    const second = await styles(p, '#s2', ['border-top-width', 'border-bottom-width']);
    assert.deepEqual([second['border-top-width'], second['border-bottom-width']], ['0px', '0px'], 'no hairline between closed sections');
    const open = await styles(p, '#s3', ['border-top-width', 'border-top-color', 'border-bottom-width']);
    assert.deepEqual([open['border-top-width'], open['border-top-color'], open['border-bottom-width']], ['1px', 'rgb(22, 29, 43)', '1px'], 'an open section is set off as a group');
    const label = await styles(p, '#s1 .MuiTypography-root', ['font-size']);
    assert.equal(label['font-size'], '13.392px', 'menu rows share one text size (0.9rem, 13.4px on the desktop)');
    const summary = await styles(p, '#s1 .MuiAccordionSummary-root', ['background-color', 'min-height']);
    assert.deepEqual([summary['background-color'], summary['min-height']], ['rgba(0, 0, 0, 0)', '40px']);
    const content = await styles(p, '#s1 .MuiAccordionSummary-content', ['margin-top']);
    assert.equal(content['margin-top'], '8px');
  } finally {
    await close();
  }
});

test('lyrics: the current line is primary text, sung lines muted, lines to come faint, all fully opaque', async () => {
  const upstreamHead = '<style>.futureLyric { opacity: .3; } .pastLyric { opacity: .7; }</style>';
  const { p, close } = await render(page(`
    <div class="lyricsContainer"><div class="lyricWrapper">
      <div class="lyricsLine dynamicLyric pastLyric" id="past">The harbour lights</div>
      <div class="lyricsLine dynamicLyric" id="now">are calling me home</div>
      <div class="lyricsLine dynamicLyric futureLyric" id="next">across the water</div>
    </div></div>`, { upstreamHead }));
  try {
    const lines = [];
    for (const id of ['#past', '#now', '#next']) {
      const s = await styles(p, id, ['color', 'opacity']);
      lines.push([s.color, s.opacity]);
    }
    assert.deepEqual(lines, [['rgb(162, 177, 198)', '1'], ['rgb(241, 245, 249)', '1'], ['rgb(141, 157, 179)', '1']]);
  } finally {
    await close();
  }
});

/** Names the guide colour a pixel shows: canvas, the indigo bar, the airing fill, or other. */
function guideColour(rgb) {
  const known = { canvas: [7, 9, 14], accent: [129, 140, 248], airing: [20, 22, 46] };
  const hit = Object.entries(known).find(([, want]) => want.every((v, i) => Math.abs(v - rgb[i]) <= 6));
  return hit ? hit[0] : `other rgb(${rgb.join(', ')})`;
}

/** Jellyfin 12.4's guide slide (livetv guide chunk, function D): a programme that
    began before the visible start has its name block moved by the share of the
    tile out of view, as a share of the block's own width, and shows a caret. */
const guideSlide = () => {
  const grid = document.getElementById('grid');
  const scrolled = grid.scrollLeft / grid.scrollWidth * 100;
  for (const cell of grid.querySelectorAll('.programCell')) {
    const left = parseFloat(cell.style.left); const width = parseFloat(cell.style.width);
    const pct = (Math.max(Math.min(scrolled, left + width), left) - left) / width * 100;
    const name = cell.querySelector('.guideProgramName'); const caret = cell.querySelector('.guide-programNameCaret');
    if (pct > 0 && pct <= 100) {
      name.style.transform = `translateX(${pct}%)`;
      caret.classList.remove('hide');
    } else {
      name.style.transform = 'none';
      caret.classList.add('hide');
    }
  }
};

// Jellyfin 12.4's own guide rules that the guide tests depend on.
const guideUpstream = `<style>
  .channelPrograms { box-sizing: border-box; contain: strict; display: flex; flex-direction: column; height: 4.42em; white-space: nowrap; }
  .programCell { align-items: center; background: transparent; border-style: solid; border-width: 0 0 0 1px; bottom: 0; color: inherit;
    contain: strict; display: flex; font: inherit; margin: 0 !important; outline: none !important; overflow: hidden; padding: 0 !important;
    position: absolute; text-align: left; top: 0; width: 100%; }
  .guideProgramName { contain: layout style paint; flex-grow: 1; overflow: hidden; padding: 0 .7em 0; position: relative; text-overflow: ellipsis; }
  .guide-programNameCaret, .guideProgramName { align-items: center; display: flex; }
  .guide-programNameCaret { font-size: 200%; justify-content: center; }
  .guideProgramNameText { font-weight: 400; margin: 0; overflow: hidden; text-overflow: ellipsis; }
  .guideProgramSecondaryInfo { align-items: center; display: flex; margin-top: .1em; }
</style>`;

test('guide: the programme on air carries an indigo hairline and start bar; focus draws the double ring', async () => {
  const { p, close } = await render(page(`
    <div class="tvguide"><div class="channelPrograms" style="position: relative; height: 80px;">
      <button type="button" class="programCell itemAction programCell-active" id="now" style="position: absolute; left: 0; width: 40%; height: 100%;"><div class="guideProgramName"><div class="guideProgramNameText">Evening News</div></div></button>
      <button type="button" class="programCell itemAction" id="later" style="position: absolute; left: 40%; width: 40%; height: 100%;"><div class="guideProgramName"><div class="guideProgramNameText">Harbour Lives</div></div></button>
    </div></div>`, { upstreamHead: guideUpstream }), { reducedMotion: 'reduce' });
  try {
    const on = await styles(p, '#now', ['outline-style', 'border-left-color', 'border-top-left-radius']);
    assert.equal(on['outline-style'], 'none');
    assert.deepEqual([on['border-left-color'], on['border-top-left-radius']], ['rgb(7, 9, 14)', '8px'], 'the gutter stays canvas; the corners are rounded all round');
    const airingAfter = await p.$eval('#now', (el) => {
      const a = getComputedStyle(el, '::after');
      return [a.borderTopWidth, a.borderTopColor, a.borderTopLeftRadius];
    });
    assert.deepEqual(airingAfter, ['1px', 'rgba(129, 140, 248, 0.22)', '6px'], 'concentric 6px indigo hairline inside the 2px canvas gutter');
    const bar = await p.$eval('#now', (el) => {
      const name = el.querySelector('.guideProgramName');
      const cs = getComputedStyle(name, '::before'); const b = el.getBoundingClientRect(); const n = name.getBoundingClientRect();
      return [cs.backgroundColor, cs.width, Math.round(parseFloat(cs.height)), Math.round(b.height - 4),
        [n.left - b.left, n.width - b.width]];
    });
    assert.deepEqual(bar.slice(0, 2), ['rgb(129, 140, 248)', '3px'], 'a 3px indigo bar at the start');
    assert.equal(bar[2], bar[3], 'the bar runs the tile height inside its gutter');
    assert.deepEqual(bar[4], [0, 0], 'the name block is exactly as wide as the tile, so Jellyfin\'s slide maps onto the tile');
    const tile = await p.$eval('#now', (el) => { const b = el.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.top), Math.round(b.top + b.height / 2)]; });
    const painted = [];
    for (let dx = 0; dx <= 5; dx++) painted.push(guideColour(await rgbAt(p, tile[0] + dx, tile[2])));
    assert.deepEqual(painted, ['canvas', 'canvas', 'accent', 'accent', 'accent', 'airing'], 'along the middle: the 2px gutter, the 3px bar, then the fill');
    assert.equal(guideColour(await rgbAt(p, tile[0] + 2, tile[1] + 2)), 'canvas', 'the bar follows the rounded corner');
    const later = await styles(p, '#later', ['outline-style']);
    assert.equal(later['outline-style'], 'none');
    await p.focus('#now');
    await p.waitForTimeout(50);
    const focused = await styles(p, '#now', ['outline-width', 'outline-color', 'outline-offset', 'background-color']);
    assert.deepEqual([focused['outline-width'], focused['outline-color'], focused['outline-offset'], focused['background-color']],
      ['2px', 'rgb(165, 180, 252)', '-2px', 'rgb(88, 86, 235)']);
    const frame = await p.$eval('#now', (el) => {
      const after = getComputedStyle(el, '::after'); const before = getComputedStyle(el.querySelector('.guideProgramName'), '::before');
      return [after.content, before.display];
    });
    assert.deepEqual(frame, ['none', 'none'], 'focused guide tile uses a clean inset ring with no dark trench; the start bar steps aside');
  } finally {
    await close();
  }
});

for (const reducedMotion of ['no-preference', 'reduce']) {
  test(`guide: a programme that began before the visible start keeps its start bar on screen and its title inside the tile (reduced motion: ${reducedMotion})`, async () => {
    // The grid shows 400px of a 2000px day and is scrolled 300px in, so the
    // first 300px of the 600px airing tile are out of view. Jellyfin then
    // slides the name block by that share of its width and shows the caret.
    const { p, close } = await render(page(`
      <div class="tvguide"><div class="programGrid" id="grid" style="width: 400px; overflow-x: auto; overflow-y: hidden;">
        <div class="channelPrograms" style="position: relative; width: 2000px; height: 80px;">
          <button type="button" class="programCell itemAction programCell-active" id="now" style="left: 0%; width: 30%;"><div class="guideProgramName" id="name"><div class="guide-programNameCaret hide"><span class="guideProgramNameCaretIcon">&lt;</span></div><div class="guideProgramNameText" id="title">The Lighthouse Keepers of the Northern Reach<div class="guideProgramSecondaryInfo"><span class="programSecondaryTitle" id="episode">An Episode Title Long Enough to Run Well Past the Tile</span></div></div></div></button>
        </div>
      </div></div>`, { upstreamHead: guideUpstream }), { reducedMotion });
    try {
      assert.ok(await p.evaluate(() => CSS.supports('animation-timeline: view()')), 'this Chromium ties animations to scrolling');
      await p.evaluate(() => { document.getElementById('grid').scrollLeft = 300; });
      await p.evaluate(guideSlide);
      // With reduced motion the slide is a 1ms transition; let it finish.
      await p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)));
      await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const got = await p.evaluate(() => {
        const g = document.getElementById('grid');
        const debug = `scrollLeft ${g.scrollLeft}/${g.scrollWidth}, transform ${document.getElementById('name').style.transform}`;
        const grid = g.getBoundingClientRect();
        const cell = document.getElementById('now').getBoundingClientRect();
        const name = document.getElementById('name');
        const bar = getComputedStyle(name, '::before');
        const title = document.getElementById('title');
        const episode = document.getElementById('episode');
        const visibleEnd = Math.min(cell.right, grid.right) - 2;
        return {
          debug,
          nameStart: name.getBoundingClientRect().left - grid.left,
          edge: [Math.round(grid.left), Math.round(grid.top + grid.height / 2)],
          bar: [bar.backgroundColor, bar.width],
          titleGap: Math.round(visibleEnd - title.getBoundingClientRect().right),
          titleCut: title.scrollWidth > title.clientWidth,
          titleEllipsis: getComputedStyle(title).textOverflow,
          episodeCut: episode.scrollWidth > episode.clientWidth,
          episodeEllipsis: getComputedStyle(episode).textOverflow,
          episodeGap: Math.round(visibleEnd - episode.getBoundingClientRect().right),
        };
      });
      assert.deepEqual(got.bar, ['rgb(129, 140, 248)', '3px'], 'the start bar is drawn');
      assert.ok(Math.abs(got.nameStart) < 0.5, `the name block meets the grid's visible edge (${got.nameStart}px in; ${got.debug})`);
      const painted = [];
      for (let dx = 0; dx <= 5; dx++) painted.push(guideColour(await rgbAt(p, got.edge[0] + dx, got.edge[1])));
      assert.deepEqual(painted, ['canvas', 'canvas', 'accent', 'accent', 'accent', 'airing'],
        'at the visible edge: a 2px canvas strip like the gutter of a tile that starts on screen, the 3px bar, then the fill');
      assert.ok(got.titleGap >= 8, `the title ends inside the tile, clear of its edge (${got.titleGap}px)`);
      assert.ok(got.titleCut && got.titleEllipsis === 'ellipsis', 'a title too long for the visible part ends in an ellipsis');
      assert.ok(got.episodeCut && got.episodeEllipsis === 'ellipsis' && got.episodeGap >= 8,
        `the episode line ends in an ellipsis inside the tile too (${got.episodeGap}px)`);
    } finally {
      await close();
    }
  });
}

test('guide: on a phone the channel column takes 18% of the screen; wider screens keep Jellyfin\'s widths', async () => {
  const upstreamHead = `<style>
    .channelsContainer, .guide-channelTimeslotHeader { width: 24vw; }
    @media (min-width: 31.25em) { .channelsContainer, .guide-channelTimeslotHeader { width: 16vw; } }
    @media (min-width: 50em) { .channelsContainer, .guide-channelTimeslotHeader { width: 14vw; } }
  </style>`;
  for (const [width, share] of [[390, 0.18], [600, 0.16], [1440, 0.14]]) {
    const { p, close } = await render(page(`
      <div class="tvguide"><div class="guide-headerTimeslots"><div class="guide-channelTimeslotHeader" id="corner"></div></div>
        <div class="guideVerticalScroller"><div class="channelsContainer" id="column"></div></div></div>`, { upstreamHead }), { viewport: { width, height: 800 } });
    try {
      for (const id of ['#column', '#corner']) {
        const got = await p.$eval(id, (el) => el.getBoundingClientRect().width);
        assert.ok(Math.abs(got - width * share) < 0.5, `${width}px screen, ${id}: ${got}px, not ${width * share}px`);
      }
    } finally {
      await close();
    }
  }
});

test('guide: every airing row\'s start bar lands on one line, 2px from the visible edge, whether its programme starts there or began earlier', async () => {
  // The grid shows 400px of a 2000px day, scrolled 300px (15%) in. Each row's
  // airing tile meets the visible edge differently: starting exactly there,
  // or with a tenth, a quarter or half of it out of view.
  const rows = [['start', 15, 15], ['tenth', 13.5, 15], ['quarter', 11.25, 15], ['half', 0, 30]];
  const { p, close } = await render(page(`
    <div class="tvguide"><div class="programGrid" id="grid" style="width: 400px; overflow-x: auto; overflow-y: hidden;">
      ${rows.map(([id, left, width]) => `<div class="channelPrograms" style="position: relative; width: 2000px; height: 80px;">
        <button type="button" class="programCell itemAction programCell-active" id="${id}" style="left: ${left}%; width: ${width}%;"><div class="guideProgramName"><div class="guide-programNameCaret hide"><span class="guideProgramNameCaretIcon">&lt;</span></div><div class="guideProgramNameText">Evening News</div></div></button>
      </div>`).join('')}
    </div></div>`, { upstreamHead: guideUpstream }), { reducedMotion: 'reduce' });
  try {
    await p.evaluate(() => { document.getElementById('grid').scrollLeft = 300; });
    await p.evaluate(guideSlide);
    await p.evaluate(() => Promise.all(document.getAnimations().filter((a) => a instanceof CSSTransition).map((a) => a.finished)));
    await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
    for (const [id] of rows) {
      const at = await p.evaluate((rowId) => {
        const grid = document.getElementById('grid').getBoundingClientRect(); const cell = document.getElementById(rowId).getBoundingClientRect();
        return [Math.round(grid.left), Math.round(cell.top + cell.height / 2)];
      }, id);
      const painted = [];
      for (let dx = 0; dx <= 5; dx++) painted.push(guideColour(await rgbAt(p, at[0] + dx, at[1])));
      assert.deepEqual(painted, ['canvas', 'canvas', 'accent', 'accent', 'accent', 'airing'], `${id}: 2px of canvas, the 3px bar, then the fill`);
    }
  } finally {
    await close();
  }
});

test('no stray edge hairlines; TV focus without zoom; the playing track and corner play buttons', async () => {
  const upstreamHead = `<style>
    .appfooter { position: fixed; left: 0; right: 0; bottom: 0; }
    .MuiAppBar-root { position: fixed; top: 0; left: 0; right: 0; display: flex; }
    .card.show-animation:focus > .cardBox { transform: scale(1.07); }
    .listItem { display: flex; align-items: center; }
    .cardOverlayButton-br { position: absolute; bottom: 0; right: 0; }
    .cardOverlayButtonIcon { border-radius: 100em; height: 1.5em !important; width: 1.5em !important; background-color: rgba(0,0,0,.7) !important; }
  </style>`;
  const { p, close } = await render(page(`
    <header class="MuiPaper-root MuiAppBar-root"></header>
    <div class="appfooter"></div>
    <button type="button" class="card show-animation show-focus" id="tvcard"><div class="cardBox">x</div></button>
    <div class="listItem listItem-border" id="playing"><div class="listItemImage playlistIndexIndicatorImage"></div><div class="listItemBody">Departure Bell</div></div>
    <div class="cardScalable" style="position: relative; width: 120px; height: 180px;"><div class="cardOverlayButton-br"><button class="cardOverlayButton cardOverlayButton-hover itemAction paper-icon-button-light" data-action="none" id="played"><span class="material-icons cardOverlayButtonIcon check"></span></button></div></div>
    <div class="cardContent" style="position: relative; width: 240px; height: 135px;">
      <button is="paper-icon-button-light" class="cardOverlayButton cardOverlayButton-br itemAction paper-icon-button-light" data-action="play" id="touchplay"><span class="material-icons cardOverlayButtonIcon play_arrow"></span></button>
      <button is="paper-icon-button-light" class="cardOverlayButton cardOverlayButton-br itemAction paper-icon-button-light" data-action="menu" id="touchmore" style="right: 60px;"><span class="material-icons cardOverlayButtonIcon more_vert"></span></button>
    </div>
    <div class="MuiButtonGroup-root cardOverlayButton-br" style="position: relative;">
      <button class="MuiButtonBase-root MuiIconButton-root paper-icon-button-light cardOverlayButton itemAction" data-action="play" id="gridplay">&#9654;</button>
      <button class="MuiButtonBase-root MuiIconButton-root paper-icon-button-light cardOverlayButton itemAction" data-action="menu" id="gridmore">&#8942;</button>
    </div>`,
  { htmlClass: 'layout-tv', upstreamHead }), { reducedMotion: 'reduce' });
  try {
    const edges = await p.evaluate(() => {
      const f = getComputedStyle(document.querySelector('.appfooter')); const h = getComputedStyle(document.querySelector('.MuiAppBar-root'));
      return [f.borderTopWidth, f.backgroundColor, h.borderBottomWidth];
    });
    assert.deepEqual(edges, ['0px', 'rgba(0, 0, 0, 0)', '0px'], 'an empty footer or app bar draws no line along the screen edge');
    await p.focus('#tvcard');
    await p.waitForTimeout(50);
    const tv = await styles(p, '#tvcard > .cardBox', ['transform', 'outline-style']);
    assert.deepEqual([tv.transform, tv['outline-style']], ['none', 'solid'], 'focus is the ring, not a 7% zoom into the neighbours');
    const row = await p.$eval('#playing', (el) => {
      const b = getComputedStyle(el, '::before');
      return [getComputedStyle(el).backgroundColor, b.backgroundColor, b.width];
    });
    assert.deepEqual(row, ['rgba(99, 102, 241, 0.14)', 'rgb(129, 140, 248)', '3px'], 'the playing track is the selected row');
    const eq = await styles(p, '#playing .playlistIndexIndicatorImage', ['background-color', 'border-top-left-radius']);
    assert.deepEqual([eq['background-color'], eq['border-top-left-radius']], ['rgba(99, 102, 241, 0.2)', '6px'], 'its equaliser sits on a rounded indigo tint, not a dark tile');
    const disc = ['width', 'height', 'border-top-left-radius', 'background-color', 'border-top-color', 'color'];
    const look = (s) => [s.width, s.height, s['border-top-left-radius'], s['background-color'], s['border-top-color'], s.color];
    const island = ['32px', '32px', '50%', 'rgba(12, 16, 24, 0.94)', 'rgba(148, 163, 184, 0.14)', 'rgb(241, 245, 249)'];
    const indigo = ['32px', '32px', '50%', 'rgb(88, 86, 235)', 'rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)'];
    assert.deepEqual(look(await styles(p, '#played .cardOverlayButtonIcon', disc)), island, 'a 32px round island, not a dark square');
    assert.deepEqual(look(await styles(p, '#touchplay .cardOverlayButtonIcon', disc)), indigo, "a touch card's Play is McHub's indigo play disc");
    assert.deepEqual(look(await styles(p, '#touchmore .cardOverlayButtonIcon', disc)), island, 'More stays an island');
    assert.deepEqual(look(await styles(p, '#gridplay', disc)), indigo, "the library grid's Play is the indigo disc too");
    assert.deepEqual(look(await styles(p, '#gridmore', disc)), island, "and the grid's More stays an island");
    await p.hover('#touchplay');
    await p.waitForTimeout(50);
    const hovered = await p.$eval('#touchplay', (el) => [getComputedStyle(el).backgroundColor, getComputedStyle(el.firstElementChild).backgroundColor]);
    assert.deepEqual(hovered, ['rgba(0, 0, 0, 0)', 'rgb(79, 70, 229)'], 'on hover the disc deepens and its 44px target stays clear');
  } finally {
    await close();
  }
});

test('cards in a row share one height when their titles wrap differently', async () => {
  const upstreamHead = `<style>
    .vertical-wrap { display: flex; flex-direction: row; flex-wrap: wrap; }
    .cardScalable { position: relative; }
    .cardPadder-portrait { padding-bottom: 150%; }
  </style>`;
  const card = (footer) => `<div class="card portraitCard" style="width: 180px;"><div class="cardBox cardBox-bottompadded">
    <div class="cardScalable"><div class="cardPadder cardPadder-portrait"></div></div>
    <div class="cardFooter">${footer}</div></div></div>`;
  const { p, close } = await render(page(`
    <div class="itemsContainer vertical-wrap">
      ${card('<div class="cardText cardText-first"><bdi>Arrival</bdi></div>')}
      ${card('<div class="cardText cardText-first"><bdi>Arrival</bdi></div><div class="cardText cardText-secondary"><bdi>2016</bdi></div>')}
    </div>`, { upstreamHead }));
  try {
    const heights = await p.$$eval('.cardBox', (boxes) => boxes.map((b) => Math.round(b.getBoundingClientRect().height)));
    assert.equal(heights[0], heights[1], `card boxes ${heights.join(' / ')}`);
  } finally {
    await close();
  }
});

test('focus rings: a menu row draws its ring inside the row, a button outside it', async () => {
  const { p, close } = await render(page(`
    <ul class="MuiList-root MuiMenu-list"><li class="MuiButtonBase-root MuiMenuItem-root Mui-focusVisible" tabindex="0" id="row">Shows</li></ul>
    <button class="MuiButtonBase-root MuiButton-root MuiButton-text Mui-focusVisible" id="btn">Play</button>`));
  try {
    const ring = ['outline-style', 'outline-width', 'outline-color', 'outline-offset'];
    const [row, btn] = [await styles(p, '#row', ring), await styles(p, '#btn', ring)];
    assert.deepEqual(ring.map((k) => row[k]), ['solid', '2px', 'rgb(165, 180, 252)', '-2px'], 'inside the row, so it does not spill over the rows next to it');
    assert.deepEqual(ring.map((k) => btn[k]), ['solid', '2px', 'rgb(165, 180, 252)', '2px'], 'with a gap outside a button');
  } finally {
    await close();
  }
});

test('channel cards: the play button centres on the logo; in the TV and legacy layouts the footer insets the text once', async () => {
  const upstreamHead = `<style>
    .cardScalable { position: relative; }
    .cardPadder-square { padding-bottom: 100%; }
    .cardContent, .cardOverlayContainer { position: absolute; inset: 0; }
    .cardOverlayFab-primary { position: absolute; top: 50%; left: 50%; }
    .cardFooter { padding: .3em .3em .5em; position: relative; }
  </style>`;
  // Markup as Jellyfin 12.4 renders it: React cards in the default layout,
  // cardBuilder cards (cardLayout: true, so a footer) in the TV layout.
  const { p, close } = await render(page(`
    <div class="card squareCard card-hoverable" data-type="TvChannel" style="width: 240px;"><div class="cardBox cardBox-bottompadded">
      <div class="cardScalable" id="logo"><div class="cardPadder cardPadder-square"></div><div class="cardContent"><div class="cardImageContainer coveredImage coveredImage-contain"></div></div>
        <div class="cardOverlayContainer itemAction"><a class="cardImageContainer" href="#/"></a><button class="MuiButtonBase-root MuiIconButton-root paper-icon-button-light cardOverlayButton cardOverlayButton-hover itemAction cardOverlayFab-primary" data-action="play" id="fab">P</button></div></div>
      <div class="cardText cardTextCentered cardText-first"><a class="itemAction textActionButton" href="#/">101 Meridian News</a></div>
      <div class="cardText cardText-secondary">Meridian Tonight</div>
    </div></div>
    <button class="card squareCard show-focus" data-type="TvChannel" style="width: 240px;" id="tv"><div class="cardBox visualCardBox">
      <div class="cardScalable"><div class="cardPadder cardPadder-square"></div><div class="cardImageContainer coveredImage cardContent"></div></div>
      <div class="cardFooter"><div class="cardText cardText-first"><bdi>101 Meridian News</bdi></div><div class="cardText cardText-secondary"><bdi>Meridian Tonight</bdi></div></div>
    </div></button>`, { upstreamHead }));
  try {
    const centre = await p.evaluate(() => {
      const c = (s) => { const b = document.querySelector(s).getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
      const [fab, logo] = [c('#fab'), c('#logo')];
      return [Math.round(Math.abs(fab[0] - logo[0])), Math.round(Math.abs(fab[1] - logo[1]))];
    });
    assert.deepEqual(centre, [0, 0], 'the play button sits on the middle of the logo');
    const box = await styles(p, '#tv .cardBox', ['display', 'padding-bottom']);
    assert.deepEqual([box.display, box['padding-bottom']], ['block', '0px'], 'the footer stacks under the logo like any card footer');
    const text = await p.evaluate(() => {
      const t = document.querySelector('#tv .cardText-first'); const f = document.querySelector('#tv .cardFooter');
      return [getComputedStyle(t).paddingLeft, Math.round(t.getBoundingClientRect().left - f.getBoundingClientRect().left), Math.round(parseFloat(getComputedStyle(f).paddingLeft))];
    });
    assert.equal(text[0], '0px', 'no second inset on the text');
    assert.equal(text[1], text[2], "the text starts at the footer's padding");
  } finally {
    await close();
  }
});

test('titles drawn over the artwork keep an 8px inset from the edges', async () => {
  const { p, close } = await render(page(`
    <div class="card backdropCard" style="width: 300px;"><div class="cardBox"><div class="cardScalable" style="position: relative;">
      <div class="cardPadder cardPadder-backdrop" style="padding-bottom: 56.25%;"></div>
      <div class="innerCardFooter" style="position: absolute; left: 0; right: 0; bottom: 0;"><div class="cardText cardTextCentered cardText-first" id="title"><bdi>Movies</bdi></div></div>
    </div></div></div>`));
  try {
    const t = await styles(p, '#title', ['padding-left', 'padding-right']);
    assert.deepEqual([t['padding-left'], t['padding-right']], ['8px', '8px']);
  } finally {
    await close();
  }
});

test('touch screens: app-bar library links keep a 44px target; with a mouse they are 32px pills', async () => {
  const bar = `
    <header class="MuiPaper-root MuiAppBar-root MuiAppBar-positionFixed"><div class="MuiToolbar-root MuiToolbar-dense">
      <a class="MuiButtonBase-root MuiButton-root MuiButton-text MuiButton-textInherit MuiButton-sizeLarge MuiButton-textSizeLarge" href="#/" id="home"><span class="MuiButton-startIcon MuiButton-iconSizeLarge"><img style="max-height:1.25em;max-width:1.25em;width:28px;height:28px" alt=""></span>McJove</a>
      <a class="MuiButtonBase-root MuiButton-root MuiButton-text MuiButton-textInherit MuiButton-sizeMedium MuiButton-textSizeMedium" href="#/" id="link">Shows</a>
      <div class="MuiButtonGroup-root MuiButtonGroup-text"><button class="MuiButtonBase-root MuiButton-root MuiButton-text MuiButton-sizeMedium MuiButtonGroup-grouped" id="arrow">&lt;</button></div>
    </div></header>`;
  const upstreamHead = '<style>.MuiButtonBase-root { display: inline-flex; align-items: center; } .MuiButton-textSizeLarge { padding: 8px 11px; }</style>';
  for (const [label, opts, height] of [['touch', { hasTouch: true, viewport: { width: 1024, height: 768 } }, 44], ['mouse', {}, 32]]) {
    const { p, close } = await render(page(bar, { upstreamHead }), opts);
    try {
      for (const sel of ['#home', '#link']) {
        const box = await p.$eval(sel, (el) => {
          const cs = getComputedStyle(el);
          return {
            height: Math.round(el.getBoundingClientRect().height),
            paddingTop: cs.paddingTop,
            paddingBottom: cs.paddingBottom,
            paddingLeft: cs.paddingLeft,
            paddingRight: cs.paddingRight,
          };
        });
        assert.equal(box.height, height, `${label} ${sel}`);
        assert.equal(box.paddingTop, '0px', `${label} ${sel} paddingTop`);
        assert.equal(box.paddingBottom, '0px', `${label} ${sel} paddingBottom`);
        assert.equal(box.paddingLeft, '8px', `${label} ${sel} paddingLeft`);
        assert.equal(box.paddingRight, '8px', `${label} ${sel} paddingRight`);
      }
      const imgH = await p.$eval('#home img', (el) => Math.round(el.getBoundingClientRect().height));
      assert.ok(imgH <= 20, `${label} #home img height ${imgH} <= 20`);
    } finally {
      await close();
    }
  }
});

test('library toolbar (12.4 default layout): Shuffle takes the square footprint of Filter, Sort and View', async () => {
  const muiButtons = `<style>
    .MuiButtonGroup-root { display: inline-flex; }
    .MuiButton-root { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 64px; padding: 6px 16px; border: 0; font: inherit; line-height: 1.75; }
    .MuiButton-text { padding: 6px 8px; }
    .MuiButtonGroup-grouped { min-width: 40px; }
    .MuiSvgIcon-root { width: 1em; height: 1em; font-size: 1.5rem; flex-shrink: 0; }
  </style>`;
  const icon = '<svg class="MuiSvgIcon-root" viewBox="0 0 24 24"><path d="M4 4h16v16H4z"></path></svg>';
  const grouped = (variant, extra, id, body) => `<button class="MuiButtonBase-root MuiButton-root MuiButton-${variant} MuiButton-sizeMedium MuiButtonGroup-grouped MuiButtonGroup-groupedHorizontal ${extra}" id="${id}">${body}</button>`;
  const { p, close } = await render(page(`
    <header class="MuiPaper-root MuiAppBar-root MuiAppBar-positionFixed"><div class="MuiToolbar-root MuiToolbar-dense" style="display: flex; align-items: center;">
      <div class="MuiButtonGroup-root MuiButtonGroup-contained MuiButtonGroup-horizontal">
        ${grouped('contained MuiButton-containedPrimary', 'MuiButtonGroup-firstButton', 'playall', `${icon}Play All`)}
        ${grouped('contained MuiButton-containedPrimary', 'MuiButtonGroup-lastButton', 'shuffle', icon)}
      </div>
      <div class="MuiButtonGroup-root MuiButtonGroup-text MuiButtonGroup-horizontal">
        ${grouped('text MuiButton-textInherit', 'MuiButtonGroup-firstButton', 'filter', icon)}
        ${grouped('text MuiButton-textInherit', 'MuiButtonGroup-lastButton', 'sort', icon)}
      </div>
    </div></header>`, { upstreamHead: muiButtons }));
  try {
    const box = (sel) => p.$eval(sel, (el) => { const r = el.getBoundingClientRect(); return [Math.round(r.width), Math.round(r.height)]; });
    for (const size of ['Medium', 'Small']) {
      // Phones get the small toolbar: MUI's small text buttons are 5px from their edges.
      await p.$$eval('.MuiButton-root', (bs, size) => bs.forEach((b) => {
        b.className = b.className.replace(/MuiButton-size\w+/, `MuiButton-size${size}`);
        b.style.padding = size === 'Small' && b.classList.contains('MuiButton-text') ? '4px 5px' : '';
      }), size);
      const [shuffle, filter] = [await box('#shuffle'), await box('#filter')];
      assert.deepEqual(shuffle, filter, `${size}: Shuffle is ${shuffle.join('x')}, Filter ${filter.join('x')}`);
    }
    assert.equal((await styles(p, '#shuffle', ['background-color']))['background-color'], 'rgb(18, 24, 38)', 'Shuffle stays a surface-2 secondary button');
  } finally {
    await close();
  }
});

test('library toolbar (TV and legacy layouts): surface-2 buttons, Play All in the accent', async () => {
  const { p, close } = await render(page(`
    <div class="flex align-items-center">
      <button is="paper-icon-button-light" class="btnPlayAll autoSize paper-icon-button-light" id="all"><span class="material-icons play_arrow"></span></button>
      <button is="paper-icon-button-light" class="btnShuffle autoSize paper-icon-button-light" id="shuffle"><span class="material-icons shuffle"></span></button>
      <button is="paper-icon-button-light" class="btnSort autoSize paper-icon-button-light" id="sort"><span class="material-icons sort_by_alpha"></span></button>
    </div>`, { htmlClass: 'layout-tv' }), { reducedMotion: 'reduce' });
  try {
    const look = async (s) => { const x = await styles(p, s, ['background-color', 'color']); return [x['background-color'], x.color]; };
    assert.deepEqual(await look('#all'), ['rgb(88, 86, 235)', 'rgb(255, 255, 255)']);
    assert.deepEqual((await look('#shuffle'))[0], 'rgb(18, 24, 38)');
    assert.deepEqual((await look('#sort'))[0], 'rgb(18, 24, 38)');
  } finally {
    await close();
  }
});

test('multi-line fields, such as Custom CSS, are at least three lines tall', async () => {
  const { p, close } = await render(page(`
    <textarea is="emby-textarea" class="emby-textarea" rows="1" id="legacy"></textarea>
    <div class="MuiInputBase-root MuiOutlinedInput-root MuiInputBase-multiline" id="mui"><textarea rows="1" class="MuiInputBase-input MuiInputBase-inputMultiline"></textarea></div>`));
  try {
    const h = await p.evaluate(() => ['#legacy', '#mui'].map((s) => Math.round(document.querySelector(s).getBoundingClientRect().height)));
    assert.ok(h[0] >= 88 && h[1] >= 88, `heights ${h}`);
  } finally {
    await close();
  }
});

test('audio dock: the progress line runs the full width of the dock and shows only the track and the progress', async () => {
  const { p, close } = await render(page(`
    <div class="nowPlayingBar" style="position: fixed; left: 0; right: 0; bottom: 0;"><div class="nowPlayingBarTop">
      <div class="nowPlayingBarPositionContainer sliderContainer"><div class="sliderMarkerContainer"></div>
        <div class="mdl-slider-container"><input type="range" class="mdl-slider"><div class="mdl-slider-background-flex-container" id="track"><div class="mdl-slider-background-flex">
          <div class="mdl-slider-background-flex-inner"><div class="mdl-slider-background-upper" id="buffered" style="width: 100%;"></div><div class="mdl-slider-background-lower" id="progress" style="width: 30%;"></div></div>
        </div></div></div>
      </div>
    </div></div>`, { upstreamHead: '<style>.mdl-slider-background-flex-container { padding: 0 .54em; }</style>' }));
  try {
    const t = await styles(p, '#track', ['padding-left', 'padding-right']);
    assert.deepEqual([t['padding-left'], t['padding-right']], ['0px', '0px']);
    const tone = async (sel) => (await styles(p, sel, ['background-color']))['background-color'];
    assert.equal(await tone('#buffered'), 'rgba(0, 0, 0, 0)', 'no pale buffered range across the whole line');
    assert.equal(await tone('#progress'), 'rgb(129, 140, 248)', 'the progress is indigo');
  } finally {
    await close();
  }
});

test('nothing visible uses a gradient, glass or text shadow', async () => {
  const { p, close } = await render(page(`
    <div class="skinHeader skinHeader-withBackground"></div>
    <div class="card"><div class="cardBox"><div class="cardScalable"><div class="cardPadder"></div><div class="cardOverlayContainer"></div></div></div></div>
    <div class="dialog"></div><div class="toast">Saved</div>
    <div class="videoOsdBottom"><div class="osdControls"></div></div>
    <div class="detailRibbon"></div>
    <div class="layout-mobile"><div class="itemBackdrop"></div></div>`));
  try {
    const offenders = await p.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll('body *')) {
        for (const pseudo of [null, '::before', '::after']) {
          const cs = getComputedStyle(el, pseudo);
          if (/gradient\(/.test(cs.backgroundImage)) bad.push(`${el.className}${pseudo || ''} gradient`);
          if (cs.backdropFilter && cs.backdropFilter !== 'none') bad.push(`${el.className} backdrop`);
          if (cs.textShadow && cs.textShadow !== 'none') bad.push(`${el.className} text-shadow`);
        }
      }
      return bad;
    });
    assert.deepEqual(offenders, []);
  } finally {
    await close();
  }
});

test('v0.1.1 regressions: action sheet Delete, TV focus contrast, mobile scrim, and button-group shadows', async () => {
  const { p, close } = await render(page(actionSheetMarkup, {
    upstreamHead: `${listItemUpstream}<style>.MuiButtonGroup-contained { box-shadow: 0 3px 1px -2px rgba(0, 0, 0, 0.2); }</style>`,
  }), { reducedMotion: 'reduce', viewport: { width: 1920, height: 1080 } });
  try {
    const delText = await styles(p, '[data-id="delete"] .listItemBodyText', ['color']);
    assert.equal(delText.color, 'rgb(251, 113, 133)', 'Delete body text inherits bad tone rather than white');
    assert.notEqual(delText.color, 'rgb(241, 245, 249)');
    assert.equal((await styles(p, '.dialogBackdrop', ['background-color']))['background-color'], 'rgba(0, 0, 0, 0)', 'desktop keeps anchored menu backdrop transparent');
  } finally {
    await close();
  }

  const mob = await render(page(actionSheetMarkup, { upstreamHead: listItemUpstream }), { viewport: { width: 390, height: 844 } });
  try {
    assert.equal((await styles(mob.p, '.dialogBackdrop', ['background-color']))['background-color'], 'rgba(7, 9, 14, 0.7)', 'mobile keeps the scrim behind narrow-screen menus');
  } finally {
    await mob.close();
  }

  const tv = await render(page(`
    <div class="MuiButtonGroup-root MuiButtonGroup-contained" id="bg"></div>
    <div class="dialogContainer"><div class="focuscontainer dialog actionSheet opened"><div class="actionSheetContent"><div class="actionSheetScroller">
      <button is="emby-button" type="button" class="listItem listItem-button actionSheetMenuItem emby-button show-focus" id="tvRow"><div class="listItemBody"><div class="listItemBodyText">Play</div></div></button>
    </div></div></div></div>`, {
    htmlClass: 'layout-tv',
    upstreamHead: `${listItemUpstream}<style>.MuiButtonGroup-contained { box-shadow: 0 3px 1px -2px rgba(0, 0, 0, 0.2); }</style>`,
  }), { reducedMotion: 'reduce' });
  try {
    assert.equal((await styles(tv.p, '#bg', ['box-shadow']))['box-shadow'], 'none', 'toolbar button group drops stock MUI shadow');
    await tv.p.focus('#tvRow');
    await tv.p.waitForTimeout(50);
    const row = await styles(tv.p, '#tvRow', ['background-color', 'outline-width', 'outline-offset', 'outline-color']);
    assert.deepEqual([row['background-color'], row['outline-width'], row['outline-offset'], row['outline-color']],
      ['rgba(99, 102, 241, 0.14)', '3px', '-3px', 'rgb(165, 180, 252)'], 'TV action sheet focus stays accent-soft with a 3px inset ring');
    assert.notEqual(row['background-color'], 'rgb(88, 86, 235)');
  } finally {
    await tv.close();
  }
});

test('v0.1.1 regressions: Live TV live dot, single-line recording title, and list-row emby-button focus', async () => {
  const { p, close } = await render(page(`
    <span class="material-icons timerIcon" id="t"></span>
    <span class="material-icons seriesTimerIcon" id="st"></span>
    <span class="material-icons recordingIcon-active" id="rec"></span>
    <div class="card"><div class="cardBox"><div class="cardText cardText-first" id="emptyFirst"></div><div class="cardText cardText-secondary" id="promoted"><bdi>Orbit League Football</bdi></div></div></div>
    <div class="card"><div class="cardBox"><div class="cardText cardText-first" id="nonEmpty">Harborlight</div><div class="cardText cardText-secondary" id="normalSub">S1:E1</div></div></div>
    <button is="emby-button" class="emby-button listItem listItem-border show-focus" id="settingsRow">Display</button>`, {
    htmlClass: 'layout-tv',
    upstreamHead: '<style>.timerIcon,.seriesTimerIcon,.recordingIcon-active{color:#c33}.emby-button.listItem-border{border-radius:4px}</style>',
  }), { reducedMotion: 'reduce' });
  try {
    for (const id of ['#t', '#st', '#rec']) {
      assert.equal((await styles(p, id, ['color'])).color, 'rgb(251, 113, 133)', `${id} uses soft --ms-player-live`);
    }
    assert.equal((await styles(p, '#emptyFirst', ['display'])).display, 'none', 'empty cardText-first collapses');
    const promoted = await styles(p, '#promoted bdi', ['color', 'font-weight']);
    assert.deepEqual([promoted.color, promoted['font-weight']], ['rgb(241, 245, 249)', '600'], 'single-line recording title promotes to primary 600');
    const normal = await styles(p, '#normalSub', ['color', 'font-weight']);
    assert.notEqual(normal.color, 'rgb(241, 245, 249)', 'normal secondary line stays muted');
    const beforeFocus = await styles(p, '#settingsRow', ['border-top-left-radius']);
    assert.equal(beforeFocus['border-top-left-radius'], '0px', 'settings row keeps square corners at rest');
    await p.focus('#settingsRow');
    await p.waitForTimeout(50);
    const row = await styles(p, '#settingsRow', ['border-top-left-radius', 'border-top-color', 'background-color', 'outline-width', 'outline-offset']);
    assert.deepEqual([row['border-top-left-radius'], row['border-top-color'], row['background-color'], row['outline-width'], row['outline-offset']],
      ['6px', 'rgba(0, 0, 0, 0)', 'rgba(99, 102, 241, 0.14)', '3px', '-3px'], 'settings row uses soft rounded inset TV focus');
    assert.notEqual(row['background-color'], 'rgb(88, 86, 235)');
  } finally {
    await close();
  }
});

test('v0.1.1 regressions: Now Playing weight cap, touch large row fill, overlay secondary buttons, and TV Lyrics focus', async () => {
  const { p, close } = await render(page(`
    <h1 class="nowPlayingSongName" id="song" style="font-weight: 700;">Departure Bell</h1>
    <button is="emby-button" class="emby-button raised" id="outside">Cancel</button>
    <div class="dialog"><button is="emby-button" class="emby-button raised" id="inDialog">Reset filters</button></div>
    <div class="upNextContainer"><button is="emby-button" class="upNextDialog-button raised" id="hideBtn">Hide</button></div>`, {
    upstreamHead: '<style>.raised { border: 0; }</style>',
  }), { reducedMotion: 'reduce' });
  try {
    assert.equal((await styles(p, '#song', ['font-weight']))['font-weight'], '600', 'Now Playing song weight obeys 600 ceiling');
    const outside = await styles(p, '#outside', ['border-top-width', 'background-color']);
    assert.deepEqual([outside['border-top-width'], outside['background-color']], ['0px', 'rgb(18, 24, 38)'], 'page raised button stays borderless surface-2');
    for (const id of ['#inDialog', '#hideBtn']) {
      const btn = await styles(p, id, ['background-color', 'border-top-width', 'border-top-color']);
      assert.deepEqual([btn['background-color'], btn['border-top-width'], btn['border-top-color']],
        ['rgb(24, 32, 50)', '1px', 'rgb(31, 40, 57)'], `${id} steps up to surface-3 + border inside overlay`);
    }
  } finally {
    await close();
  }

  const touch = await render(page(`
    <div class="vertical-list">
      <div class="listItem listItem-largeImage" id="ep">Episode</div>
      <div class="listItem" id="plain">Row</div>
    </div>`, { upstreamHead: listItemUpstream }), { hasTouch: true, viewport: { width: 390, height: 844 } });
  try {
    await touch.p.hover('#ep');
    await touch.p.hover('#plain');
    await touch.p.waitForTimeout(50);
    assert.equal((await styles(touch.p, '#ep', ['background-color']))['background-color'], 'rgb(12, 16, 24)', 'touch large episode row keeps surface-1');
    assert.equal((await styles(touch.p, '#plain', ['background-color']))['background-color'], 'rgba(0, 0, 0, 0)', 'regular touch row clears hover fill');
  } finally {
    await touch.close();
  }

  const tvLyrics = await render(page(`
    <div class="lyricsContainer"><div class="lyricsLine listItem show-focus" tabindex="0" id="lyric">Every light along the pier</div></div>`, {
    htmlClass: 'layout-tv',
  }), { reducedMotion: 'reduce' });
  try {
    await tvLyrics.p.focus('#lyric');
    await tvLyrics.p.waitForTimeout(50);
    const l = await styles(tvLyrics.p, '#lyric', ['border-top-left-radius', 'outline-width', 'outline-offset', 'background-color']);
    assert.deepEqual([l['border-top-left-radius'], l['outline-width'], l['outline-offset'], l['background-color']],
      ['6px', '3px', '0px', 'rgba(99, 102, 241, 0.14)'], 'TV lyrics keep 6px corners and 3px outline over generic .listItem focus');
  } finally {
    await tvLyrics.close();
  }
});

test('v0.1.1 regressions: subtitle preview, quick connect error callout, and multi-select checked box', async () => {
  const { p, close } = await render(page(`
    <div class="subtitleappearance-preview" id="subPreview">Subtitle preview</div>
    <span class="subtitleFeaturePillow" id="pillow">ASS</span>
    <div class="quickConnectError" id="qcErr">Invalid code</div>
    <div class="card"><div class="cardBox"><div class="itemSelectionPanel" id="sel"><label class="checkboxContainer"><input type="checkbox" is="emby-checkbox" class="chkItemSelect emby-checkbox" id="chk"><span class="checkboxLabel"></span><span class="checkboxOutline multiSelectCheckboxOutline" id="box"></span></label></div></div></div>`, {
    upstreamHead: '<style>.subtitleappearance-preview { background: linear-gradient(135deg, #223, #446); }</style>',
  }), { reducedMotion: 'reduce' });
  try {
    const sub = await styles(p, '#subPreview', ['background-image', 'background-color']);
    assert.deepEqual([sub['background-image'], sub['background-color']], ['none', 'rgb(12, 16, 24)']);
    const pillow = await styles(p, '#pillow', ['background-color', 'color', 'border-top-left-radius']);
    assert.deepEqual([pillow['background-color'], pillow.color, pillow['border-top-left-radius']], ['rgba(99, 102, 241, 0.2)', 'rgb(199, 210, 254)', '4px']);
    const qc = await styles(p, '#qcErr', ['background-color', 'border-left-width', 'border-left-color']);
    assert.deepEqual([qc['background-color'], qc['border-left-width'], qc['border-left-color']], ['rgba(251, 113, 133, 0.15)', '2px', 'rgb(251, 113, 133)']);
    const beforeCheck = await styles(p, '#sel', ['background-color']);
    assert.notEqual(beforeCheck['background-color'], 'rgba(99, 102, 241, 0.2)');
    await p.evaluate(() => { document.getElementById('chk').checked = true; });
    await p.waitForTimeout(50);
    const afterSel = await styles(p, '#sel', ['background-color']);
    const afterBox = await styles(p, '#box', ['background-color']);
    assert.equal(afterSel['background-color'], 'rgba(99, 102, 241, 0.14)');
    assert.equal(afterBox['background-color'], 'rgb(88, 86, 235)');
  } finally {
    await close();
  }
});

test('v0.1.1 r14 regressions: checked MUI checkbox, centered legacy checkbox, collapsible padding, and flush TV focus', async () => {
  const { p, close } = await render(page(`
    <span class="MuiButtonBase-root MuiCheckbox-root Mui-checked" id="muiChk" style="display:inline-flex;align-items:center;justify-content:center;padding:9px;"><svg class="MuiSvgIcon-root" id="muiSvg" style="width:1em;height:1em;font-size:1.5rem;"></svg></span>
    <label class="emby-checkbox-label" id="legacyLbl" style="position:relative;display:inline-flex;align-items:center;height:36px;"><input type="checkbox" class="emby-checkbox"><span class="checkboxLabel" id="legacyTxt">Remember Me</span><span class="checkboxOutline" id="legacyBox" style="position:absolute;"></span></label>
    <div class="itemSelectionPanel"><label class="checkboxContainer" style="position:relative;"><input type="checkbox" class="chkItemSelect"><span class="checkboxLabel"></span><span class="checkboxOutline multiSelectCheckboxOutline" id="multiBox" style="position:absolute;top:0;"></span></label></div>`, {
    upstreamHead: '<style>.emby-checkbox-label { height: 2.35em; }</style>',
  }), { reducedMotion: 'reduce' });
  try {
    const svgPad = await styles(p, '#muiSvg', ['padding-top', 'padding-left', 'position', 'font-size']);
    assert.deepEqual([svgPad['padding-top'], svgPad['padding-left'], svgPad.position, svgPad['font-size']], ['0px', '0px', 'relative', '24px'], 'checked MUI SVG stays 24px unpadded so no outer white border forms and glyph is 18px');
    const chkPseudo = await p.$eval('#muiChk', (el) => {
      const b = getComputedStyle(el, '::before');
      return [b.content, b.width, b.height, b.backgroundColor];
    });
    assert.deepEqual([chkPseudo[1], chkPseudo[2], chkPseudo[3]], ['14px', '12px', 'rgb(255, 255, 255)'], '::before backs only the inner checkmark glyph');
    assert.notEqual(chkPseudo[0], 'none');
    const aligned = await p.evaluate(() => {
      const lbl = document.getElementById('legacyTxt').getBoundingClientRect();
      const box = document.getElementById('legacyBox').getBoundingClientRect();
      const multi = getComputedStyle(document.getElementById('multiBox'));
      return { delta: Math.abs((box.top + box.height / 2) - (lbl.top + lbl.height / 2)), multiTransform: multi.transform };
    });
    assert.ok(aligned.delta <= 1, `legacy checkbox vertically aligns with label (${aligned.delta}px diff)`);
    assert.equal(aligned.multiTransform, 'none', 'multi-select card checkboxes keep their corner anchor');
  } finally {
    await close();
  }

  const tv = await render(page(`
    <button is="emby-button" class="emby-collapsible-button emby-button show-focus" id="filterRow"><h3 class="emby-collapsible-title">Filters</h3></button>
    <div class="mainDetailButtons"><button is="emby-button" class="button-flat detailButton emby-button show-focus" id="playBtn"><span class="material-icons detailButton-icon play_arrow"></span></button></div>
    <input is="emby-input" class="emby-input" id="tvInput" type="text">
    <button is="emby-button" class="emby-button raised show-focus" id="tvRaised">Sign In</button>
    <div id="loginPage"><form class="manualLoginForm"><button is="emby-button" class="emby-button raised button-submit block" id="tvLoginBtn">Sign In</button><div id="cancelWrap" style="margin-top:.5em"><button is="emby-button" class="emby-button raised block btnCancel" id="tvCancelBtn">Cancel</button></div></form></div>`, {
    htmlClass: 'layout-tv',
    upstreamHead: '<style>.layout-tv { font-size: 125%; } .emby-collapsible-button { padding-left: .1em; }</style>',
  }), { reducedMotion: 'reduce' });
  try {
    await tv.p.focus('#filterRow');
    await tv.p.waitForTimeout(50);
    const fr = await styles(tv.p, '#filterRow', ['padding-left', 'border-top-left-radius', 'outline-offset', 'outline-width']);
    assert.deepEqual([fr['padding-left'], fr['border-top-left-radius'], fr['outline-offset'], fr['outline-width']], ['10px', '6px', '-3px', '3px']);
    await tv.p.focus('#playBtn');
    const pb = await styles(tv.p, '#playBtn', ['outline-offset', 'outline-width']);
    assert.deepEqual([pb['outline-offset'], pb['outline-width']], ['0px', '3px'], 'TV detail Play button draws flush 3px ring with no dark trench');
    await tv.p.focus('#tvRaised');
    const tr = await styles(tv.p, '#tvRaised', ['outline-offset', 'outline-width']);
    assert.deepEqual([tr['outline-offset'], tr['outline-width']], ['0px', '3px'], 'TV raised button draws flush 3px ring with no dark trench');
    const heights = await tv.p.evaluate(() => [
      Math.round(document.getElementById('tvInput').getBoundingClientRect().height),
      Math.round(document.getElementById('tvRaised').getBoundingClientRect().height),
      Math.round(document.getElementById('tvLoginBtn').getBoundingClientRect().height),
      getComputedStyle(document.getElementById('cancelWrap')).marginTop,
    ]);
    assert.equal(heights[1], heights[0], `TV raised buttons match TV field height (${heights[0]}px vs ${heights[1]}px)`);
    assert.equal(heights[2], heights[0], `TV login button matches TV field height (${heights[0]}px vs ${heights[2]}px)`);
    assert.equal(heights[3], '8px', 'manual sign-in Cancel gap matches footer 8px gap');
  } finally {
    await tv.close();
  }
});

test('v0.1.1 r14 regressions: React placeholder card, mediaSource badge, card progress, mobile recording, sheet title, lyrics, and list toolbar', async () => {
  const { p, close } = await render(page(`
    <div class="card"><div class="cardContent defaultCardBackground defaultCardBackground2" id="reactPlaceholder"><div class="cardImageContainer"><svg class="cardImageIcon"></svg></div></div></div>
    <div class="card"><div class="cardBox" style="position:relative;width:180px;height:260px;"><div class="mediaSourceIndicator" id="msi" style="position:absolute;">2</div><div class="MuiLinearProgress-root" id="lp"><div class="MuiLinearProgress-bar" id="lpBar"></div></div><div class="MuiButtonGroup-root cardOverlayButton-br" id="reactDisc"><button class="cardOverlayButton"></button></div></div></div>
    <div class="MuiPopover-root"><div class="MuiPaper-root MuiPopover-paper"><ul class="MuiList-root MuiList-padding" id="sortList"><li class="MuiMenuItem-root">Name</li></ul></div></div>
    <div class="tvguide"><button type="button" class="programCell programCell-active" id="tvGuideCell"><div class="guideProgramName"><div class="guide-programNameCaret" id="tvCaret">&lt;</div></div></button></div>
    <h1 class="slideshowImageText" id="emptyCaption"></h1><h1 class="slideshowImageText" id="realCaption">Harbour</h1>
    <div class="actionsheet-fullscreen"><h2 class="actionSheetTitle" id="fsTitle">Subtitles</h2></div>
    <div class="lyricsLine" id="lyricLine">Every light</div>
    <div class="itemsViewSettingsContainer"><button is="emby-button" class="btnPlay button-flat emby-button" id="listPlay">Play All</button><button is="emby-button" class="btnSort button-flat emby-button" id="listSort">Sort</button><button is="paper-icon-button-light" class="btnViewSettings paper-icon-button-light" id="listMore"></button></div>`, {
    htmlClass: 'layout-tv',
    upstreamHead: '<style>.mediaSourceIndicator { top: .3em; left: .3em; } .MuiLinearProgress-root { height: 4px; border-radius: 4px; } .lyricsLine { min-height: 2em; } .MuiList-padding { padding-top: 8px; padding-bottom: 8px; }</style>',
  }), { reducedMotion: 'reduce' });
  try {
    const ph = await styles(p, '#reactPlaceholder', ['background-color', 'color']);
    assert.deepEqual([ph['background-color'], ph.color], ['rgb(18, 24, 38)', 'rgb(162, 177, 198)'], 'React icon placeholder uses neutral surface-2 instead of teal');
    assert.notEqual(ph['background-color'], 'rgb(16, 40, 44)');
    const msi = await styles(p, '#msi', ['top', 'left']);
    assert.deepEqual([msi.top, msi.left], ['8px', '8px'], 'mediaSourceIndicator matches 8px card badge inset');
    const lp = await styles(p, '#lp', ['height', 'border-top-left-radius']);
    const lpBar = await styles(p, '#lpBar', ['border-top-left-radius']);
    assert.deepEqual([lp.height, lp['border-top-left-radius'], lpBar['border-top-left-radius']], ['3px', '0px', '0px'], 'card MUI progress matches 3px square bar');
    assert.equal((await styles(p, '#reactDisc', ['margin-bottom']))['margin-bottom'], '10px', 'React mobile play disc clears card LinearProgress bar');
    const sl = await styles(p, '#sortList', ['padding-left', 'padding-top']);
    assert.deepEqual([sl['padding-left'], sl['padding-top']], ['6px', '6px'], 'Sort popover list gets 6px inset');
    await p.focus('#tvGuideCell');
    await p.waitForTimeout(50);
    assert.equal((await styles(p, '#tvCaret', ['color'])).color, 'rgb(255, 255, 255)', 'focused TV guide continuation caret turns high-contrast white');
    assert.equal((await styles(p, '#emptyCaption', ['display'])).display, 'none', 'empty slideshow caption pill hides cleanly');
    assert.notEqual((await styles(p, '#realCaption', ['display'])).display, 'none', 'non-empty slideshow caption remains visible');
    assert.equal((await styles(p, '#fsTitle', ['border-bottom-width']))['border-bottom-width'], '0px', 'fullscreen action sheet title drops short border stub');
    const ll = await styles(p, '#lyricLine', ['padding-left', 'padding-right', 'min-height']);
    assert.deepEqual([ll['padding-left'], ll['padding-right'], ll['min-height']], ['14px', '14px', '0px']);
    assert.equal((await styles(p, '#listPlay', ['background-color', 'color']))['background-color'], 'rgb(88, 86, 235)', 'TV #/list Play gets accent-strong fill');
    assert.equal((await styles(p, '#listSort', ['background-color']))['background-color'], 'rgb(18, 24, 38)', 'TV #/list secondary buttons get surface-2 fill');
    const lm = await styles(p, '#listMore', ['min-width', 'min-height']);
    assert.deepEqual([lm['min-width'], lm['min-height']], ['56px', '56px'], 'TV #/list icon button matches 56x56 TV target');
  } finally {
    await close();
  }

  const mob = await render(page(`
    <div class="card"><div class="cardBox"><div class="cardText cardText-first" id="emptyFirst"></div><div class="cardText cardText-secondary">Orbit League Football</div></div></div>`), {
    viewport: { width: 390, height: 844 },
  });
  try {
    assert.equal((await styles(mob.p, '#emptyFirst', ['display'])).display, 'none', 'mobile empty cardText-first remains collapsed under narrow viewport rules');
  } finally {
    await mob.close();
  }
});
