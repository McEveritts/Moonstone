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
 * A class passes only where Jellyfin uses it as a class: in a stylesheet
 * selector, or in a JavaScript string that is a class attribute, a selector,
 * or a class list handed to the DOM (classList.add("hide"), className =
 * "card", " listItem-largeImage" added to a class list, a classnames-style
 * {"itemAction listItem-button": x} key). JavaScript identifiers such as
 * length or forEach, and words in messages, don't count.
 *
 * Material UI classes are generated at runtime ("MuiButton" + "-root"). The
 * bundle lists each component's slots (generateUtilityClasses("MuiButton",
 * ["root", "text", ...])), so a Mui<Component>-<slot> token passes only when
 * that slot is in the list. A component with no list upstream falls back to
 * checking that its name occurs. Translation chunks (*-json.*.chunk.js) are
 * left out of the corpus: they hold prose, not class names.
 *
 * Attribute selectors and combinators aren't checked against upstream markup;
 * the browser suites cover the structures the theme depends on.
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

// --- where upstream uses a word as a class ---------------------------------

// Words after which a slash starts a regular expression rather than a division.
const REGEX_AFTER_WORD = new Set(['return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void',
  'throw', 'instanceof', 'yield', 'await']);

// Every string literal and template-literal piece in a JavaScript source,
// with its offset. Comments, regular expressions and code are skipped.
function jsStrings(src) {
  const out = [];
  const n = src.length;
  const braces = []; // one counter per open ${ } inside a template literal
  let prev = ''; // what came before: 'id', 'num', 'str', 'kw', ')', ']', '}', '{' or 'op'
  let i = 0;
  function template(from) {
    let j = from;
    while (j < n) {
      const ch = src[j];
      if (ch === '\\') { j += 2; continue; }
      if (ch === '`') { out.push({ at: from, s: src.slice(from, j) }); return { end: j + 1, open: false }; }
      if (ch === '$' && src[j + 1] === '{') { out.push({ at: from, s: src.slice(from, j) }); return { end: j + 2, open: true }; }
      j++;
    }
    out.push({ at: from, s: src.slice(from) });
    return { end: n, open: false };
  }
  while (i < n) {
    const c = src[i];
    if (c === ' ' || c === '\n' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '/' && src[i + 1] === '/') { const e = src.indexOf('\n', i); i = e < 0 ? n : e; continue; }
    if (c === '/' && src[i + 1] === '*') { const e = src.indexOf('*/', i + 2); i = e < 0 ? n : e + 2; continue; }
    if (c === '"' || c === "'") {
      let j = i + 1;
      while (j < n && src[j] !== c && src[j] !== '\n') j += src[j] === '\\' ? 2 : 1;
      out.push({ at: i + 1, s: src.slice(i + 1, j) });
      i = j + 1; prev = 'str'; continue;
    }
    if (c === '`' || (c === '}' && braces.length && braces[braces.length - 1] === 0)) {
      if (c === '}') braces.pop();
      const r = template(i + 1);
      i = r.end;
      if (r.open) braces.push(0); else prev = 'str';
      continue;
    }
    if (c === '{' || c === '}') {
      if (braces.length) braces[braces.length - 1] += c === '{' ? 1 : -1;
      i++; prev = c; continue;
    }
    if (c === '/') {
      if (!['id', 'num', 'str', ')', ']', '}'].includes(prev)) {
        let j = i + 1;
        let inClass = false;
        while (j < n && src[j] !== '\n') {
          const ch = src[j];
          if (ch === '\\') { j += 2; continue; }
          if (inClass) { if (ch === ']') inClass = false; } else if (ch === '[') inClass = true; else if (ch === '/') break;
          j++;
        }
        j++;
        while (j < n && /[a-z]/i.test(src[j])) j++;
        i = j; prev = 'str'; continue;
      }
      i++; prev = 'op'; continue;
    }
    if (/[A-Za-z_$\u0080-\uffff]/.test(c)) {
      let j = i + 1;
      while (j < n && /[\w$\u0080-\uffff]/.test(src[j])) j++;
      prev = REGEX_AFTER_WORD.has(src.slice(i, j)) ? 'kw' : 'id';
      i = j; continue;
    }
    if (/[0-9]/.test(c) || (c === '.' && /[0-9]/.test(src[i + 1] || ''))) {
      let j = i + 1;
      while (j < n && /[\w.]/.test(src[j])) j++;
      i = j; prev = 'num'; continue;
    }
    prev = c === ')' || c === ']' ? c : 'op';
    i++;
  }
  return out;
}

const CLASS_WORD = /[A-Za-z_][\w-]*/g;
// A string handed to a class API, possibly after earlier arguments:
// el.classList.add("a", "b"), dom.addClass(el, "a"), className = "a b", {className: "a"}.
const CLASS_API = new RegExp('(?:classList\\s*\\.\\s*(?:add|remove|toggle|contains|replace)\\s*\\(|'
  + '(?:add|remove|toggle|has)Class\\s*\\(|getElementsByClassName\\s*\\(|[cC]lasses\\s*\\.\\s*push\\s*\\(|'
  + '\\b(?:class|className|classNames|classes|cssClass)\\s*(?:\\+?=|:))'
  + '\\s*(?:(?:"[^"\\n]*"|\'[^\'\\n]*\'|[\\w$.]+)\\s*,\\s*)*$');
// Words that mark a string as a message rather than a class list.
const PROSE = new Set(['a', 'an', 'the', 'as', 'to', 'of', 'is', 'are', 'be', 'for', 'in', 'on', 'and', 'or', 'not',
  'with', 'from', 'by', 'at', 'it', 'this', 'that', 'no']);
const TAGS = new Set(('a abbr article aside audio b body br button canvas div em fieldset figure footer form h1 h2 h3 '
  + 'h4 h5 h6 header hr html i iframe img input label legend li main nav ol option p path picture progress section '
  + 'select small source span strong sub summary sup svg table tbody td textarea th thead tr track ul video').split(' '));

// "div.card > .cardBox:not(.hide)" is a selector; "Cannot set read only .length" isn't.
function selectorLike(s) {
  const parts = s.split(/[\s,>+~]+/).filter(Boolean);
  return parts.length > 0 && parts.every((p) => /^[.#[:*]/.test(p) || TAGS.has(p.split(/[.#[:]/)[0].toLowerCase()));
}

function addWords(set, s) {
  for (const m of s.matchAll(CLASS_WORD)) set.add(m[0]);
}

function scanScript(src, classes) {
  let inClassAttribute = false; // the last string ended inside class="...
  for (const { at, s } of jsStrings(src)) {
    // '<button class="' + cls + ' btnPlay">' and `class="${cls} btnPlay"` carry on the attribute.
    if (inClassAttribute) addWords(classes, /^[^"'\\]*/.exec(s)[0]);
    for (const m of s.matchAll(/\bclass\s*=\s*\\?["']([^"'\\]*)/g)) addWords(classes, m[1]);
    inClassAttribute = /\bclass\s*=\s*\\?["'][^"'\\]*$/.test(s) || (inClassAttribute && /^[^"'\\]*$/.test(s));
    if (selectorLike(s)) for (const m of s.matchAll(/\.([A-Za-z_][\w-]*)/g)) classes.add(m[1]);
    if (!/^[\s\w-]+$/.test(s) || s.trim().split(/\s+/).some((w) => PROSE.has(w.toLowerCase()))) continue;
    const before = src.slice(Math.max(0, at - 201), at - 1);
    const after = src.slice(at + s.length + 1, at + s.length + 4);
    if (CLASS_API.test(before)
      // a piece of a class list being built: E += " listItem-largeImage", "card " + shape
      || (/^\s/.test(s) && /\+=?\s*$/.test(before)) || (/\s$/.test(s) && /^\s*\+/.test(after))
      // a classnames-style key: {"itemAction listItem-button": x, "listItem-focusscale": y}
      || (/[{,]\s*$/.test(before) && /^\s*:/.test(after) && /[-\s]/.test(s.trim()))) {
      addWords(classes, s);
    }
  }
}

function scanStylesheet(src, classes) {
  const plain = src.replace(/\/\*[\s\S]*?\*\//g, '').replace(/url\([^)]*\)|"[^"]*"|'[^']*'/g, '');
  for (const m of plain.matchAll(/\.([A-Za-z_][\w-]*)/g)) classes.add(m[1]);
}

// files: [{ name, text }]. Returns the joined text (for ids and MUI slot
// lists) and the set of words upstream uses as classes.
function corpusFrom(files) {
  const classes = new Set();
  for (const { name, text } of files) {
    const ext = path.extname(name);
    if (ext === '.css' || ext === '.scss') scanStylesheet(text, classes);
    else if (ext === '.html') addWords(classes, [...text.matchAll(/\bclass\s*=\s*["']([^"']*)/g)].map((m) => m[1]).join(' '));
    else scanScript(text, classes);
  }
  return { text: files.map((f) => f.text).join('\n'), classes };
}

const stringCorpora = new Map();
function asCorpus(corpus) {
  if (typeof corpus !== 'string') return corpus;
  if (!stringCorpora.has(corpus)) stringCorpora.set(corpus, corpusFrom([{ name: 'corpus.js', text: corpus }]));
  return stringCorpora.get(corpus);
}

let corpusCache = null;
function loadCorpus(dir) {
  if (corpusCache && corpusCache.dir === dir) return corpusCache.corpus;
  const files = [];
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
        files.push({ name: entry.name, text: fs.readFileSync(full, 'utf8') });
      }
    }
  }
  corpusCache = { dir, corpus: corpusFrom(files) };
  return corpusCache.corpus;
}

function extractSelectors(cssText) {
  // Read the CSS as the build gates do: comments out, and strings masked, so a
  // brace or "/*" inside a string can't split a rule.
  const { stripComments, maskStrings } = require('../build.js');
  const noComments = maskStrings(stripComments(cssText));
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
  const { text, classes } = asCorpus(corpus);
  const mui = /^(Mui[A-Za-z]+)-([A-Za-z][A-Za-z0-9]*)$/.exec(token);
  if (mui) {
    const listed = muiSlots(text).get(mui[1]);
    if (listed) return listed.has(mui[2]);
    return classes.has(token) || new RegExp(`(?<![A-Za-z])${mui[1]}(?![A-Za-z])`).test(text);
  }
  return classes.has(token);
}

// An id has to appear as an id upstream (an id attribute or property, a
// getElementById call, or a #selector), not just as text: a page can carry
// the same word as a class, which #word would never match.
function idExists(token, corpus) {
  if (ALLOWLIST.has(token)) return true;
  if (token.startsWith('ms-')) return true; // Moonstone-owned hooks
  const { text } = asCorpus(corpus);
  const t = escapeRe(token);
  const end = '(?![-_a-zA-Z0-9])';
  const patterns = [
    `\\bid\\s*[:=]\\s*\\\\?["'\`]${t}${end}`,
    `getElementById\\(\\s*["'\`]${t}${end}`,
    `[\\s"'\`,>{};(]#${t}${end}`,
  ];
  return patterns.some((p) => new RegExp(p).test(text));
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

module.exports = { resolveUpstreamDir, extractSelectors, auditCss, tokenExists, idExists, corpusFrom, jsStrings, ALLOWLIST };
