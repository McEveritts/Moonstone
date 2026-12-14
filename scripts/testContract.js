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
    // "! important" with a space is the same flag.
    '.a { font-weight: 700 ! important; }',
    '.a { border-radius: 10px ! important; }',
    // The popover shadow token can't become another shadow.
    ':root { --ms-shadow-popover: 0 0 40px #818cf8; }',
    // A var() that is subtracted counts at its largest value.
    ':root { --ms-gap: 2px; } .b { --ms-gap: 10px; } .a { font-size: calc(20px - var(--ms-gap)); }',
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
    '.a { font-weight: 600 ! important; border-radius: 4px ! important; box-shadow: none ! important; font-size: 13px ! important; }',
    '.a::after { content: "font-size: 2px; box-shadow: 0 0 8px red"; }',
    ':root { --ms-shadow-popover: none; }',
    ':root { --ms-shadow-popover: 0 24px 60px -20px rgba(0, 0, 0, 0.9) !important; }',
    ':root { --ms-gap: 2px; } .b { --ms-gap: 4px; } .a { font-size: calc(18px - var(--ms-gap)); }'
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
    '@font-face { font-family: x; src: url(https://cdn.example/x.woff2); }',
    // A relative url() would load from the page that holds the Custom CSS.
    '.a { background: url(x.png); }',
    '.a { background: url("../assets/x.png"); }',
    "@font-face { font-family: x; src: url('fonts/x.woff2'); }"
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
  // The gates read flat rules, so a nested rule, which would hide the
  // declarations before it from them, is refused; at-rules may hold rules.
  assert.throws(() => build.validateSyntax('.a { font-weight: 700; .b { color: red; } }'), /nested rule/);
  assert.throws(() => build.validateSyntax('@media (hover: hover) { .a { color: red; &:hover { color: blue; } } }'), /nested rule/);
  assert.doesNotThrow(() => build.validateSyntax('@media (hover: hover) { @supports (display: grid) { .a { color: red; } } }'));
  assert.doesNotThrow(() => build.validateSyntax('@keyframes k { from { opacity: 0; } to { opacity: 1; } } .a { content: "{ .b {"; }'));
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

// An engine that doesn't know a pseudo-class drops the whole rule, not just
// the selector that names it. `.x.show-focus:focus, .x:focus-visible` would
// cost Chromium < 86 (older webOS and Tizen TVs) and Safari < 15.4 the
// remote-focus ring, so each newer pseudo-class, and each engine's prefixed
// pseudo-elements, gets a rule of its own.
function mixedSelectorLists(css) {
  const split = (selector) => {
    const out = [];
    let depth = 0;
    let cur = '';
    for (const ch of selector) {
      if (ch === '(') depth++;
      if (ch === ')') depth--;
      if (ch === ',' && depth === 0) {
        out.push(cur.trim());
        cur = '';
      } else {
        cur += ch;
      }
    }
    if (cur.trim()) out.push(cur.trim());
    return out;
  };
  const features = [[':focus-visible', /:focus-visible/], [':has()', /:has\(/], [':is()', /:is\(/], [':where()', /:where\(/],
    ['-webkit- pseudo', /::?-webkit-/], ['-moz- pseudo', /::?-moz-/], ['-ms- pseudo', /::?-ms-/]];
  const seen = new Set();
  const mixed = [];
  for (const d of build.declarations(css)) {
    if (seen.has(d.selector) || d.selector.startsWith('@')) continue;
    seen.add(d.selector);
    const parts = split(d.selector);
    for (const [name, rx] of features) {
      const using = parts.filter((p) => rx.test(p));
      if (using.length && using.length < parts.length) mixed.push(`${name}: ${d.selector.replace(/\s+/g, ' ')}`);
    }
  }
  return mixed;
}

test('no selector list mixes a newer pseudo-class or a prefixed pseudo-element with selectors that do without it', () => {
  assert.deepEqual(mixedSelectorLists(built), []);
  // The check itself catches each kind of mix, also inside @media.
  assert.equal(mixedSelectorLists('.a.show-focus:focus, .a:focus-visible { outline: 0; }').length, 1);
  assert.equal(mixedSelectorLists('@media (hover: hover) { .a:has(.b), .c { color: red; } }').length, 1);
  assert.equal(mixedSelectorLists('.a::-webkit-slider-thumb, .a::-moz-range-thumb { opacity: 1; }').length, 2);
  assert.deepEqual(mixedSelectorLists('.a:focus-visible, .b:focus-visible { outline: 0; } .c:not(:focus-visible) { color: red; }'), []);
});

// Rules whose selector names :hover outside a media block that tests hover.
function ungatedHoverRules(css) {
  const body = build.maskStrings(build.stripComments(css));
  const stack = [];
  const found = [];
  let buf = '';
  for (const ch of body) {
    if (ch === '{') {
      stack.push(buf.trim());
      buf = '';
    } else if (ch === '}') {
      const selector = stack.pop() || '';
      const gated = stack.some((at) => /^@media\b[^{]*\(\s*hover\s*:\s*hover\s*\)/.test(at));
      if (!selector.startsWith('@') && /:hover\b/.test(selector) && !gated) found.push(selector.replace(/\s+/g, ' '));
      buf = '';
    } else if (ch === ';' && !stack.length) {
      buf = '';
    } else {
      buf += ch;
    }
  }
  return found;
}

test('hover looks follow a mouse: every :hover rule sits in a media block that tests for one', () => {
  assert.deepEqual(ungatedHoverRules(built), []);
  // The mouse block and its complement (Jellyfin's own hover rules put back
  // to rest on touch screens) are both present.
  assert.match(built, /@media \(hover: hover\) and \(pointer: fine\) \{/);
  assert.match(built, /@media not all and \(hover: hover\) and \(pointer: fine\) \{/);
  // The check itself finds a bare hover rule, also inside another block.
  assert.deepEqual(ungatedHoverRules('.a:hover { color: red; }'), ['.a:hover']);
  assert.deepEqual(ungatedHoverRules('@media (min-width: 600px) { .a, .b:hover { color: red; } }'), ['.a, .b:hover']);
  assert.deepEqual(ungatedHoverRules('@media (hover: hover) and (pointer: fine) { .a:hover { color: red; } } .b { color: red; }'), []);
  assert.deepEqual(ungatedHoverRules('.a::after { content: ":hover {"; }'), []);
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

// Under reduced motion every element gets a 1ms transition, so any style
// change fires a transitionend that bubbles (docs/architecture.md). This lists
// every place Jellyfin Web 12.4 listens for one, so that a new listener is
// noticed and checked against that rule. Jellyfin's own code is matched by a
// string its file holds and by its number of whichTransitionEvent() calls;
// the libraries it bundles by file name.
const TRANSITIONEND_LISTENERS = [
  // [what it is, marker, calls, why the 1ms rule is safe for it]
  ['skip button', 'skip-button-hidden', 2, 'it fades opacity only and nothing inside it transitions'],
  ['now-playing bar', 'nowPlayingBar-hidden', 2, 'it listens only while sliding away, so an early event just ends the slide'],
  ['player controls', 'videoOsdBottom-hidden', 1, 'the handler checks the event target'],
  ['brightness pill', 'brightness_high', 2, 'it fades opacity only'],
  ['volume pill', 'iconOsd-hidden', 2, 'it fades opacity only'],
  ['Up Next', 'upNextDialog', 1, 'it fades opacity only and nothing inside it transitions'],
  ['photo viewer zoom', 'swiper-zoom-fakeimg-hidden', 1, 'it only shows the zoomed image again'],
  ['React card images', 'LazyLoadImage', 0, 'an <img> has no children to send one']
];
const TRANSITIONEND_LIBRARIES = {
  swiper: 'checks the event target',
  'react-dom': 'event plumbing for onTransitionEnd',
  'react-transition-group': 'MUI passes it timeouts',
  'resize-observer-polyfill': 'used only where the browser has no ResizeObserver',
  epubjs: "listens inside the book's frame, which Custom CSS doesn't reach"
};
const upstreamDir = process.env.MOONSTONE_UPSTREAM_DIR;
const builtUpstream = Boolean(upstreamDir && fs.existsSync(path.join(upstreamDir, 'index.html')));

test('every transitionend listener in Jellyfin Web is known to work with the reduced-motion rule', {
  skip: !builtUpstream && 'set MOONSTONE_UPSTREAM_DIR to a built Jellyfin Web'
}, () => {
  const found = new Map();
  const libraries = new Set();
  for (const name of fs.readdirSync(upstreamDir).filter((f) => f.endsWith('.js'))) {
    const js = fs.readFileSync(path.join(upstreamDir, name), 'utf8');
    if (!/transitionend|whichTransitionEvent/i.test(js)) continue;
    const library = /^node_modules\.(.+?)(?:\.[0-9a-f]{20})?(?:\.chunk|\.bundle)\.js$/.exec(name);
    if (library) {
      assert.ok(TRANSITIONEND_LIBRARIES[library[1]], `${name} handles transitionend: check it against the reduced-motion rule, then list it`);
      libraries.add(library[1]);
      continue;
    }
    const calls = (js.match(/whichTransitionEvent\(\)/g) || []).length;
    const entry = TRANSITIONEND_LISTENERS.find(([, marker]) => js.includes(marker));
    assert.ok(entry, `${name} listens for transitionend: check it against the reduced-motion rule, then list it`);
    assert.ok(!found.has(entry[0]), `${entry[0]} is matched by two files`);
    found.set(entry[0], calls);
    assert.equal(calls, entry[2], `${entry[0]} (${name}) now calls whichTransitionEvent() ${calls} times: check the new use`);
  }
  assert.deepEqual([...found.keys()].sort(), TRANSITIONEND_LISTENERS.map(([what]) => what).sort(), 'every listed listener is still there');
  assert.deepEqual([...libraries].sort(), Object.keys(TRANSITIONEND_LIBRARIES).sort(), 'every listed library is still there');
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
