/**
 * Selector existence audit for Moonstone.
 *
 * Extracts every class and id token used in a selector and checks that it
 * exists in an upstream jellyfin-web tree. The tree can be a source checkout
 * (jellyfin-web/src) or a built web directory (e.g. /usr/share/jellyfin/web),
 * so the audit can run against exactly what a server ships.
 *
 *   MOONSTONE_UPSTREAM_DIR=/usr/share/jellyfin/web node scripts/precise_audit.js
 *
 * Material UI classes are generated at runtime ("MuiButton" + "-root"). The
 * bundle lists each component's slots (generateUtilityClasses("MuiButton",
 * ["root", "text", ...])), so a Mui<Component>-<slot> token passes only when
 * that slot is in the list. A component with no list upstream falls back to
 * checking that its name occurs. Translation chunks (*-json.*.chunk.js) are
 * left out of the corpus: they hold prose, not class names.
 */

'use strict';

const fs = require('fs');
const path = require('path');

const ROOT_DIR = path.resolve(__dirname, '..');
const TEXT_EXT = new Set(['.js', '.jsx', '.ts', '.tsx', '.html', '.css', '.scss']);

// Classes added at runtime from string concatenation or MUI global states.
const ALLOWLIST = new Set([
  'layout-desktop',
  'layout-mobile',
  'layout-tv',
  'show-focus',
  'Mui-selected',
  'Mui-checked',
  'Mui-focused',
  'Mui-focusVisible',
  'Mui-disabled',
  'Mui-expanded',
  'Mui-active',
  'Mui-error'
]);

function resolveUpstreamDir() {
  const envDir = process.env.MOONSTONE_UPSTREAM_DIR;
  if (envDir) {
    if (!fs.existsSync(envDir)) {
      throw new Error(`MOONSTONE_UPSTREAM_DIR does not exist: ${envDir}`);
    }
    return envDir;
  }
  for (const cand of [path.join(ROOT_DIR, 'upstream', 'jellyfin-web', 'src'), path.join(ROOT_DIR, 'upstream', 'web')]) {
    if (fs.existsSync(cand)) return cand;
  }
  return null;
}

const LOCALE_CHUNK = /-json\.[0-9a-f]+\.chunk\.js$/;

let corpusCache = null;
function loadCorpus(dir) {
  if (corpusCache && corpusCache.dir === dir) return corpusCache.text;
  const chunks = [];
  const stack = [dir];
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = fs.readdirSync(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
      const full = path.join(cur, entry.name);
      if (entry.isDirectory()) stack.push(full);
      else if (entry.isFile() && TEXT_EXT.has(path.extname(entry.name)) && !LOCALE_CHUNK.test(entry.name)) {
        chunks.push(fs.readFileSync(full, 'utf8'));
      }
    }
  }
  corpusCache = { dir, text: chunks.join('\n') };
  return corpusCache.text;
}

function extractSelectors(cssText) {
  const noComments = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  const preludes = [];
  let buf = '';
  for (const ch of noComments) {
    if (ch === '{') {
      const t = buf.trim();
      if (t && !t.startsWith('@')) preludes.push(t);
      buf = '';
    } else if (ch === '}' || ch === ';') {
      buf = '';
    } else {
      buf += ch;
    }
  }

  const classes = new Set();
  const ids = new Set();
  for (const group of preludes) {
    let s = group.replace(/\[[^\]]*\]/g, ' ');
    // Keep the contents of :not()/:has()/:is()/:where() - they are real selectors too.
    s = s.replace(/::?[a-zA-Z-]+(?=\()/g, ' ').replace(/[()]/g, ' ');
    s = s.replace(/::?[a-zA-Z-]+/g, ' ');
    for (const m of s.matchAll(/\.([a-zA-Z_][a-zA-Z0-9_-]*)/g)) classes.add(m[1]);
    for (const m of s.matchAll(/#([a-zA-Z_][a-zA-Z0-9_-]*)/g)) ids.add(m[1]);
  }
  return { classes: [...classes].sort(), ids: [...ids].sort() };
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// "MuiButton" -> Set of slot names, from generateUtilityClasses calls.
const slotCache = new Map();
function muiSlots(corpus) {
  if (slotCache.has(corpus)) return slotCache.get(corpus);
  const slots = new Map();
  for (const m of corpus.matchAll(/"(Mui[A-Za-z]+)",\[((?:"[A-Za-z0-9]+",?)+)\]/g)) {
    const set = slots.get(m[1]) || new Set();
    for (const slot of m[2].matchAll(/"([A-Za-z0-9]+)"/g)) set.add(slot[1]);
    slots.set(m[1], set);
  }
  slotCache.set(corpus, slots);
  return slots;
}

function tokenExists(token, corpus) {
  if (ALLOWLIST.has(token)) return true;
  if (token.startsWith('ms-')) return true; // Moonstone-owned hooks
  const mui = /^(Mui[A-Za-z]+)-([A-Za-z][A-Za-z0-9]*)$/.exec(token);
  if (mui) {
    const listed = muiSlots(corpus).get(mui[1]);
    if (listed) return listed.has(mui[2]);
  }
  const re = new RegExp(`(?<![-_a-zA-Z0-9])${escapeRe(token)}(?![-_a-zA-Z0-9])`);
  if (re.test(corpus)) return true;
  if (mui && new RegExp(`(?<![A-Za-z])${mui[1]}(?![A-Za-z])`).test(corpus)) return true;
  return false;
}

// An id has to appear as an id upstream (an id attribute or property, a
// getElementById call, or a #selector), not just as text: a page can carry
// the same word as a class, which #word would never match.
function idExists(token, corpus) {
  if (ALLOWLIST.has(token)) return true;
  if (token.startsWith('ms-')) return true; // Moonstone-owned hooks
  const t = escapeRe(token);
  const end = '(?![-_a-zA-Z0-9])';
  const patterns = [
    `\\bid\\s*[:=]\\s*\\\\?["'\`]${t}${end}`,
    `getElementById\\(\\s*["'\`]${t}${end}`,
    `[\\s"'\`,>{};(]#${t}${end}`,
  ];
  return patterns.some((p) => new RegExp(p).test(corpus));
}

function auditCss(cssText, upstreamDir) {
  const corpus = loadCorpus(upstreamDir);
  const { classes, ids } = extractSelectors(cssText);
  const dead = [];
  for (const c of classes) if (!tokenExists(c, corpus)) dead.push(`.${c}`);
  for (const i of ids) if (!idExists(i, corpus)) dead.push(`#${i}`);
  return dead;
}

function runAudit() {
  const upstream = resolveUpstreamDir();
  if (!upstream) {
    console.log('Upstream jellyfin-web not found; set MOONSTONE_UPSTREAM_DIR to enable the selector audit.');
    return true;
  }
  const srcDir = path.join(ROOT_DIR, 'src');
  let total = 0;
  for (const file of fs.readdirSync(srcDir).filter((f) => f.endsWith('.css')).sort()) {
    const css = fs.readFileSync(path.join(srcDir, file), 'utf8');
    const dead = auditCss(css, upstream);
    const { classes, ids } = extractSelectors(css);
    if (dead.length) {
      total += dead.length;
      console.log(`  ✖ ${file}: ${dead.length} unknown token(s): ${dead.join(', ')}`);
    } else {
      console.log(`  ✔ ${file}: ${classes.length + ids.length} tokens verified`);
    }
  }
  if (total) {
    console.error(`\nSelector audit failed: ${total} token(s) not found in ${upstream}`);
    return false;
  }
  console.log(`\nSelector audit passed against ${upstream}`);
  return true;
}

if (require.main === module) {
  if (!runAudit()) process.exit(1);
}

module.exports = { resolveUpstreamDir, extractSelectors, auditCss, tokenExists, idExists, ALLOWLIST };
