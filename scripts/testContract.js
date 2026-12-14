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
    ':root { --ms-text-xs: 0.7rem; }',
    // Sizes are evaluated, not read number by number.
    '.a { font-size: calc(1rem * 0.5); }',
    '.a { font-size: calc(2em / 10); }',
    '.a { font-size: max(11px, 0.5rem); }',
    '.a { font-size: clamp(10px, 1rem, 11px); }',
    '.a { font-size: small; }',
    '.a { font-size: smaller; }',
    '.a { font-size: 0; }',
    '.a { font-size: var(--ms-nowhere); }',
    ':root { --ms-tiny: 10px; } .a { font-size: var(--ms-tiny); }',
    // Vendor box-shadows and weights hidden behind a custom property.
    '.a { -webkit-box-shadow: 0 0 8px #000; }',
    '.a { -moz-box-shadow: 0 0 8px #000; }',
    ':root { --ms-heavy: 800; } .a { font-weight: var(--ms-heavy); }',
    '.a { font-weight: calc(700); }',
    // The radius tokens are held to the corner scale too.
    ':root { --ms-radius-lg: 20px; }',
    ':root { --ms-radius-sm: 5px !important; }',
    // A string can't end a rule early or open a comment that hides the rest.
    '.a::after { content: "}"; box-shadow: 0 0 8px #000; }',
    '.a::after { content: "/*"; } .b { box-shadow: 0 0 8px #000; } /* */'
  ];
  for (const css of bad) {
    assert.throws(() => build.validateContract(css), undefined, css);
  }
  const good = [
    '.a { box-shadow: var(--ms-shadow-popover); border-radius: 0 4px 4px 0; }',
    '.a { font-size: max(1rem, 16px); }',
    '.a { font-size: calc(max(1rem, 16px) * 0.75); }',
    '.a { font-size: calc(2em * 20 / 24); }',
    '.a { font-size: var(--ms-nowhere, 13px); }',
    ':root { --ms-weight: 600; } .a { font-weight: var(--ms-weight) !important; }',
    ':root { --ms-radius-lg: 8px; --ms-radius-sm: 4px !important; }',
    '.a::after { content: "font-size: 2px; box-shadow: 0 0 8px red"; }'
  ];
  for (const css of good) {
    assert.doesNotThrow(() => build.validateContract(css), css);
  }
  // A preset can use the theme's own text tokens.
  assert.doesNotThrow(() => build.validateContract('.a { font-size: var(--ms-text-xs); }', { context: built }));
});

test('the offline gate rejects every network reference but keeps inline data', () => {
  const bad = [
    '@import "x.css";',
    '@import url(x.css);',
    '.a { background: url(https://cdn.example/x.png); }',
    '.a { background: url("//cdn.example/x.png"); }',
    '.a { background-image: image-set("https://cdn.example/x.png" 1x); }',
    '.a { background-image: -webkit-image-set(url(http://cdn.example/x.png) 1x); }',
    '@font-face { font-family: x; src: url(https://cdn.example/x.woff2); }'
  ];
  for (const css of bad) {
    assert.throws(() => build.validateOffline(css), /Offline gate failed/, css);
  }
  const good = [
    `.a { background-image: url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg'/>"); }`,
    `.a { background-image: url(data:image/svg+xml;utf8,%3Csvg%20xmlns=%27http://www.w3.org/2000/svg%27/%3E); }`,
    '.a::after { content: "@import"; }',
    '/* @import url(https://cdn.example/x.css); */ .a { color: red; }'
  ];
  for (const css of good) {
    assert.doesNotThrow(() => build.validateOffline(css), css);
  }
});

test('comment stripping and string masking respect quotes', () => {
  assert.equal(build.stripComments('.a { content: "/* keep */"; } /* drop */'), '.a { content: "/* keep */"; } ');
  assert.equal(build.stripComments(`.a { content: 'it\\'s /*'; }/**/`), `.a { content: 'it\\'s /*'; }`);
  const masked = build.maskStrings('.a[title="}{;"] { content: "a;b"; }');
  assert.equal(masked.length, '.a[title="}{;"] { content: "a;b"; }'.length);
  assert.equal(masked, '.a[title="   "] { content: "   "; }');
  const decls = [...build.declarations('.a[title="}"] { content: "x;y"; color: red; }')];
  assert.deepEqual(decls.map((d) => d.prop), ['content', 'color']);
});

test('the selector gate tells ids from classes and other words', () => {
  const { idExists, tokenExists } = require('./precise_audit');
  const corpus = [
    'const page = document.getElementById("itemDetailPage");',
    '<div id="loginPage" class="page forgotPasswordPinPage">',
    'template: `<div id=\\"videoOsdPage\\">`',
    'el.querySelector("#btnSave")',
    '.forgotPasswordPage{}'
  ].join('\n');
  for (const id of ['itemDetailPage', 'loginPage', 'videoOsdPage', 'btnSave']) {
    assert.ok(idExists(id, corpus), `${id} is an id upstream`);
  }
  // A class or a bare word is not an id.
  assert.ok(!idExists('forgotPasswordPinPage', corpus), 'a class name is not an id');
  assert.ok(!idExists('forgotPasswordPage', corpus), 'a CSS class selector is not an id');
  assert.ok(!idExists('loginPag', corpus), 'a prefix is not a match');
  assert.ok(idExists('ms-anything', corpus), 'Moonstone hooks are its own');
  assert.ok(tokenExists('forgotPasswordPinPage', corpus));
  assert.ok(!tokenExists('forgotPassword', corpus));
});

test('the selector gate counts a word as a class only where upstream uses it as one', () => {
  const { corpusFrom, tokenExists } = require('./precise_audit');
  const corpus = corpusFrom([
    { name: 'app.js', text: [
      'for (var i = 0; i < list.length; i++) list.forEach(f); export default x; e.prototype.content = c;',
      'throw new TypeError("Cannot set read only .length"); log("Reduce max buffer length to " + n);',
      'el.classList.add("hide", "focusable"); dom.removeClass(el, "cardBox-focused");',
      'cls += " listItem-largeImage"; var c = "card " + shape + "Card";',
      'clsx({ "itemAction listItem-button": a, "listItem-focusscale": tv });',
      'page.querySelectorAll(".paging"); page.querySelector("div.itemsContainer > .emby-scroller");',
      'var html = \'<div class="cardBox cardBox-bottompadded">\' + `<button class="${cls} btnPlay">`;',
      '// a comment naming .commentedOut and "class=\\"inComment\\""',
      'var re = /class="inRegex"/;'
    ].join('\n') },
    { name: 'app.css', text: '/* .commentedCss */ .detailPagePrimaryContainer, .layout-tv .padded-left { background: url(x.png); }' },
    { name: 'index.html', text: '<body class="force-scroll"><div class="mainDrawer hide"></div></body>' }
  ]);
  for (const cls of ['hide', 'focusable', 'cardBox-focused', 'listItem-largeImage', 'card', 'itemAction', 'listItem-button',
    'listItem-focusscale', 'paging', 'itemsContainer', 'emby-scroller', 'cardBox', 'cardBox-bottompadded', 'btnPlay',
    'detailPagePrimaryContainer', 'padded-left', 'force-scroll', 'mainDrawer']) {
    assert.ok(tokenExists(cls, corpus), `${cls} is used as a class upstream`);
  }
  // JavaScript identifiers, words in messages, comments and regular expressions aren't classes.
  for (const word of ['length', 'forEach', 'default', 'prototype', 'content', 'buffer', 'commentedOut', 'inComment',
    'inRegex', 'commentedCss', 'png', 'xyzNotAClass']) {
    assert.ok(!tokenExists(word, corpus), `${word} is not a class upstream`);
  }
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
    '--ms-shadow-popover': '0 24px 60px -20px rgba(0, 0, 0, 0.9)',
    '--ms-radius-control': '4px',
    '--ms-radius-sm': '6px',
    '--ms-radius-md': '8px',
    '--ms-radius-lg': '12px'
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
  // Longhands count too: nothing anywhere zeroes a duration or drops every
  // property, which would stop transitionend just as `transition: none` does.
  for (const d of build.declarations(built)) {
    const v = d.value.replace(/!important/i, '').trim();
    if (d.prop === 'transition-duration') assert.ok(!/(^|,)\s*0m?s\s*(,|$)/.test(v), `${d.selector} { transition-duration: ${v} }`);
    if (d.prop === 'transition-property') assert.notEqual(v, 'none', `${d.selector} { transition-property: none }`);
  }
  // Jellyfin hides Up Next and the skip button on the first transitionend that
  // reaches them (Up Next hides the event's target), so they fade opacity and
  // nothing else...
  for (const sel of ['.skip-button', '.upNextContainer']) {
    for (const t of rulesFor(built, (s) => s.split(',').map((x) => x.trim()).includes(sel)).filter((d) => d.prop === 'transition')) {
      const props = t.value.replace(/!important/i, '').split(',').map((part) => part.trim().split(/\s+/)[0]);
      assert.deepEqual([...new Set(props)], ['opacity'], `${sel} transitions only opacity: ${t.value}`);
    }
  }
  // ...and `transition: none` is allowed only for upstream's own .no-transition
  // hook and for what sits inside those two.
  const none = [...build.declarations(built)].filter((d) => d.prop === 'transition' && /^none\b/.test(d.value));
  for (const d of none) {
    const parts = d.selector.split(',').map((x) => x.trim());
    assert.ok(parts.every((x) => x === '.skip-button.no-transition' || /^\.(skip-button|upNextContainer) \*/.test(x)), d.selector);
  }
  assert.ok(none.some((d) => d.selector === '.skip-button.no-transition'), 'the .no-transition hook');
  assert.ok(none.some((d) => /\.upNextContainer \*/.test(d.selector)), 'nothing inside Up Next transitions');
});

test('reduced motion shortens transitions to 1ms instead of removing them', () => {
  const block = built.slice(built.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(block, /transition-duration:\s*1ms !important/);
  // The backdrop fade ends rather than stops: Jellyfin waits for its animationend.
  assert.match(block, /\.backdropImageFadeIn\s*\{\s*animation-duration:\s*1ms !important/);
  assert.doesNotMatch(block.slice(0, block.indexOf('@media (forced-colors')), /animation:\s*none|animation-duration:\s*0m?s/);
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
