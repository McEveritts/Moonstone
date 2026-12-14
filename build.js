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

// The token box-shadow may name is McHub's popover shadow, or none: it can't
// be set to another shadow either (by a preset, say).
const ALLOWED_POPOVER_SHADOW = new Set(['none', '0 24px 60px -20px rgba(0, 0, 0, 0.9)']);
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
  // One entry per open block: true for an at-rule, false for a style rule.
  const blocks = [];
  let prelude = '';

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
    if (ch === '{') {
      // The gates read flat rules: a block inside a style rule (CSS nesting)
      // would hide the declarations before it from them.
      if (blocks.length && !blocks[blocks.length - 1]) {
        throw new Error(`Syntax: nested rule at line ${line} (the gates read flat CSS; write it out in full)`);
      }
      blocks.push(prelude.trim().startsWith('@'));
      prelude = '';
      braces++;
    }
    if (ch === '}') {
      braces--;
      if (braces < 0) throw new Error(`Syntax: unmatched '}' at line ${line}`);
      blocks.pop();
      prelude = '';
    }
    if (ch === ';') prelude = '';
    else if (ch !== '{' && ch !== '}') prelude += ch;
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

// Comments go; strings stay, and a "/*" inside a string isn't a comment.
function stripComments(css) {
  let out = '';
  let inString = null;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (inString) {
      out += ch;
      if (ch === '\\' && i + 1 < css.length) {
        out += css[++i];
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }
    if (ch === '/' && css[i + 1] === '*') {
      const end = css.indexOf('*/', i + 2);
      i = end < 0 ? css.length : end + 1;
      continue;
    }
    if (ch === '"' || ch === "'") inString = ch;
    out += ch;
  }
  return out;
}

// Blank out what's inside each string (same length, newlines kept), so braces,
// semicolons and colons in content or attribute values aren't read as
// structure.
function maskStrings(css) {
  let out = '';
  let inString = null;
  for (let i = 0; i < css.length; i++) {
    const ch = css[i];
    if (inString) {
      if (ch === '\\' && i + 1 < css.length) {
        out += '  ';
        i++;
      } else if (ch === inString) {
        inString = null;
        out += ch;
      } else {
        out += ch === '\n' ? '\n' : ' ';
      }
      continue;
    }
    if (ch === '"' || ch === "'") inString = ch;
    out += ch;
  }
  return out;
}

// ---------------------------------------------------------------------------
// Gate 2: offline
// ---------------------------------------------------------------------------
function validateOffline(css) {
  const body = stripComments(css);
  const problems = [];
  if (/@import\b/i.test(maskStrings(body))) problems.push('active @import');
  // A data: URI is inline, whatever text it holds (an SVG's xmlns, say). Any
  // other absolute or protocol-relative reference, in url(), image-set() or
  // a bare string, would reach the network.
  const inline = body
    .replace(/(["'])data:(?:\\[\s\S]|(?!\1)[\s\S])*\1/gi, '""')
    .replace(/url\(\s*data:[^)]*\)/gi, 'url()');
  for (const m of inline.matchAll(/(?:https?:)?\/\/[^\s"'()]+/gi)) {
    problems.push(`external reference ${m[0].slice(0, 80)}`);
  }
  // A relative url() resolves against the page that holds the Custom CSS, so
  // it would load from the Jellyfin server, or not at all.
  for (const m of inline.matchAll(/url\(\s*(["']?)([^)"']*)\1\s*\)/gi)) {
    if (m[2].trim() && !/^(?:https?:)?\/\//i.test(m[2].trim())) problems.push(`relative reference ${m[0].slice(0, 80)}`);
  }
  if (problems.length) {
    throw new Error(`Offline gate failed:\n  ${problems.join('\n  ')}`);
  }
}

// ---------------------------------------------------------------------------
// Gate 3: design contract
// ---------------------------------------------------------------------------
function* declarations(css) {
  // Walk blocks; yield { selector, prop, value } for every declaration.
  // Strings are blanked first, so a "}" or ";" in one can't end a block or a
  // declaration early.
  const body = maskStrings(stripComments(css)).replace(/url\((?:[^()"']|"[^"]*"|'[^']*')*\)/g, 'url()');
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
// Font sizes are worked out in px. rem, em and % are taken against Jellyfin's
// smallest root (14.4px); em and % are relative to the parent, which is
// assumed to be no smaller than the root. calc(), min(), max(), clamp() and
// var() are evaluated; anything that can't be (viewport units, unknown
// properties, keywords that shrink text) fails closed.
const ROOT_PX = 14.4;
const MIN_FONT_PX = 12;
const SAFE_FONT_KEYWORDS = new Set([
  'inherit', 'initial', 'unset', 'revert', 'revert-layer',
  'medium', 'large', 'x-large', 'xx-large', 'xxx-large', 'larger'
]);
const UNIT_PX = { px: 1, pt: 4 / 3, pc: 16, rem: ROOT_PX, em: ROOT_PX, '%': ROOT_PX / 100 };

// Every custom property the CSS declares, with each value it's given.
function customProperties(css) {
  const map = new Map();
  for (const d of declarations(css)) {
    if (!d.prop.startsWith('--')) continue;
    const value = d.value.replace(/!\s*important/gi, '').trim();
    if (!map.has(d.prop)) map.set(d.prop, []);
    map.get(d.prop).push(value);
  }
  return map;
}

function tokenize(expr) {
  const tokens = [];
  const re = /\s*(?:(-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)([a-z%]*)|(--[a-z0-9-]+)|([a-z-]+)\(|([-+*/(),]))/giy;
  let m;
  let at = 0;
  while (at < expr.length) {
    re.lastIndex = at;
    m = re.exec(expr);
    if (!m) {
      if (/^\s*$/.test(expr.slice(at))) break;
      throw new Error(`can't read "${expr.slice(at, at + 20)}"`);
    }
    at = re.lastIndex;
    if (m[1] !== undefined) tokens.push({ t: 'num', n: parseFloat(m[1]), unit: m[2].toLowerCase() });
    else if (m[3]) tokens.push({ t: 'ident', v: m[3] });
    else if (m[4]) tokens.push({ t: 'fn', v: m[4].toLowerCase() });
    else tokens.push({ t: 'op', v: m[5] });
  }
  return tokens;
}

// Evaluate a length expression to the range of values it can take:
// { kind: 'px' or 'n', lo, hi }. A var() can be any value it is ever given,
// or its fallback, and the arithmetic follows the whole range, so lo is the
// smallest size the expression can reach, also where a var() is subtracted.
function evaluateLength(expr, vars, depth = 0) {
  if (depth > 8) throw new Error('var() nests too deep');
  const tokens = tokenize(expr);
  let i = 0;
  const peek = () => tokens[i];
  const take = (v) => {
    const tok = tokens[i++];
    if (!tok || (v && tok.v !== v)) throw new Error(`expected ${v || 'a value'}`);
    return tok;
  };
  const scalar = (x) => x.kind === 'n';
  const exact = (kind, v) => ({ kind, lo: v, hi: v });
  const span = (kind, values) => ({ kind, lo: Math.min(...values), hi: Math.max(...values) });
  const combine = (a, b, op) => {
    if (op === '+' || op === '-') {
      if (scalar(a) !== scalar(b)) throw new Error('adds a length and a number');
      return op === '+' ? { kind: a.kind, lo: a.lo + b.lo, hi: a.hi + b.hi } : { kind: a.kind, lo: a.lo - b.hi, hi: a.hi - b.lo };
    }
    if (op === '*') {
      if (!scalar(a) && !scalar(b)) throw new Error('multiplies two lengths');
      return span(scalar(a) && scalar(b) ? 'n' : 'px', [a.lo * b.lo, a.lo * b.hi, a.hi * b.lo, a.hi * b.hi]);
    }
    if (!scalar(b) || (b.lo <= 0 && b.hi >= 0)) throw new Error('divides by a length or zero');
    return span(a.kind, [a.lo / b.lo, a.lo / b.hi, a.hi / b.lo, a.hi / b.hi]);
  };
  const args = () => {
    const list = [sum()];
    while (peek() && peek().v === ',') { take(','); list.push(sum()); }
    take(')');
    return list;
  };
  const extreme = (list, pick) => {
    if (list.some(scalar) !== list.every(scalar)) throw new Error('mixes lengths and numbers');
    return { kind: list[0].kind, lo: pick(...list.map((x) => x.lo)), hi: pick(...list.map((x) => x.hi)) };
  };
  function atom() {
    const tok = take();
    if (tok.t === 'num') {
      if (!tok.unit) return exact('n', tok.n);
      if (!(tok.unit in UNIT_PX)) throw new Error(`unit ${tok.unit} can't be checked against ${MIN_FONT_PX}px`);
      return exact('px', tok.n * UNIT_PX[tok.unit]);
    }
    if (tok.t === 'op' && tok.v === '(') { const v = sum(); take(')'); return v; }
    if (tok.t === 'op' && tok.v === '-') { const v = atom(); return { kind: v.kind, lo: -v.hi, hi: -v.lo }; }
    if (tok.t === 'fn' && tok.v === 'calc') { const v = sum(); take(')'); return v; }
    if (tok.t === 'fn' && tok.v === 'min') return extreme(args(), Math.min);
    if (tok.t === 'fn' && tok.v === 'max') return extreme(args(), Math.max);
    if (tok.t === 'fn' && tok.v === 'clamp') {
      const [lo, mid, hi] = args();
      return extreme([lo, extreme([mid, hi], Math.min)], Math.max);
    }
    if (tok.t === 'fn' && tok.v === 'var') {
      const name = take().v;
      const candidates = [...(vars.get(name) || [])];
      if (peek() && peek().v === ',') {
        take(',');
        let fallback = '';
        let nest = 0;
        while (peek() && !(nest === 0 && peek().v === ')')) {
          const t = take();
          if (t.t === 'fn' || t.v === '(') nest++;
          if (t.v === ')') nest--;
          fallback += t.t === 'num' ? `${t.n}${t.unit} ` : t.t === 'fn' ? `${t.v}(` : `${t.v} `;
        }
        candidates.push(fallback);
      }
      take(')');
      if (!candidates.length) throw new Error(`${name} is never set`);
      const values = candidates.map((c) => evaluateLength(c, vars, depth + 1));
      if (values.some(scalar) !== values.every(scalar)) throw new Error(`${name} is set to both lengths and numbers`);
      return { kind: values[0].kind, lo: Math.min(...values.map((x) => x.lo)), hi: Math.max(...values.map((x) => x.hi)) };
    }
    throw new Error(`can't evaluate ${tok.v || tok.n}`);
  }
  function product() {
    let v = atom();
    while (peek() && (peek().v === '*' || peek().v === '/')) {
      const op = take().v;
      v = combine(v, atom(), op);
    }
    return v;
  }
  function sum() {
    let v = product();
    while (peek() && (peek().v === '+' || peek().v === '-')) {
      const op = take().v;
      v = combine(v, product(), op);
    }
    return v;
  }
  const result = sum();
  if (i !== tokens.length) throw new Error('trailing input');
  return result;
}

// Why a font size breaks the 12px floor, or null when it doesn't.
function fontSizeProblem(value, vars = new Map()) {
  const v = value.replace(/!\s*important/gi, '').trim().toLowerCase();
  if (SAFE_FONT_KEYWORDS.has(v)) return null;
  if (/^(xx?-small|small|smaller|xxx-small)$/.test(v)) return `keyword ${v} can fall under ${MIN_FONT_PX}px`;
  let result;
  try {
    result = evaluateLength(v, vars);
  } catch (e) {
    return e.message;
  }
  if (result.kind === 'n') return result.lo === 0 && result.hi === 0 ? 'zero' : 'a number with no unit';
  // Tolerance for decimals such as 0.8333rem.
  if (result.lo < MIN_FONT_PX - 0.01) return `${Math.round(result.lo * 100) / 100}px`;
  return null;
}

function fontSizeOk(value, vars) {
  return fontSizeProblem(value, vars) === null;
}

// Why a font weight breaks the 600 ceiling, or null when it doesn't. var()
// is resolved, and every value the property is ever given must pass.
function fontWeightProblem(value, vars = new Map(), depth = 0) {
  const v = value.replace(/!\s*important/gi, '').trim().toLowerCase();
  if (depth > 8) return 'var() nests too deep';
  if (/^(normal|lighter|inherit|initial|unset|revert|revert-layer)$/.test(v)) return null;
  if (/^(bold|bolder)$/.test(v)) return v;
  if (/^\d+(\.\d+)?$/.test(v)) return parseFloat(v) > 600 ? `${v} is over 600` : null;
  const m = v.match(/^var\(\s*(--[a-z0-9-]+)\s*(?:,\s*(.+))?\)$/);
  if (!m) return `can't read ${v}`;
  const candidates = [...(vars.get(m[1]) || []), ...(m[2] ? [m[2]] : [])];
  if (!candidates.length) return `${m[1]} is never set`;
  for (const c of candidates) {
    const why = fontWeightProblem(c, vars, depth + 1);
    if (why) return `${m[1]}: ${why}`;
  }
  return null;
}

// context is extra CSS whose custom properties count as set: the built theme,
// when checking a preset that is pasted after it.
function validateContract(css, { context = '' } = {}) {
  const violations = [];
  const report = (d, why) => violations.push(`${why}\n      ${d.selector.slice(0, 110)} { ${d.prop}: ${d.value.slice(0, 90)} }`);
  const vars = customProperties(`${context}\n${css}`);

  for (const d of declarations(css)) {
    if (d.selector.startsWith('@font-face')) continue;
    const value = d.value.replace(/!\s*important/gi, '').trim();
    const lower = value.toLowerCase();

    if (/gradient\(/.test(lower)) report(d, 'gradient');
    if ((d.prop === 'backdrop-filter' || d.prop === '-webkit-backdrop-filter') && lower !== 'none') {
      report(d, 'backdrop-filter');
    }
    if (d.prop === 'text-shadow' && lower !== 'none') report(d, 'text-shadow');
    if ((d.prop === 'filter' || d.prop === '-webkit-filter') && /(drop-shadow|blur)\(/.test(lower)) {
      report(d, 'filter drop-shadow/blur');
    }
    if (/^(-(webkit|moz)-)?box-shadow$/.test(d.prop) && !ALLOWED_BOX_SHADOW.has(lower)) {
      report(d, 'box-shadow must be none or var(--ms-shadow-popover)');
    }
    if (d.prop === '--ms-shadow-popover' && !ALLOWED_POPOVER_SHADOW.has(lower.replace(/\s+/g, ' '))) {
      report(d, "--ms-shadow-popover must be McHub's popover shadow or none");
    }
    // The radius tokens themselves are held to the scale too, so a token or a
    // preset can't bring in another corner size through var().
    if (/^border(-[a-z]+)*-radius$/.test(d.prop) || d.prop.startsWith('--ms-radius-')) {
      const parts = splitTopLevel(lower, /[\s/]/);
      for (const p of parts) {
        if (!ALLOWED_RADIUS.has(p)) {
          report(d, `radius ${p} not in 0/4/6/8/12/50% scale`);
          break;
        }
      }
    }
    if (d.prop === 'font-weight' || /^--ms-(weight|font-weight)/.test(d.prop)) {
      const why = fontWeightProblem(lower, vars);
      if (why) report(d, `font-weight over 600 or unreadable (${why})`);
    }
    if (d.prop === 'font-size' || d.prop.startsWith('--ms-text-')) {
      const why = fontSizeProblem(lower, vars);
      if (why) report(d, `font-size under ${MIN_FONT_PX}px or unreadable (${why})`);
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
    console.log(`✔ moonstone.css is up to date (${(Buffer.byteLength(css) / 1024).toFixed(1)} KiB, sha256 ${sha.slice(0, 16)})`);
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
  customProperties,
  declarations,
  evaluateLength,
  fontSizeOk,
  fontSizeProblem,
  fontWeightProblem,
  maskStrings,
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
