# Testing & verification

[Overview](../README.md) · [Architecture](./architecture.md) · [Design language](./design-language.md)

Moonstone has three layers of checks: fast static checks that run with plain Node, browser suites that render Jellyfin 12.4 markup in headless Chromium, and a screenshot harness that runs a real, throwaway Jellyfin server. The first two run in GitHub Actions on pushes and pull requests to `main`. The selector gate needs a Jellyfin Web build, so it runs on your machine, not in CI.

## Fast checks

```bash
npm test
```

No dependencies needed. This runs:

1. **`scripts/checkSyntax.js`:** `node --check` on every JavaScript file and `bash -n` on every shell script, the harness included.
2. **`node build.js --check`:** builds `moonstone.css` from [`src/`](../src) in memory, runs the build gates, and fails if the committed file differs from the fresh build. It doesn't write anything: run `npm run build` after changing `src/`.
3. **`scripts/testContract.js`** (22 tests; one needs `MOONSTONE_UPSTREAM_DIR`) and **`scripts/testDocs.js`** (4 tests).

### Design contract

The build refuses to write `moonstone.css` if any rule breaks McHub's design language. The gates read CSS the way a browser does: comments are stripped and strings masked with quotes respected, so a `}` or `/*` inside a string can't hide a rule, and `! important` with a space counts as the flag.

| Gate | Rejects |
| :--- | :--- |
| Syntax | Unbalanced braces, brackets, parentheses, strings or comments, and nested rules (the gates read flat CSS, so a nested rule could hide declarations from them) |
| Offline | Active `@import` rules, any `http(s)://` or `//` reference, in `url()`, `image-set()` or a string, and relative `url()` references, which would load from the page holding the Custom CSS; `data:` URIs are allowed |
| Flat surfaces | `linear-`, `radial-` and `conic-gradient()`, `backdrop-filter`, `text-shadow`, blur and drop-shadow filters |
| Elevation | Any `box-shadow` (or `-webkit-`/`-moz-box-shadow`) other than `none` or the overlay shadow token, and that token set to anything but `none` or McHub's `0 24px 60px -20px rgba(0, 0, 0, 0.9)` |
| Corners | Radii other than 0, 4, 6, 8 and 12px (and 50% for circles) |
| Type | Weights above 600 (or `bold`), including through `var()`; font sizes under 12px, worked out in px with `rem`, `em` and `%` taken against Jellyfin's 14.4px root and `calc()`, `min()`, `max()`, `clamp()` and `var()` evaluated over every value a variable can take (so `calc(20px - var(--gap))` fails if any `--gap` makes it smaller than 12px); `0`, `small`, `x-small` and `smaller`; sizes it can't evaluate, such as `vw`; and the `font` shorthand |
| Selectors | Classes, ids and MUI slot names that don't exist in Jellyfin Web, when `MOONSTONE_UPSTREAM_DIR` is set. An id has to appear as an id upstream (`id="…"`, `getElementById`, `#id`), not just as a word |

### Contract and docs tests

`testContract.js` checks the built file: it matches a fresh build, every module is in the build order, the banner carries the version, Inter is embedded once, the syntax, offline and design gates really reject bad samples (radius tokens included) and accept good ones such as `calc(max(1rem, 16px) * 0.75)`, comment stripping and string masking respect quotes, the selector gate tells ids from classes and counts a word as a class only where Jellyfin uses it as one (not `length` or `forEach`, not a word in a message), every token used is defined and every token defined is used, the MUI bridge is `!important` on Jellyfin's `jf` prefix, McHub's token values are carried verbatim, everything Jellyfin hides on `transitionend` keeps an opacity transition (Up Next and the skip button fade opacity only, and nothing inside them transitions), no rule zeroes a transition, reduced motion shortens transitions and the backdrop fade instead of removing them, the only rules that reach subtitles move them (`transform` and `transition`, nothing that changes how they look), nothing moves the classic drawer and its width is only narrowed without a touch screen, every upstream gradient Moonstone has to flatten is overridden, no selector list mixes `:focus-visible`, `:has()` or a prefixed pseudo-element with selectors that do without it (an engine without the feature would drop the whole list), and every `:hover` rule sits in a media block that tests for a mouse. With `MOONSTONE_UPSTREAM_DIR` set, it also lists every place Jellyfin Web listens for `transitionend`, with the reason the reduced-motion rule is safe for each, and fails on one it doesn't know.

`testDocs.js` checks the documentation: every relative link and heading anchor resolves, install snippets pin the current release, every preset passes the build gates and only sets real tokens, and every accent (the default and each preset) keeps its derived values consistent and meets its contrast targets.

## Browser suites

Install dev dependencies and Chromium once:

```bash
npm ci
npx playwright install chromium
```

| Command | Tests | What it covers |
| :--- | ---: | :--- |
| `npm run test:browser` | 66 | Computed styles on Jellyfin 12.4 markup: canvas and embedded font, the regional Noto Sans family following the UI language as in stock Jellyfin (also with the System font preset), backdrops showing through the veil and a splash screen staying behind sign-in (rendered pixels), the MUI palette bridge beating Jellyfin's runtime theme, an accent preset recolouring both shells, the default layout's app bar (and its 44px links on touch screens), the classic header and drawer (its row padding beating Jellyfin's own `!important` rule, and Jellyfin's width kept on touch screens), media cards and cards in a row sharing one height, played checks in the ok tone and favourite hearts in the bad tone (also in Jellyfin's React list rows and card buttons), with an empty heart until it is a favourite and a fill of its tone behind a row's played check or favourite heart, 18px badges on a list row's thumbnail, titles drawn over the artwork keeping their inset, Live TV channel cards (the play button centred on the logo, and the TV and legacy layouts' footer), McHub's indigo play disc on touch cards and episode rows (More and the hover overlay's buttons staying dark islands), keyboard focus (a menu row's ring inside the row and a button's outside it, and Jellyfin's own focus rules leaving the theme's corners and a clicked card alone), the TV layout's 3px remote-focus rings on cards, buttons, rows, tabs and dialog options (also in an engine without `:focus-visible`), touch targets (44px, 48px on a touch screen, 56px in the TV layout), buttons, hover looks following a mouse (a tap on a touch screen leaves every control at rest, Jellyfin's own hover rules included, while a mouse still gets the hover fills), the item page's Played and Favorite buttons keeping their state under the mouse and with focus (and their icons showing it without `:has()`), its action glyphs filling half the button on the desktop and in the TV layout, its chips in one filled style and its fact grid giving no cell to an empty wrapper, the library toolbar (Shuffle as square as Filter, Sort and View in the default layout, and the TV and legacy toolbar), the now-playing play button and the audio dock's full-width progress line (the track and the progress only), fields and multi-line fields, select chevrons in the desktop and TV layouts and the same chevron on MUI selects, dialogs, context menu rows (inside the sheet, Delete in the bad tone also when focused or hovered, a ring on the focused row, 44px on touch), player menus opening above the dock (lined up with its edge on a phone, right to left too, and left alone on a hidden player page, full screen, or from the SyncPlay or Play On button), menus anchored to a button leaving the page undimmed, chapter marks, the player header and dock (play/pause a bare glyph like its neighbours, both times inset alike, and the SyncPlay and Cast buttons behind a hairline in the top bar), subtitles lifted clear of the dock without being restyled (and not lifted from a hidden player page or when they sit at the top), episode cards with uncropped 16:9 stills and their play button (and, on a phone, the play button and played badge apart in opposite corners, mirrored right to left; an engine without `aspect-ratio` keeps Jellyfin's 3:2 box), help-text links and series and season links keeping their heading's colour and weight, the sign-in panel and user picker (and, in the TV layout, one panel width for every step), the alphabet rail (24px-wide letters on a touch phone), the filter panel floating below its button and its rows, lyrics, the guide's airing program and focus (its start bar 2px inside the tile's visible edge and on one line in every row, all four corners rounded, measured in rendered pixels, and, for a program that began before the guide's visible start, its title ending inside the tile, with and without reduced motion), the phone guide's narrower channel column, the playing track's equaliser on an indigo tint, no gradient, blur or text shadow anywhere, the player still firing `transitionend` with and without reduced motion, Up Next hiding itself and not its Hide button after a held click (Jellyfin hides the target of the first `transitionend`), reduced motion shortening every transition to 1ms, ending the backdrop fade at once and holding the SyncPlay icon still, selects and rows never zooming on focus, and borders, selection marks (the guide's airing bar, the tab indicator and the playing track's bar too) and the browser's own select arrow in forced-colours mode. With `MOONSTONE_UPSTREAM_DIR` set to a built Jellyfin Web, every page also loads the stylesheets Jellyfin always loads (the ones `index.html` links, and the base and dark display themes), and the theme moves into the body, where Jellyfin 12.4 puts Custom CSS |
| `npm run test:xbox-nav` | 13 | The controller companion, with the built `moonstone.css` loaded: popover focus in the TV layout, MUI menu items, the menus and drawer MUI keeps mounted while closed (entered when they open, focus handed back to whichever control opened them), Back/B dismissal (including popovers that animate closed, and leaving Back and Escape to a classic Jellyfin dialog opened over a popover), Escape reaching controls inside a popover first, arrow-key focus in the desktop filter, sort and view popovers, and legacy filter dialogs. It also tests the apt hook helper: install, self-heal after an upgrade, clean removal, the same edit with `perl`, `python3` or `node`, refusing (without writing anything) a source, folder, `index.html` or installed script that someone other than root or the user running it could change, that sits behind a folder or link they could change (also where a trusted link leads through such a folder), or that is a link itself (also when named with a trailing slash, or when it leads nowhere), following links and chains of links nobody else can change (with `..` on the way), leaving an existing backup folder's mode alone, creating 0755 folders whatever the umask, never loading Python modules from the folder it was started in or code named by its environment (`PERL5OPT`, `PERL5LIB`, `NODE_OPTIONS`, `PYTHONPATH`), and removing a linked script without following it |

`npm run test:all` runs everything above. Set `MOONSTONE_CHROMIUM_PATH` to use a Chromium binary you already have, and `MOONSTONE_UPSTREAM_DIR=/usr/share/jellyfin/web` to run the browser suite against Jellyfin's real stylesheets as well as the stand-ins.

## Selector audit

To list every Moonstone class that doesn't exist in a Jellyfin Web build or source tree:

```bash
MOONSTONE_UPSTREAM_DIR=/usr/share/jellyfin/web npm run audit:selectors
```

The same check runs as a build gate whenever `MOONSTONE_UPSTREAM_DIR` is set. A class passes only where Jellyfin uses it as a class: in a stylesheet selector, in a `class` attribute, in a selector string such as `querySelectorAll('.paging')`, or in a class list handed to the DOM (`classList.add('hide')`, `className`, a string added to a class list, a classnames-style object key). The same word as a JavaScript name (`length`, `forEach`) or in a message doesn't count. An id has to appear as an id. In a built web directory the gate also checks MUI class names against each component's list of slots, so `.MuiButton-root` passes and `.MuiButton-foo` fails. It skips Jellyfin's translation files, which mention class-like words.

The gate checks names, not structure: attribute selectors such as `[data-type=TvChannel]` and the relationships between elements aren't checked against Jellyfin's markup. The browser suites cover the structures Moonstone depends on, with markup written to match Jellyfin 12.4, and their real-stylesheet mode loads the stylesheets every page loads, not those of a single route such as the video player's. Before a release, run the gate and the browser suite with `MOONSTONE_UPSTREAM_DIR` against the Jellyfin Web version you target; CI can't, because it has no Jellyfin Web build.

## Screenshot harness

[`tools/harness`](../tools/harness) starts a disposable Jellyfin server bound to `127.0.0.1`, fills it with a generated library (made-up titles, generated artwork and short generated clips, plus a Live TV tuner and guide), and captures the real web client in known states: home, libraries, item pages, the video player, music, Live TV, dialogs, settings, the dashboard and sign-in. It can capture the same states with and without Moonstone at desktop, mobile, tablet and TV sizes, and it cleans up playback state after each capture.

The harness needs a Debian or Ubuntu `jellyfin` package install (server, web client and `jellyfin-ffmpeg`), and never touches the system service or its data. The screenshots in the [gallery](./gallery.md) come from it.

## Limits

The browser suites render Jellyfin's markup in emulated viewports, and the harness drives a real server in headless Chromium. Neither runs on physical TVs, phones or Jellyfin Media Player, so if something looks wrong on your hardware, please [open an issue](https://github.com/McEveritts/Moonstone/issues).
