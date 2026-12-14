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

// upstreamHead holds per-test stand-ins for upstream rules and goes before the
// theme, as Jellyfin's own stylesheets do; extraHead goes after it.
function page(body, { htmlClass = 'layout-desktop', extraHead = '', upstreamHead = '' } = {}) {
  return `<!doctype html><html dir="ltr" class="${htmlClass}"><head><meta charset="utf-8">
<style>${upstream}</style>${upstreamHead}<style>${theme}</style>${extraHead}</head><body>${body}</body></html>`;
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

const drawerMarkup = `
    <div class="mainDrawer touch-menu-la drawer-open" style="width:260px;left:0">
      <div class="mainDrawer-scrollContainer">
        <a class="navMenuOption lnkMediaFolder" href="#/home"><span class="material-icons navMenuOptionIcon home"></span><span class="navMenuOptionText">Home</span></a>
        <a class="lnkMediaFolder navMenuOption navMenuOption-selected" href="#/movies"><span class="material-icons navMenuOptionIcon movie"></span><span class="sectionName navMenuOptionText">Movies</span></a>
      </div>
    </div>`;

test('drawer: flush 40px rows, accent-soft active row with a 3px indigo bar', async () => {
  const { p, close } = await render(page(drawerMarkup));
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
  // Jellyfin keeps cached pages in the DOM and hides them with .hide; only the
  // player page that is showing may lift the captions.
  const fixture = ({ osdClass, viewport, stale = '', subtitleStyle = '' }) => render(page(`
    ${stale ? `<div id="videoOsdPage" class="page libraryPage hide"><div class="videoOsdBottom ${stale}"><div class="osdControls">x</div></div></div>` : ''}
    <div class="videoSubtitles"${subtitleStyle ? ` style="${subtitleStyle}"` : ''}><div class="videoSubtitlesInner" style="color:#ff0;background-color:rgba(0,0,0,.8);font-family:Arial">Did you hear that?</div></div>
    <div id="videoOsdPage" class="page libraryPage"><div class="videoOsdBottom ${osdClass}"><div class="osdControls">x</div></div></div>`), { viewport, reducedMotion: 'reduce' });
  const desktop = { width: 1440, height: 900 };
  for (const [label, opts, lift] of [
    ['controls showing', { osdClass: 'videoOsdBottom-maincontrols', viewport: desktop, subtitleStyle: 'bottom: 0px;' }, -118],
    ['controls showing on a phone', { osdClass: 'videoOsdBottom-maincontrols', viewport: { width: 390, height: 844 } }, -96],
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

test('forced colours: buttons keep a border, the drawer and tabs keep their selection marks', async () => {
  const { p, close } = await render(page(`
    <div id="canvas" style="background-color: Canvas">x</div>
    <button is="emby-button" class="emby-button raised button-submit block">Sign in</button>
    <button is="emby-button" class="emby-button raised">Cancel</button>
    <div class="cardBox"><div class="cardScalable">c</div></div>
    <div class="skinHeader osdHeader"><div class="headerTop">t</div></div>
    <div class="MuiDrawer-paper"><div class="MuiListItemButton-root Mui-selected">Home</div></div>
    <div class="mainDrawer"><a class="navMenuOption navMenuOption-selected">Home</a></div>`), { forcedColors: 'active' });
  try {
    for (const sel of ['.button-submit', '.emby-button.raised:not(.button-submit)', '.cardBox', '.skinHeader.osdHeader .headerTop']) {
      const b = await styles(p, sel, ['border-top-width', 'border-top-style']);
      assert.deepEqual([b['border-top-width'], b['border-top-style']], ['1px', 'solid'], sel);
    }
    const marks = await p.evaluate(() => {
      const canvas = getComputedStyle(document.getElementById('canvas')).backgroundColor;
      const mark = (sel) => getComputedStyle(document.querySelector(sel), '::before').backgroundColor;
      return { canvas, drawer: mark('.MuiDrawer-paper .Mui-selected'), legacy: mark('.navMenuOption-selected') };
    });
    assert.notEqual(marks.drawer, marks.canvas, 'the modern drawer selection bar stays visible');
    assert.notEqual(marks.legacy, marks.canvas, 'the classic drawer selection bar stays visible');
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

const listItemUpstream = `<style>
  .listItem { display: flex; align-items: center; box-sizing: border-box; }
  .listItem-button { width: 100%; }
</style>`;

const actionSheetMarkup = `
  <div class="dialogContainer"><div class="focuscontainer dialog actionsheet-not-fullscreen actionSheet centeredDialog opened" style="position: fixed; margin: 0; left: 200px; top: 120px;">
    <div class="actionSheetContent"><div class="actionSheetScroller scrollY">
      <button is="emby-button" type="button" class="listItem listItem-button actionSheetMenuItem emby-button" data-id="resume"><div class="listItemBody actionsheetListItemBody"><div class="listItemBodyText actionSheetItemText">Resume from 12:04</div></div></button>
      <button is="emby-button" type="button" class="listItem listItem-button actionSheetMenuItem emby-button" data-id="delete"><span class="actionsheetMenuItemIcon listItemIcon listItemIcon-transparent material-icons delete" aria-hidden="true"></span><div class="listItemBody actionsheetListItemBody"><div class="listItemBodyText actionSheetItemText">Delete</div></div></button>
    </div></div>
  </div></div>`;

test('action sheet: rows stay inside the sheet, delete reads in the bad tone, focus shows the ring', async () => {
  const { p, close } = await render(page(actionSheetMarkup, { upstreamHead: listItemUpstream }), { reducedMotion: 'reduce' });
  try {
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
  const rows = (n) => Array.from({ length: n }, (_, i) => `<button class="listItem listItem-button actionSheetMenuItem">Track ${i + 1}</button>`).join('');
  const fixture = ({ pageClass = 'page', sheetClass = 'actionsheet-not-fullscreen', viewport, count = 3 }) => render(page(`
    <div id="videoOsdPage" class="${pageClass}"><div class="videoOsdBottom videoOsdBottom-maincontrols"><div class="osdControls">x</div></div></div>
    <div class="dialogContainer"><div class="focuscontainer dialog ${sheetClass} actionSheet opened" style="position: fixed; margin: 0; left: 40px; top: 500px;">
      <div class="actionSheetContent"><div class="actionSheetScroller">${rows(count)}</div></div>
    </div></div>`, { upstreamHead: listItemUpstream }), { viewport });
  const desktop = { width: 1440, height: 900 };
  for (const [label, opts, check] of [
    ['desktop: bottom edge 8px above the 118px dock clearance', { viewport: desktop }, (r) => assert.equal(r.bottom, 900 - 126)],
    ['phone: bottom edge 8px above the 96px dock clearance', { viewport: { width: 390, height: 844 } }, (r) => assert.equal(r.bottom, 844 - 104)],
    ['a long menu stops 16px short of the top', { viewport: desktop, count: 60 }, (r) => assert.deepEqual([r.top, r.bottom], [16, 900 - 126])],
    ['a cached, hidden player page leaves menus where Jellyfin put them', { viewport: desktop, pageClass: 'page hide' }, (r) => assert.equal(r.top, 500)],
    ['full-screen sheets (TV layout) are left alone', { viewport: desktop, sheetClass: 'actionsheet-fullscreen' }, (r) => assert.equal(r.top, 500)],
  ]) {
    const { p, close } = await fixture(opts);
    try {
      const r = await p.$eval('.actionSheet', (el) => {
        const b = el.getBoundingClientRect();
        return { top: Math.round(b.top), bottom: Math.round(b.bottom), left: Math.round(b.left) };
      });
      check(r);
      assert.equal(r.left, 40, `${label}: Jellyfin's horizontal placement is kept`);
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
      return markers.map((m) => [getComputedStyle(m).visibility, getComputedStyle(m).backgroundColor]);
    });
    assert.deepEqual(seen, [
      ['hidden', 'rgb(199, 210, 254)'],
      ['visible', 'rgb(199, 210, 254)'],
      ['visible', 'rgb(162, 177, 198)'],
    ]);
  } finally {
    await close();
  }
});

test('episode rows: McHub cards, and the image play button is a media tag instead of a cyan zoom', async () => {
  const upstreamHead = `${listItemUpstream}<style>
    .vertical-list { display: flex; flex-direction: column; }
    .listItem-content { display: flex; align-items: center; width: 100%; }
    .listItemImage { display: flex; flex-shrink: 0; }
    .listItemImage-large { height: 13vw; width: 19.5vw; margin-right: .75em; }
    .listItemImageButton { align-self: center; background: rgba(0,0,0,.4); color: hsla(0,0%,100%,.6); display: flex; font-size: 1.6em; margin: auto; transition: .2s ease-out; }
    .listItemImageButton:hover { background: rgba(0,164,220,.2); color: #00a4dc; transform: scale(1.2); }
    .listItemImageButton-icon { align-items: center; border-radius: 100em; display: flex; justify-content: center; padding: .2em; }
  </style>`;
  const { p, close } = await render(page(`
    <div class="itemsContainer vertical-list">
      <div class="listItem listItem-largeImage listItem-withContentWrapper"><div class="listItem-content">
        <div class="listItemImage listItemImage-large itemAction"><button is="paper-icon-button-light" class="listItemImageButton itemAction" data-action="resume"><span class="material-icons listItemImageButton-icon play_arrow" aria-hidden="true"></span></button></div>
        <div class="listItemBody"><div class="listItemBodyText">1. The Lantern Keeper</div><div class="listItemBodyText secondary">47m</div></div>
      </div></div>
    </div>`, { upstreamHead }), { reducedMotion: 'reduce' });
  try {
    const row = await styles(p, '.listItem-largeImage', ['background-color', 'border-top-width', 'border-top-color', 'border-top-left-radius', 'padding-top']);
    assert.deepEqual([row['background-color'], row['border-top-width'], row['border-top-color'], row['border-top-left-radius'], row['padding-top']],
      ['rgb(12, 16, 24)', '1px', 'rgb(22, 29, 43)', '12px', '12px']);
    const title = await styles(p, '.listItemBody > .listItemBodyText:first-child', ['font-weight', 'color']);
    assert.deepEqual([title['font-weight'], title.color], ['600', 'rgb(241, 245, 249)']);
    const btn = await styles(p, '.listItemImageButton', ['width', 'height', 'background-color', 'border-top-left-radius']);
    assert.deepEqual([btn.width, btn.height, btn['background-color'], btn['border-top-left-radius']], ['44px', '44px', 'rgba(7, 9, 14, 0.88)', '6px']);
    await p.hover('.listItemImageButton');
    await p.waitForTimeout(50);
    const hover = await styles(p, '.listItemImageButton', ['background-color', 'color', 'transform']);
    assert.deepEqual([hover['background-color'], hover.color, hover.transform], ['rgb(88, 86, 235)', 'rgb(255, 255, 255)', 'none']);
  } finally {
    await close();
  }
});

test('links: help and description links are underlined in indigo; series and season links keep their heading colour', async () => {
  const { p, close } = await render(page(`
    <div class="fieldDescription">Read <a href="#" id="doc">the subtitle guide</a> first.</div>
    <p><a class="MuiTypography-root MuiTypography-inherit MuiLink-root MuiLink-underlineAlways" href="#" id="mui">Help</a></p>
    <div class="nameContainer"><h3 class="parentName focuscontainer-x" id="h"><a is="emby-linkbutton" href="#" class="button-link emby-button" style="color: inherit;" id="series">The Quiet Harbor</a></h3></div>`, {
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
    assert.equal(link['text-decoration-line'], 'none');
    await p.hover('#series');
    await p.waitForTimeout(50);
    const hover = await styles(p, '#series', ['text-decoration-line', 'text-decoration-color']);
    assert.deepEqual([hover['text-decoration-line'], hover['text-decoration-color']], ['underline', 'rgb(129, 140, 248)']);
  } finally {
    await close();
  }
});

test('sign-in user picker: three avatars a row in the 420px panel; the buttons below line up with it', async () => {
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
      };
    });
    assert.equal(g.formWidth, 420);
    assert.equal(g.rows, 1, 'three users share one row');
    assert.deepEqual(g.cardWidths, [g.expected, g.expected, g.expected]);
    assert.deepEqual(g.buttonInsets, [[33, 33], [33, 33]], 'inset by the panel border and padding, like the buttons inside it');
  } finally {
    await close();
  }
});

test('alphabet rail: no panel behind the letters on a phone, a surface-1 panel elsewhere', async () => {
  const rail = `
    <div class="mainAnimatedPage"><div class="alphaPicker-fixed-right">
      <div class="MuiPaper-root MuiPaper-elevation MuiPaper-rounded MuiPaper-elevation1" id="rail"><div class="MuiToggleButtonGroup-root MuiToggleButtonGroup-vertical">
        <button class="MuiButtonBase-root MuiToggleButton-root MuiToggleButton-sizeSmall MuiToggleButtonGroup-grouped" value="A">A</button>
      </div></div>
    </div></div>`;
  for (const [label, viewport, bg] of [
    ['phone', { width: 390, height: 844 }, 'rgba(0, 0, 0, 0)'],
    ['desktop', { width: 1440, height: 900 }, 'rgb(12, 16, 24)'],
  ]) {
    const { p, close } = await render(page(rail), { viewport });
    try {
      const s = await styles(p, '#rail', ['background-color']);
      assert.equal(s['background-color'], bg, label);
      const letter = await styles(p, '.MuiToggleButton-root', ['border-top-color']);
      assert.equal(letter['border-top-color'], 'rgba(0, 0, 0, 0)', `${label}: letters have no box`);
    } finally {
      await close();
    }
  }
});

test('filter menu: its sections read as menu rows, not stacked cards', async () => {
  const upstreamHead = `<style>
    .MuiAccordion-root { border-radius: 4px; background-color: #1c1c1c; }
    .MuiAccordionSummary-root { display: flex; min-height: 48px; padding: 0 16px; background-color: rgba(255,255,255,.05); }
    .MuiAccordionSummary-content { display: flex; flex-grow: 1; margin: 12px 0; }
  </style>`;
  const section = (id, label) => `<div class="MuiPaper-root MuiPaper-elevation MuiPaper-rounded MuiPaper-elevation1 MuiAccordion-root MuiAccordion-rounded MuiAccordion-gutters" id="${id}">
    <div class="MuiButtonBase-root MuiAccordionSummary-root MuiAccordionSummary-gutters" role="button" tabindex="0"><div class="MuiAccordionSummary-content MuiAccordionSummary-contentGutters"><p class="MuiTypography-root MuiTypography-body1">${label}</p></div></div></div>`;
  const { p, close } = await render(page(`
    <div class="MuiPopover-root"><div class="MuiPaper-root MuiPaper-elevation MuiPaper-rounded MuiPaper-elevation8 MuiPopover-paper" style="max-height: 50%;">
      ${section('s1', 'Filters')}${section('s2', 'Genres')}
    </div></div>`, { upstreamHead }));
  try {
    const first = await styles(p, '#s1', ['background-color', 'border-top-width', 'border-top-left-radius']);
    assert.deepEqual([first['background-color'], first['border-top-width'], first['border-top-left-radius']], ['rgba(0, 0, 0, 0)', '0px', '0px']);
    const second = await styles(p, '#s2', ['border-top-width', 'border-top-color']);
    assert.deepEqual([second['border-top-width'], second['border-top-color']], ['1px', 'rgb(22, 29, 43)'], 'a hairline between sections');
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

test('guide: the programme on air carries an indigo hairline that focus replaces with the focus ring', async () => {
  const { p, close } = await render(page(`
    <div class="tvguide"><div class="channelPrograms" style="position: relative; height: 80px;">
      <button type="button" class="programCell itemAction programCell-active" id="now" style="position: absolute; left: 0; width: 40%; height: 100%;"><div class="guideProgramName"><div class="guideProgramNameText">Evening News</div></div></button>
      <button type="button" class="programCell itemAction" id="later" style="position: absolute; left: 40%; width: 40%; height: 100%;"><div class="guideProgramName"><div class="guideProgramNameText">Harbour Lives</div></div></button>
    </div></div>`), { reducedMotion: 'reduce' });
  try {
    const on = await styles(p, '#now', ['outline-style', 'outline-width', 'outline-color', 'outline-offset', 'border-left-color']);
    assert.deepEqual([on['outline-style'], on['outline-width'], on['outline-color'], on['outline-offset']], ['solid', '1px', 'rgba(129, 140, 248, 0.35)', '-3px']);
    assert.equal(on['border-left-color'], 'rgb(129, 140, 248)');
    const later = await styles(p, '#later', ['outline-style']);
    assert.equal(later['outline-style'], 'none');
    await p.focus('#now');
    await p.waitForTimeout(50);
    const focused = await styles(p, '#now', ['outline-width', 'outline-color', 'outline-offset', 'background-color']);
    assert.deepEqual([focused['outline-width'], focused['outline-color'], focused['outline-offset'], focused['background-color']],
      ['2px', 'rgb(165, 180, 252)', '-2px', 'rgb(88, 86, 235)']);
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
