/**
 * Moonstone build script.
 *
 * Concatenates src/*.css in a fixed order into moonstone.css, embeds the Inter
 * typeface as a data: URI, and enforces three gates before writing:
 *
 *   1. Syntax      balanced braces, brackets, parentheses, comments and strings.
 *   2. Offline     no active @import and no external http(s) URLs.
 *   3. Contract    the McHub v0.2.0 / AetherFlow UI v2 ("Softened A") design
 *                  contract: no gradients, no backdrop-filter, no text-shadow,
 *                  no drop-shadow/blur filters, overlay-only box-shadow, radius
 *                  values from the 0/4/6/8/12/50% scale, font-weight <= 600 and
 *                  literal font sizes >= 12px.
 *
 * Optional: with MOONSTONE_UPSTREAM_DIR pointing at a jellyfin-web source tree
 * or a built web directory (e.g. /usr/share/jellyfin/web), every class and id
 * selector must also exist upstream.
 *
 * Usage:
 *   node build.js           build moonstone.css
 *   node build.js --check   fail if moonstone.css is missing or out of date
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = __dirname;
const SRC_DIR = path.join(ROOT, 'src');
const OUTPUT_FILE = path.join(ROOT, 'moonstone.css');
const FONT_FILE = path.join(ROOT, 'assets', 'fonts', 'Inter-latin.woff2');
const FONT_LICENSE_FILE = path.join(ROOT, 'assets', 'fonts', 'LICENSE-Inter.txt');
const PKG = require('./package.json');

const MODULE_ORDER = [
  '01-tokens.css',
  '02-canvas.css',
  '03-typography.css',
  '04-shell.css',
  '05-cards.css',
  '06-item-detail.css',
  '07-player-osd.css',
  '08-dialogs-inputs.css',
  '09-login.css',
  '10-accessibility.css',
  '11-live-tv.css',
  '12-music-readers.css',
  '13-modern-shell.css'
];

// Latin subset of Inter (same unicode-range McHub v0.2.0 uses for AF Inter).
const LATIN_RANGE =
  'U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, ' +
  'U+0304, U+0308, U+0329, U+2000-206F, U+20AC, U+2122, U+2191, U+2193, ' +
  'U+2212, U+2215, U+FEFF, U+FFFD';

const ALLOWED_RADIUS = new Set([
  '0', '0px', '4px', '6px', '8px', '12px', '50%',
  'var(--ms-radius-control)', 'var(--ms-radius-sm)', 'var(--ms-radius-md)', 'var(--ms-radius-lg)',
  'inherit', 'initial', 'unset'
]);

const ALLOWED_BOX_SHADOW = new Set([
  'none', 'var(--ms-shadow-popover)', 'inherit', 'initial', 'unset'
]);

function banner() {
  return `/**
 * Moonstone ${PKG.version} - flat slate Custom CSS theme for Jellyfin Web 12.2+ & Jellyfin Media Player
 * Design language: McHub v0.2.0 / AetherFlow UI v2 ("Softened A")
 * https://github.com/McEveritts/Moonstone
 * License: MIT. Embedded Inter typeface: SIL Open Font License 1.1 (full text below)
 *
 * Self-contained: no external fonts, images or imports.
 */
`;
}

// The OFL asks every copy of the font to carry its copyright notice and the
// licence, and moonstone.css is shared on its own, so the full text goes in.
function fontLicense() {
  const text = fs.readFileSync(FONT_LICENSE_FILE, 'utf8').replace(/\r\n?/g, '\n').trim();
  if (text.includes('*/')) throw new Error('LICENSE-Inter.txt would end the CSS comment early');
  return `
/*! The embedded "Moonstone Inter" below is a latin subset of Inter, used under
    the SIL Open Font License 1.1:

${text.split('\n').map((line) => (line ? `    ${line}` : '')).join('\n')}
*/
`;
}

function fontFace() {
  const data = fs.readFileSync(FONT_FILE).toString('base64');
  return `${fontLicense()}
/* >>> GENERATED: embedded Inter (latin, variable 100-900) as "Moonstone Inter" <<< */
@font-face {
  font-family: "Moonstone Inter";
  font-style: normal;
  font-weight: 100 900;
  font-display: swap;
  src: url("data:font/woff2;base64,${data}") format("woff2");
  unicode-range: ${LATIN_RANGE};
}
`;
}

// ---------------------------------------------------------------------------
// Gate 1: syntax
// ---------------------------------------------------------------------------
function validateSyntax(css) {
  let braces = 0;
  let brackets = 0;
  let parens = 0;
  let inComment = false;
  let inString = null;
  let line = 1;

  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    const next = css[i + 1];
    if (ch === '\n') line++;

    if (inComment) {
      if (ch === '*' && next === '/') {
        inComment = false;
        i++;
      }
      continue;
    }
    if (inString) {
      if (ch === '\\') {
        i++;
        continue;
      }
      if (ch === inString) inString = null;
      continue;
    }
    if (ch === '/' && next === '*') {
      inComment = true;
      i++;
      continue;
    }
    if (ch === '"' || ch === "'") {
      inString = ch;
      continue;
    }
    if (ch === '{') braces++;
    if (ch === '}') {
      braces--;
      if (braces < 0) throw new Error(`Syntax: unmatched '}' at line ${line}`);
    }
    if (ch === '[') brackets++;
    if (ch === ']') {
      brackets--;
      if (brackets < 0) throw new Error(`Syntax: unmatched ']' at line ${line}`);
    }
    if (ch === '(') parens++;
    if (ch === ')') {
      parens--;
      if (parens < 0) throw new Error(`Syntax: unmatched ')' at line ${line}`);
    }
  }
  if (inComment) throw new Error('Syntax: unclosed comment');
  if (inString) throw new Error('Syntax: unclosed string');
  if (braces !== 0) throw new Error(`Syntax: ${braces} unclosed '{'`);
  if (brackets !== 0) throw new Error(`Syntax: ${brackets} unclosed '['`);
  if (parens !== 0) throw new Error(`Syntax: ${parens} unclosed '('`);
}

function stripComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

// ---------------------------------------------------------------------------
// Gate 2: offline
// ---------------------------------------------------------------------------
function validateOffline(css) {
  const body = stripComments(css);
  const problems = [];
  if (/@import\b/i.test(body)) problems.push('active @import');
  const urls = body.match(/url\(\s*['"]?\s*(?:https?:)?\/\/[^)]*\)/gi) || [];
  for (const u of urls) problems.push(`external url ${u.slice(0, 80)}`);
  if (problems.length) {
    throw new Error(`Offline gate failed:\n  ${problems.join('\n  ')}`);
  }
}

// ---------------------------------------------------------------------------
// Gate 3: design contract
// ---------------------------------------------------------------------------
function* declarations(css) {
  // Walk blocks; yield { selector, prop, value } for every declaration.
  const body = stripComments(css).replace(/url\((?:[^()"']|"[^"]*"|'[^']*')*\)/g, 'url()');
  const stack = [];
  let buf = '';
  for (let i = 0; i < body.length; i++) {
    const ch = body[i];
    if (ch === '{') {
      stack.push(buf.trim());
      buf = '';
    } else if (ch === '}') {
      const selector = stack.pop() || '';
      for (const part of buf.split(';')) {
        const idx = part.indexOf(':');
        if (idx < 0) continue;
        const prop = part.slice(0, idx).trim().toLowerCase();
        const value = part.slice(idx + 1).trim();
        if (!prop) continue;
        yield { selector, prop, value };
      }
      buf = '';
    } else {
      buf += ch;
    }
  }
}

function splitTopLevel(value, sep) {
  const out = [];
  let depth = 0;
  let cur = '';
  for (const ch of value) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (depth === 0 && sep.test(ch)) {
      if (cur.trim()) out.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.trim()) out.push(cur.trim());
  return out;
}

// Jellyfin's root font size is 93% (desktop) or 90% (mobile), so relative
// sizes must stay >= 0.84 to land at or above 12px (0.84 x 14.4px = 12.1px).
const MIN_RELATIVE = 0.84;

function fontSizeOk(value) {
  const v = value.toLowerCase();
  if (/^(inherit|initial|unset|revert|100%|1em|1rem)$/.test(v)) return true;
  if (/(x+-small|smaller)\b/.test(v)) return false;
  const nums = [...v.matchAll(/(-?\d*\.?\d+)([a-z%]*)/g)];
  for (const [, n, unit] of nums) {
    const num = parseFloat(n);
    if (unit === 'px' && num < 12) return false;
    if (unit === 'pt' && num < 9) return false;
    if ((unit === 'rem' || unit === 'em') && num < MIN_RELATIVE) return false;
    if (unit === '%' && num < MIN_RELATIVE * 100) return false;
    // Viewport, character and other units can't be checked against 12px.
    if (unit && !['px', 'pt', 'rem', 'em', '%'].includes(unit)) return false;
  }
  return true;
}

function validateContract(css) {
  const violations = [];
  const report = (d, why) => violations.push(`${why}\n      ${d.selector.slice(0, 110)} { ${d.prop}: ${d.value.slice(0, 90)} }`);

  for (const d of declarations(css)) {
    if (d.selector.startsWith('@font-face')) continue;
    const value = d.value.replace(/!important/gi, '').trim();
    const lower = value.toLowerCase();

    if (/gradient\(/.test(lower)) report(d, 'gradient');
    if ((d.prop === 'backdrop-filter' || d.prop === '-webkit-backdrop-filter') && lower !== 'none') {
      report(d, 'backdrop-filter');
    }
    if (d.prop === 'text-shadow' && lower !== 'none') report(d, 'text-shadow');
    if ((d.prop === 'filter' || d.prop === '-webkit-filter') && /(drop-shadow|blur)\(/.test(lower)) {
      report(d, 'filter drop-shadow/blur');
    }
    if (d.prop === 'box-shadow' && !ALLOWED_BOX_SHADOW.has(lower)) {
      report(d, 'box-shadow must be none or var(--ms-shadow-popover)');
    }
    if (/^border(-[a-z]+)*-radius$/.test(d.prop)) {
      const parts = splitTopLevel(lower, /[\s/]/);
      for (const p of parts) {
        if (!ALLOWED_RADIUS.has(p)) {
          report(d, `radius ${p} not in 0/4/6/8/12/50% scale`);
          break;
        }
      }
    }
    if (d.prop === 'font-weight') {
      if (/^(bold|bolder)$/.test(lower)) report(d, 'font-weight bold');
      const n = parseInt(lower, 10);
      if (!Number.isNaN(n) && n > 600) report(d, 'font-weight > 600');
    }
    if ((d.prop === 'font-size' || d.prop.startsWith('--ms-text-')) && !fontSizeOk(lower)) {
      report(d, 'font-size < 12px');
    }
    if (d.prop === 'font') report(d, 'font shorthand (use longhands)');
  }

  if (violations.length) {
    throw new Error(`Design contract failed (${violations.length}):\n  ${violations.slice(0, 60).join('\n  ')}`);
  }
}

// ---------------------------------------------------------------------------
// Build
// ---------------------------------------------------------------------------
function assemble() {
  let css = banner();
  css += fontFace();
  for (const file of MODULE_ORDER) {
    const filePath = path.join(SRC_DIR, file);
    if (!fs.existsSync(filePath)) throw new Error(`Missing module: src/${file}`);
    const content = fs.readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n').trimEnd();
    css += `\n/* >>> MODULE: ${file} <<< */\n${content}\n`;
  }
  return css;
}

function selectorGate(css) {
  const { resolveUpstreamDir, auditCss } = require('./scripts/precise_audit');
  const upstream = resolveUpstreamDir();
  if (!upstream) {
    console.log('  - Selector gate skipped (set MOONSTONE_UPSTREAM_DIR to a jellyfin-web src/ or built web/ dir).');
    return;
  }
  const dead = auditCss(stripComments(css), upstream);
  if (dead.length) {
    throw new Error(`Selector gate failed: ${dead.length} selector token(s) not found upstream:\n  ${dead.join(', ')}`);
  }
  console.log(`  ✔ Selector gate: every class/id exists in ${upstream}`);
}

function main() {
  const check = process.argv.includes('--check');
  const css = assemble();

  validateSyntax(css);
  console.log('  ✔ Syntax: balanced braces, brackets, parentheses, comments and strings');
  validateOffline(css);
  console.log('  ✔ Offline: no @import and no external URLs');
  validateContract(css);
  console.log('  ✔ Contract: flat, overlay-only shadows, 0/4/6/8/12/50% radii, weights <= 600, sizes >= 12px');
  selectorGate(css);

  const sha = crypto.createHash('sha256').update(css).digest('hex');
  if (check) {
    const current = fs.existsSync(OUTPUT_FILE) ? fs.readFileSync(OUTPUT_FILE, 'utf8') : '';
    if (current !== css) {
      console.error('✖ moonstone.css is out of date. Run `npm run build` and commit the result.');
      process.exit(1);
    }
    console.log(`✔ moonstone.css is up to date (${(css.length / 1024).toFixed(1)} KiB, sha256 ${sha.slice(0, 16)})`);
    return;
  }

  fs.writeFileSync(OUTPUT_FILE, css, 'utf8');
  console.log(`\nBuilt moonstone.css ${PKG.version}`);
  console.log(`  Size:   ${(Buffer.byteLength(css) / 1024).toFixed(1)} KiB`);
  console.log(`  Lines:  ${css.split('\n').length}`);
  console.log(`  SHA256: ${sha}`);
}

module.exports = {
  MODULE_ORDER,
  ALLOWED_RADIUS,
  ALLOWED_BOX_SHADOW,
  assemble,
  declarations,
  fontSizeOk,
  stripComments,
  validateContract,
  validateOffline,
  validateSyntax
};

if (require.main === module) {
  try {
    main();
  } catch (err) {
    console.error(`\n✖ ${err.message}`);
    process.exit(1);
  }
}
