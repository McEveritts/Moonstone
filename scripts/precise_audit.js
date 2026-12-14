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
 * Material UI classes are generated at runtime ("MuiButton" + "-root"), so a
 * Mui<Component>-<slot> token passes when the component name occurs upstream.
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
      else if (entry.isFile() && TEXT_EXT.has(path.extname(entry.name))) {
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

function tokenExists(token, corpus) {
  if (ALLOWLIST.has(token)) return true;
  if (token.startsWith('ms-')) return true; // Moonstone-owned hooks
  const re = new RegExp(`(?<![-_a-zA-Z0-9])${escapeRe(token)}(?![-_a-zA-Z0-9])`);
  if (re.test(corpus)) return true;
  const mui = /^(Mui[A-Za-z]+)-[A-Za-z][A-Za-z0-9]*$/.exec(token);
  if (mui && new RegExp(`(?<![A-Za-z])${mui[1]}(?![A-Za-z])`).test(corpus)) return true;
  return false;
}

function auditCss(cssText, upstreamDir) {
  const corpus = loadCorpus(upstreamDir);
  const { classes, ids } = extractSelectors(cssText);
  const dead = [];
  for (const c of classes) if (!tokenExists(c, corpus)) dead.push(`.${c}`);
  for (const i of ids) if (!tokenExists(i, corpus)) dead.push(`#${i}`);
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

module.exports = { resolveUpstreamDir, extractSelectors, auditCss, tokenExists, ALLOWLIST };
