/**
 * Documentation checks: links resolve, install snippets pin the current
 * release, and every preset in docs/presets.md is valid Moonstone CSS whose
 * accent values stay consistent and readable.
 *
 *   node --test scripts/testDocs.js
 */

'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const build = require('../build.js');
const pkg = require('../package.json');

const tokensCss = fs.readFileSync(path.join(ROOT, 'src', '01-tokens.css'), 'utf8');
const built = fs.readFileSync(path.join(ROOT, 'moonstone.css'), 'utf8');
const DOCS = ['README.md', 'CHANGELOG.md', 'docs/screenshots/README.md', 'tools/harness/README.md',
  ...fs.readdirSync(path.join(ROOT, 'docs')).filter((f) => f.endsWith('.md')).map((f) => `docs/${f}`)];

function read(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

/** Markdown with fenced code blocks blanked out (keeps line numbers). */
function withoutFences(md) {
  return md.replace(/^```[\s\S]*?^```/gm, (block) => block.replace(/[^\n]/g, ' '));
}

/** GitHub-style heading anchors for a markdown file. */
function anchorsOf(md) {
  const seen = new Map();
  const out = new Set();
  for (const m of withoutFences(md).matchAll(/^#{1,6}\s+(.+?)\s*#*\s*$/gm)) {
    const base = m[1].toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').trim().replace(/\s/g, '-');
    const n = seen.get(base) || 0;
    seen.set(base, n + 1);
    out.add(n ? `${base}-${n}` : base);
  }
  for (const m of md.matchAll(/<a\s+(?:name|id)="([^"]+)"/g)) out.add(m[1]);
  return out;
}

function linksOf(md) {
  const text = withoutFences(md);
  const out = [];
  for (const m of text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)) out.push(m[1]);
  for (const m of text.matchAll(/<(?:a|img)\s[^>]*?(?:href|src)="([^"]+)"/g)) out.push(m[1]);
  return out;
}

function cssBlocks(md) {
  return [...md.matchAll(/^```css\n([\s\S]*?)^```/gm)].map((m) => m[1]);
}

function tokenMap(css) {
  const map = new Map();
  for (const m of build.stripComments(css).matchAll(/(--ms-[a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(m[1], m[2].replace(/\s*!important\s*$/, '').trim());
  }
  return map;
}

// --- colour helpers -------------------------------------------------------

function hex(value) {
  const m = /^#([0-9a-f]{6})$/i.exec(value);
  assert.ok(m, `expected #rrggbb, got ${value}`);
  return [0, 2, 4].map((i) => parseInt(m[1].slice(i, i + 2), 16));
}

function rgba(value) {
  const m = /^rgba\((\d+),\s*(\d+),\s*(\d+),\s*([\d.]+)\)$/.exec(value);
  assert.ok(m, `expected rgba(r, g, b, a), got ${value}`);
  return { rgb: m.slice(1, 4).map(Number), a: Number(m[4]) };
}

function channels(value) {
  const parts = value.split(/\s+/).map(Number);
  assert.equal(parts.length, 3, `expected "r g b", got ${value}`);
  return parts;
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

function over(fg, alpha, bg) {
  return fg.map((c, i) => Math.round(c * alpha + bg[i] * (1 - alpha)));
}

const defaults = tokenMap(tokensCss);
const CANVAS = hex(defaults.get('--ms-canvas'));
const SURFACE_2 = hex(defaults.get('--ms-surface-2'));
const WHITE = [255, 255, 255];
const ACCENT_FAMILY = [...defaults.keys()]
  .filter((t) => /^--ms-(accent|focus$|selection$|guide-airing$)/.test(t))
  .sort();

function checkAccent(name, tokens) {
  assert.deepEqual([...tokens.keys()].filter((t) => ACCENT_FAMILY.includes(t)).sort(), ACCENT_FAMILY,
    `${name}: sets every accent token`);
  const get = (t) => tokens.get(t);

  const accent = hex(get('--ms-accent'));
  const strong = hex(get('--ms-accent-strong'));
  const strongHover = hex(get('--ms-accent-strong-hover'));
  const focus = hex(get('--ms-focus'));
  assert.deepEqual(channels(get('--ms-accent-rgb')), accent, `${name}: --ms-accent-rgb matches --ms-accent`);
  assert.deepEqual(channels(get('--ms-accent-strong-rgb')), strong, `${name}: strong channels match`);
  assert.deepEqual(channels(get('--ms-accent-strong-hover-rgb')), strongHover, `${name}: hover channels match`);

  const soft = rgba(get('--ms-accent-soft'));
  const alphas = { '--ms-accent-soft': 0.14, '--ms-accent-soft-hover': 0.22, '--ms-accent-tint': 0.2, '--ms-selection': 0.35 };
  for (const [t, a] of Object.entries(alphas)) {
    const v = rgba(get(t));
    assert.deepEqual(v.rgb, soft.rgb, `${name}: ${t} uses the same base colour as --ms-accent-soft`);
    assert.equal(v.a, a, `${name}: ${t} alpha`);
  }
  const hairline = rgba(get('--ms-accent-hairline'));
  assert.deepEqual(hairline.rgb, accent, `${name}: hairline is the accent`);
  assert.equal(hairline.a, 0.22, `${name}: hairline alpha`);

  const airing = hex(get('--ms-guide-airing'));
  const expected = over(soft.rgb, soft.a, CANVAS);
  airing.forEach((c, i) => assert.ok(Math.abs(c - expected[i]) <= 1,
    `${name}: --ms-guide-airing is the soft fill over the canvas (expected rgb(${expected}))`));

  const ratios = {
    'white on --ms-accent-strong': [contrast(WHITE, strong), 4.5],
    'white on --ms-accent-strong-hover': [contrast(WHITE, strongHover), 4.5],
    '--ms-accent on the canvas': [contrast(accent, CANVAS), 4.5],
    '--ms-focus on the canvas': [contrast(focus, CANVAS), 3],
    '--ms-accent-fg on --ms-accent-tint over surface 2': [
      contrast(hex(get('--ms-accent-fg')), over(rgba(get('--ms-accent-tint')).rgb, 0.2, SURFACE_2)), 4.5]
  };
  for (const [what, [ratio, min]] of Object.entries(ratios)) {
    assert.ok(ratio >= min, `${name}: ${what} is ${ratio.toFixed(2)}:1, needs ${min}:1`);
  }
}

// --- tests ------------------------------------------------------------------

test('relative links and heading anchors in the docs resolve', () => {
  const problems = [];
  for (const doc of DOCS) {
    const md = read(doc);
    for (const link of linksOf(md)) {
      if (/^(https?:|mailto:)/.test(link)) continue;
      const [file, anchor] = link.split('#');
      const target = file ? path.normalize(path.join(path.dirname(doc), file)) : doc;
      if (!fs.existsSync(path.join(ROOT, target))) {
        problems.push(`${doc}: ${link} (missing ${target})`);
        continue;
      }
      if (anchor && target.endsWith('.md') && !anchorsOf(read(target)).has(anchor)) {
        problems.push(`${doc}: ${link} (no heading #${anchor} in ${target})`);
      }
    }
  }
  assert.deepEqual(problems, []);
});

test('install snippets pin the current release (or track main)', () => {
  const tag = `v${pkg.version}`;
  let pinned = 0;
  for (const doc of DOCS) {
    for (const m of read(doc).matchAll(/cdn\.jsdelivr\.net\/gh\/McEveritts\/Moonstone@([^/\s"')]+)\/moonstone\.css/g)) {
      assert.ok(m[1] === tag || m[1] === 'main', `${doc}: jsDelivr ref @${m[1]} should be @${tag} or @main`);
      if (doc === 'README.md' && m[1] === tag) pinned += 1;
    }
  }
  assert.ok(pinned >= 1, `README.md has an @${tag} install snippet`);
  assert.match(read('CHANGELOG.md'), new RegExp(`^## \\[?${pkg.version.replace(/\./g, '\\.')}\\]?`, 'm'),
    'CHANGELOG.md has an entry for the package version');
});

test('every preset is valid Moonstone CSS that only sets real tokens', () => {
  const blocks = cssBlocks(read('docs/presets.md'));
  assert.ok(blocks.length >= 5, 'presets.md has its snippets');
  for (const css of blocks) {
    assert.doesNotThrow(() => build.validateSyntax(css), css);
    assert.doesNotThrow(() => build.validateOffline(css), css);
    // A preset is pasted after the theme, so the theme's tokens count as set.
    assert.doesNotThrow(() => build.validateContract(css, { context: built }), css);
    for (const t of tokenMap(css).keys()) assert.ok(defaults.has(t), `preset sets unknown token ${t}`);
    for (const m of css.matchAll(/var\((--ms-[a-z0-9-]+)/g)) assert.ok(defaults.has(m[1]), `preset uses unknown token ${m[1]}`);
  }
});

test('the default accent and every accent preset are consistent and readable', () => {
  checkAccent('default indigo', defaults);
  const presets = cssBlocks(read('docs/presets.md')).filter((css) => /MOONSTONE ACCENT:/.test(css));
  assert.ok(presets.length >= 3, 'presets.md has accent presets');
  for (const css of presets) {
    checkAccent(/MOONSTONE ACCENT:\s*([A-Z ]+)/.exec(css)[1].trim(), tokenMap(css));
  }
});
