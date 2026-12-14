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
3. **`scripts/testContract.js`** (15 tests) and **`scripts/testDocs.js`** (4 tests).

### Design contract

The build refuses to write `moonstone.css` if any rule breaks McHub's design language:

| Gate | Rejects |
| :--- | :--- |
| Syntax | Unbalanced braces, brackets, parentheses, strings or comments |
| Offline | Active `@import` rules and `http(s)://` URLs |
| Flat surfaces | `linear-`, `radial-` and `conic-gradient()`, `backdrop-filter`, `text-shadow`, blur and drop-shadow filters |
| Elevation | Any `box-shadow` other than `none` or the overlay shadow token |
| Corners | Radii other than 0, 4, 6, 8 and 12px (and 50% for circles) |
| Type | Weights above 600 (or `bold`); font sizes under 12px, 9pt or `0.84rem`/`em`; sizes in units it can't check, such as `vw`; and the `font` shorthand |
| Selectors | Classes, ids and MUI slot names that don't exist in Jellyfin Web, when `MOONSTONE_UPSTREAM_DIR` is set |

### Contract and docs tests

`testContract.js` checks the built file: it matches a fresh build, every module is in the build order, the banner carries the version, Inter is embedded once, the syntax and design gates really reject bad samples, every token used is defined and every token defined is used, the MUI bridge is `!important` on Jellyfin's `jf` prefix, McHub's token values are carried verbatim, everything Jellyfin hides on `transitionend` keeps an opacity transition, reduced motion shortens transitions instead of removing them, the only rules that reach subtitles move them (`transform` and `transition`, nothing that changes how they look), nothing moves the classic drawer and its width is only narrowed without a touch screen, and every upstream gradient Moonstone has to flatten is overridden.

`testDocs.js` checks the documentation: every relative link and heading anchor resolves, install snippets pin the current release, every preset passes the build gates and only sets real tokens, and every accent (the default and each preset) keeps its derived values consistent and meets its contrast targets.

## Browser suites

Install dev dependencies and Chromium once:

```bash
npm ci
npx playwright install chromium
```

| Command | Tests | What it covers |
| :--- | ---: | :--- |
| `npm run test:browser` | 34 | Computed styles on Jellyfin 12.4 markup: canvas and embedded font, backdrops showing through the veil (rendered pixels), the MUI palette bridge beating Jellyfin's runtime theme, an accent preset recolouring both shells, the default layout's app bar, the classic header and drawer (which keeps Jellyfin's width on touch screens), media cards and cards in a row sharing one height, keyboard focus, buttons, the now-playing play button, fields, select chevrons in the desktop and TV layouts, dialogs, context menu rows (inside the sheet, Delete in the bad tone, a ring on the focused row, 44px on touch), player menus opening above the dock (and left alone on a hidden player page or full screen), chapter marks, the player header and dock, subtitles lifted clear of the dock without being restyled (and not lifted from a hidden player page or when they sit at the top), episode cards and their play button, help-text and series links, the sign-in panel and user picker, the phone alphabet rail, filter menu rows, lyrics, the guide's airing program and focus, no gradient, blur or text shadow anywhere, the player still firing `transitionend` with and without reduced motion, reduced motion shortening every transition to 1ms, and borders and selection marks in forced-colours mode |
| `npm run test:xbox-nav` | 10 | The controller companion: popover focus in the TV layout, MUI menu items, Back/B dismissal (including popovers that animate closed), Escape reaching controls inside a popover first, arrow-key focus in the desktop filter, sort and view popovers, and legacy filter dialogs. It also tests the apt hook helper: install, self-heal after an upgrade, clean removal, the same edit with `perl`, `python3` or `node`, and refusing (without writing anything) a source or folder that a non-root user could change |

`npm run test:all` runs everything above. Set `MOONSTONE_CHROMIUM_PATH` to use a Chromium binary you already have.

## Selector audit

To list every Moonstone class that doesn't exist in a Jellyfin Web build or source tree:

```bash
MOONSTONE_UPSTREAM_DIR=/usr/share/jellyfin/web npm run audit:selectors
```

The same check runs as a build gate whenever `MOONSTONE_UPSTREAM_DIR` is set. In a built web directory it also checks MUI class names against each component's list of slots, so `.MuiButton-root` passes and `.MuiButton-foo` fails. It skips Jellyfin's translation files, which mention class-like words.

## Screenshot harness

[`tools/harness`](../tools/harness) starts a disposable Jellyfin server bound to `127.0.0.1`, fills it with a generated library (made-up titles, generated artwork and short generated clips, plus a Live TV tuner and guide), and captures the real web client in known states: home, libraries, item pages, the video player, music, Live TV, dialogs, settings, the dashboard and sign-in. It can capture the same states with and without Moonstone at desktop, mobile, tablet and TV sizes, and it cleans up playback state after each capture.

The harness needs a Debian or Ubuntu `jellyfin` package install (server, web client and `jellyfin-ffmpeg`), and never touches the system service or its data. The screenshots in the [gallery](./gallery.md) come from it.

## Limits

The browser suites render Jellyfin's markup in emulated viewports, and the harness drives a real server in headless Chromium. Neither runs on physical TVs, phones or Jellyfin Media Player, so if something looks wrong on your hardware, please [open an issue](https://github.com/McEveritts/Moonstone/issues).
