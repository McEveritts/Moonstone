/**
 * Static contract tests for the built theme (no browser needed).
 *
 *   node --test scripts/testContract.js
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const build = require('../build.js');
const pkg = require('../package.json');

const builtPath = path.join(ROOT, 'moonstone.css');
const built = fs.readFileSync(builtPath, 'utf8');
const srcDir = path.join(ROOT, 'src');
const tokensCss = fs.readFileSync(path.join(srcDir, '01-tokens.css'), 'utf8');

function rulesFor(css, selectorPredicate) {
  const out = [];
  for (const d of build.declarations(css)) {
    if (selectorPredicate(d.selector)) out.push(d);
  }
  return out;
}

test('moonstone.css matches a fresh build of src/', () => {
  assert.equal(built, build.assemble(), 'run `npm run build` and commit moonstone.css');
});

test('every src module is in the build order and every ordered module exists', () => {
  const onDisk = fs.readdirSync(srcDir).filter((f) => f.endsWith('.css')).sort();
  assert.deepEqual([...build.MODULE_ORDER].sort(), onDisk);
});

test('banner carries the package version and the McHub design-language note', () => {
  const head = built.slice(0, 600);
  assert.match(head, new RegExp(`Moonstone ${pkg.version.replace(/\./g, '\\.')}\\b`));
  assert.match(head, /McHub v0\.2\.0/);
});

test('Inter is embedded once as "Moonstone Inter" (woff2, latin range, swap)', () => {
  const faces = built.match(/@font-face\s*\{[^}]*\}/g) || [];
  assert.equal(faces.length, 1);
  assert.match(faces[0], /font-family:\s*"Moonstone Inter"/);
  assert.match(faces[0], /url\("data:font\/woff2;base64,[A-Za-z0-9+/=]{1000,}"\)/);
  assert.match(faces[0], /unicode-range:\s*U\+0000-00FF/);
  assert.match(faces[0], /font-display:\s*swap/);
});

test('syntax, offline and design-contract gates pass on the built file', () => {
  assert.doesNotThrow(() => build.validateSyntax(built));
  assert.doesNotThrow(() => build.validateOffline(built));
  assert.doesNotThrow(() => build.validateContract(built));
});

test('the contract gate really rejects forbidden styling', () => {
  const bad = [
    '.a { background: linear-gradient(red, blue); }',
    '.a { backdrop-filter: blur(4px); }',
    '.a { text-shadow: 0 0 2px #000; }',
    '.a { box-shadow: 0 0 8px #000; }',
    '.a { border-radius: 10px; }',
    '.a { font-weight: 700; }',
    '.a { font-weight: bold; }',
    '.a { font-size: 11px; }',
    '.a { font-size: 0.8rem; }',
    '.a { font-size: 8pt; }',
    '.a { font-size: 2vw; }',
    '.a { filter: drop-shadow(0 0 2px #000); }',
    ':root { --ms-text-xs: 0.7rem; }'
  ];
  for (const css of bad) {
    assert.throws(() => build.validateContract(css), undefined, css);
  }
  assert.doesNotThrow(() => build.validateContract('.a { box-shadow: var(--ms-shadow-popover); border-radius: 0 4px 4px 0; }'));
});

test('the syntax gate rejects unbalanced braces, brackets, parentheses, strings and comments', () => {
  for (const css of ['.a { color: red;', '.a[href { color: red; }', '.a] { color: red; }', '.a:not(.b { color: red; }',
    '.a { content: "x; }', '/* open .a { color: red; }']) {
    assert.throws(() => build.validateSyntax(css), /Syntax/, css);
  }
  assert.doesNotThrow(() => build.validateSyntax('.a[data-x="]"]:not(.b) { content: "{"; }'));
});

test('every var(--ms-*) used is defined in 01-tokens.css, and every token is used', () => {
  const defined = new Set([...tokensCss.matchAll(/(--ms-[a-z0-9-]+)\s*:/g)].map((m) => m[1]));
  const used = new Set([...build.stripComments(built).matchAll(/var\((--ms-[a-z0-9-]+)/g)].map((m) => m[1]));
  const missing = [...used].filter((t) => !defined.has(t));
  assert.deepEqual(missing, []);
  // The reverse holds too: every token is live, so presets only document
  // tokens that actually change something.
  const unused = [...defined].filter((t) => !used.has(t));
  assert.deepEqual(unused, []);
});

test('the MUI palette bridge targets Jellyfin\'s "jf" prefix with !important', () => {
  for (const name of [
    '--jf-palette-primary-main',
    '--jf-palette-primary-mainChannel',
    '--jf-palette-background-default',
    '--jf-palette-background-paper',
    '--jf-palette-background-paperChannel',
    '--jf-palette-text-primary',
    '--jf-palette-text-secondary',
    '--jf-palette-divider',
    '--jf-palette-action-selectedOpacity',
    '--jf-palette-AppBar-defaultBg',
    '--jf-palette-FilledInput-borderColor',
    '--jf-card-borderRadius'
  ]) {
    const m = tokensCss.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `${name} is bridged`);
    assert.match(m[1], /!important\s*$/, `${name} uses !important`);
  }
  assert.match(tokensCss, /--jf-palette-primary-main:\s*var\(--ms-accent-strong\)/);
});

test('McHub v0.2.0 dark tokens are carried verbatim', () => {
  const expect = {
    '--ms-canvas': '#07090e',
    '--ms-surface-1': '#0c1018',
    '--ms-surface-2': '#121826',
    '--ms-surface-3': '#182032',
    '--ms-surface-overlay': '#111624',
    '--ms-border-subtle': '#161d2b',
    '--ms-border-control': '#5f7191',
    '--ms-fg-primary': '#f1f5f9',
    '--ms-fg-muted': '#a2b1c6',
    '--ms-accent': '#818cf8',
    '--ms-accent-strong': '#5856eb',
    '--ms-focus': '#a5b4fc',
    '--ms-player-scrim': 'rgba(12, 16, 24, 0.94)',
    '--ms-shadow-popover': '0 24px 60px -20px rgba(0, 0, 0, 0.9)'
  };
  for (const [name, value] of Object.entries(expect)) {
    const m = tokensCss.match(new RegExp(`${name}:\\s*([^;]+);`));
    assert.ok(m, `${name} defined`);
    assert.equal(m[1].trim(), value, name);
  }
});

test('elements Jellyfin hides on transitionend keep a real opacity transition', () => {
  // videoosd.js, iconOsd (volume/brightness), skip-button and Up Next all wait
  // for `transitionend` before adding .hide; `transition: none` would strand them.
  for (const sel of ['.videoOsdBottom', '.iconOsd', '.skip-button', '.upNextContainer']) {
    const decls = rulesFor(built, (s) => s.split(',').map((x) => x.trim()).includes(sel));
    const transitions = decls.filter((d) => d.prop === 'transition');
    assert.ok(transitions.length > 0, `${sel} declares a transition`);
    for (const t of transitions) {
      assert.match(t.value, /opacity\s+0?\.\d+s|opacity\s+\d+ms/, `${sel} keeps an opacity transition`);
      assert.doesNotMatch(t.value, /^none/, `${sel} never sets transition: none`);
    }
  }
  // The OSD header and the audio dock also wait for transitionend upstream;
  // Moonstone leaves their transitions to Jellyfin.
  for (const sel of ['.osdHeader', '.skinHeader.osdHeader', '.nowPlayingBar']) {
    const own = rulesFor(built, (s) => s.split(',').map((x) => x.trim()).includes(sel))
      .filter((d) => d.prop.startsWith('transition'));
    assert.deepEqual(own, [], `${sel} keeps Jellyfin's transition`);
  }
  // The only `transition: none` allowed mirrors upstream's own .no-transition hook.
  const none = [...build.declarations(built)].filter((d) => d.prop === 'transition' && /^none\b/.test(d.value));
  assert.deepEqual(none.map((d) => d.selector), ['.skip-button.no-transition']);
});

test('reduced motion shortens transitions to 1ms instead of removing them', () => {
  const block = built.slice(built.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(block, /transition-duration:\s*1ms !important/);
  // An id's weight, so it beats class-level `transition: ... !important` rules.
  assert.match(block, /\*:not\(#ms-reduced-motion\)\s*,/);
  assert.doesNotMatch(block.slice(0, block.indexOf('@media (forced-colors')), /transition:\s*none/);
});

test('subtitles are never restyled, only lifted clear of the dock', () => {
  const body = build.stripComments(built);
  assert.doesNotMatch(body, /::cue|videoSubtitlesInner|videoSecondarySubtitlesInner|libassjs/);
  // The only rules that reach the subtitle layers move them; none changes how captions look.
  const decls = [...build.declarations(built)]
    .filter((d) => /\.videoSubtitles\b|::-webkit-media-text-track-container/.test(d.selector));
  assert.equal(new Set(decls.map((d) => d.selector)).size, 4, 'transition + lift for the native cue layer and for .videoSubtitles');
  for (const d of decls) {
    assert.ok(d.prop === 'transform' || d.prop === 'transition', `${d.selector} sets ${d.prop}`);
  }
});

test('the classic drawer keeps Jellyfin\'s motion, and its width on touch screens', () => {
  const moves = /^(left|right|top|bottom|inset.*|transform|translate|transition.*|animation.*|position|display|visibility|margin.*)$/;
  const widths = [];
  for (const d of build.declarations(built)) {
    for (const sel of d.selector.split(',')) {
      const subject = sel.trim().split(/[\s>+~]+/).pop();
      if (!/\.(mainDrawer|touch-menu-la|drawer-open)(?![-\w])/.test(subject)) continue;
      assert.doesNotMatch(d.prop, moves, `${sel.trim()} sets ${d.prop}`);
      if (d.prop === 'width') widths.push(sel.trim());
    }
  }
  // navdrawer.js places the drawer one width off-screen and tracks swipes
  // against that width, so Moonstone narrows it only without a touch screen.
  assert.deepEqual(widths, ['.mainDrawer.touch-menu-la']);
  assert.match(build.stripComments(built), /@media not all and \(any-pointer: coarse\)\s*\{\s*\.mainDrawer\.touch-menu-la\s*\{\s*width:/);
});

test('upstream gradients that Moonstone must flatten are overridden', () => {
  const body = build.stripComments(built);
  assert.match(body, /\.layout-mobile \.itemBackdrop::before\s*\{[^}]*background:\s*none/);
  assert.match(body, /\.skinHeader-withBackground\.osdHeader[\s\S]*?background:\s*none !important/);
  assert.match(body, /\.videoOsdBottom\s*\{[^}]*background:\s*none !important/);
});
