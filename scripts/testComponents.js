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

function page(body, { htmlClass = 'layout-desktop', extraHead = '' } = {}) {
  return `<!doctype html><html dir="ltr" class="${htmlClass}"><head><meta charset="utf-8">
<style>${upstream}</style><style>${theme}</style>${extraHead}</head><body>${body}</body></html>`;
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
  browser = await chromium.launch({ executablePath: resolveChromiumExecutable(), args: ['--no-sandbox'] });
});

after(async () => {
  if (browser) await browser.close();
});

async function render(html, opts = {}) {
  const context = await browser.newContext({
    viewport: opts.viewport || { width: 1440, height: 900 },
    reducedMotion: opts.reducedMotion || 'no-preference'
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

/** Red channel of one rendered pixel, read from a 1x1 PNG screenshot (8-bit RGB or RGBA). */
async function redAt(p, x, y) {
  const png = await p.screenshot({ clip: { x, y, width: 1, height: 1 } });
  const chunks = [];
  for (let i = 8; i < png.length;) {
    const len = png.readUInt32BE(i);
    if (png.toString('latin1', i + 4, i + 8) === 'IDAT') chunks.push(png.subarray(i + 8, i + 8 + len));
    i += len + 12;
  }
  return zlib.inflateSync(Buffer.concat(chunks))[1]; // [filter byte, R, G, B(, A)]
}

test('backdrops show through a flat veil: 90% on pages, 50% on the item-page hero band', async () => {
  // A red backdrop on Jellyfin's z-index -1 layer under the fixed background layer.
  const fixture = (pageClass) => page(`
    <div class="backdropContainer" style="position:fixed;inset:0;z-index:-1;background:rgb(200,40,40)"></div>
    <div class="backgroundContainer withBackdrop" style="position:fixed;inset:0"></div>
    <div class="page ${pageClass}"><div class="itemBackdrop" style="height:200px"></div></div>`);
  // [page classes, veil, expected red channel: 200 * (1 - a) + 7 * a]
  for (const [pageClass, veil, red] of [
    ['libraryPage homePage', 'rgba(7, 9, 14, 0.9)', 26],
    ['libraryPage itemDetailPage noBackdropTransparency', 'rgba(7, 9, 14, 0.5)', 104],
    ['libraryPage itemDetailPage noBackdropTransparency hide', 'rgba(7, 9, 14, 0.9)', 26],
  ]) {
    const { p, close } = await render(fixture(pageClass));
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

test('drawer: flush 40px rows, accent-soft active row with a 3px indigo bar', async () => {
  const { p, close } = await render(page(`
    <div class="mainDrawer touch-menu-la drawer-open" style="width:260px;left:0">
      <div class="mainDrawer-scrollContainer">
        <a class="navMenuOption lnkMediaFolder" href="#/home"><span class="material-icons navMenuOptionIcon home"></span><span class="navMenuOptionText">Home</span></a>
        <a class="lnkMediaFolder navMenuOption navMenuOption-selected" href="#/movies"><span class="material-icons navMenuOptionIcon movie"></span><span class="sectionName navMenuOptionText">Movies</span></a>
      </div>
    </div>`));
  try {
    const d = await styles(p, '.mainDrawer', ['width', 'background-color']);
    assert.equal(d.width, '232px');
    assert.equal(d['background-color'], 'rgb(7, 9, 14)');
    const row = await styles(p, '.navMenuOption:not(.navMenuOption-selected)', ['min-height', 'padding-left', 'border-radius', 'font-weight']);
    assert.equal(row['min-height'], '40px');
    assert.equal(row['padding-left'], '26px');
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
    assert.equal(s['border-top-color'], 'rgb(129, 140, 248)');
  } finally {
    await close();
  }
});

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
    assert.equal(f['border-top-color'], 'rgb(129, 140, 248)');
    assert.equal(f['outline-style'], 'solid');
    assert.equal(f['outline-color'], 'rgb(129, 140, 248)');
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

test('dialogs: overlay surface, 12px radius, popover shadow, flat scrim', async () => {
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
    assert.equal(b['background-color'], 'rgba(2, 6, 23, 0.72)');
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
      <div class="buttons focuscontainer-x"><button is="paper-icon-button-light" class="btnPause autoSize paper-icon-button-light"><span class="xlargePaperIconButton material-icons pause"></span></button></div>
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
    assert.deepEqual([btn['min-width'], btn['min-height'], btn['border-top-left-radius']], ['44px', '44px', '8px']);
  } finally {
    await close();
  }
});

test('subtitles move above the dock only while the controls show; their appearance is untouched', async () => {
  const fixture = (osdClass, viewport) => render(page(`
    <div class="videoSubtitles"><div class="videoSubtitlesInner" style="color:#ff0;background-color:rgba(0,0,0,.8);font-family:Arial">Did you hear that?</div></div>
    <div class="videoOsdBottom ${osdClass}"><div class="osdControls">x</div></div>`), { viewport, reducedMotion: 'reduce' });
  for (const [osdClass, viewport, lift] of [
    ['videoOsdBottom-maincontrols', { width: 1440, height: 900 }, -118],
    ['videoOsdBottom-maincontrols', { width: 390, height: 844 }, -164],
    ['videoOsdBottom-maincontrols videoOsdBottom-hidden', { width: 1440, height: 900 }, 0],
    ['videoOsdBottom-maincontrols videoOsdBottom-hidden hide', { width: 1440, height: 900 }, 0],
  ]) {
    const { p, close } = await fixture(osdClass, viewport);
    try {
      await p.waitForTimeout(50);
      const ty = await p.$eval('.videoSubtitles', (el) => new DOMMatrixReadOnly(getComputedStyle(el).transform).m42);
      assert.equal(ty, lift, `${osdClass} at ${viewport.width}px`);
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
    assert.equal(f['border-top-width'], '2px');
    assert.equal(f['border-top-color'], 'rgb(88, 86, 235)');
    assert.equal(f['border-top-left-radius'], '12px');
    assert.equal(f['padding-top'], '32px');
    const h = await styles(p, '.manualLoginForm .sectionTitle', ['font-weight']);
    assert.equal(h['font-weight'], '600');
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
