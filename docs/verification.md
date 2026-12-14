# Testing & verification

[Overview](../README.md) · [Architecture](./architecture.md) · [Design language](./design-language.md)

Moonstone has three layers of checks: fast static checks that run with plain Node, browser suites that render Jellyfin 12.4 markup in headless Chromium, and a screenshot harness that runs a real, throwaway Jellyfin server. The first two run in GitHub Actions on pushes and pull requests to `main`.

## Fast checks

```bash
npm test
```

No dependencies needed. This runs:

1. **`scripts/checkSyntax.js`:** `node --check` on every JavaScript file and `bash -n` on every shell script, the harness included.
2. **`build.js`:** rebuilds `moonstone.css` from [`src/`](../src) and runs the build gates.
3. **`scripts/testContract.js`** (13 tests) and **`scripts/testDocs.js`** (4 tests).

### Design contract

The build refuses to write `moonstone.css` if any rule breaks McHub's design language:

| Gate | Rejects |
| :--- | :--- |
| Syntax | Unbalanced braces, brackets, parentheses, strings or comments |
| Offline | Active `@import` rules and `http(s)://` URLs |
| Flat surfaces | `linear-`, `radial-` and `conic-gradient()`, `backdrop-filter`, `text-shadow`, blur and drop-shadow filters |
| Elevation | Any `box-shadow` other than `none` or the overlay shadow token |
| Corners | Radii other than 0, 4, 6, 8 and 12px (and 50% for circles) |
| Type | Weights above 600 (or `bold`), and font sizes under 12px or `0.84rem` |
| Selectors | Classes that don't exist in Jellyfin Web, when `MOONSTONE_UPSTREAM_DIR` is set |

### Contract and docs tests

`testContract.js` checks the built file: it matches a fresh build, every module is in the build order, the banner carries the version, Inter is embedded once, the gates really reject bad samples, every token used is defined and every token defined is used, the MUI bridge is `!important` on Jellyfin's `jf` prefix, McHub's token values are carried verbatim, everything Jellyfin hides on `transitionend` keeps an opacity transition, reduced motion shortens transitions instead of removing them, the only rules that reach subtitles move them (`transform` and `transition`, nothing that changes how they look), and every upstream gradient Moonstone has to flatten is overridden.

`testDocs.js` checks the documentation: every relative link and heading anchor resolves, install snippets pin the current release, every preset passes the build gates and only sets real tokens, and every accent (the default and each preset) keeps its derived values consistent and meets its contrast targets.

## Browser suites

Install dev dependencies and Chromium once:

```bash
npm ci
npx playwright install chromium
```

| Command | Tests | What it covers |
| :--- | ---: | :--- |
| `npm run test:browser` | 20 | Computed styles on Jellyfin 12.4 markup: canvas and embedded font, backdrops showing through the veil (rendered pixels), the MUI palette bridge beating Jellyfin's runtime theme, an accent preset recolouring both shells, the default layout's app bar, the classic header and drawer, media cards, keyboard focus, buttons, the now-playing play button, fields, select chevrons in the desktop and TV layouts, dialogs, the player header and dock, subtitles lifted clear of the dock without being restyled, the sign-in panel, no gradient, blur or text shadow anywhere, and the player still firing `transitionend` with and without reduced motion |
| `npm run test:xbox-nav` | 7 | The controller companion: popover focus in the TV layout, MUI menu items, Back/B dismissal, arrow-key focus in desktop popovers, legacy filter dialogs, and the apt hook helper (install, self-heal after an upgrade, clean removal) |

`npm run test:all` runs everything above. Set `MOONSTONE_CHROMIUM_PATH` to use a Chromium binary you already have.

## Selector audit

To list every Moonstone class that doesn't exist in a Jellyfin Web build or source tree:

```bash
MOONSTONE_UPSTREAM_DIR=/usr/share/jellyfin/web npm run audit:selectors
```

The same check runs as a build gate whenever `MOONSTONE_UPSTREAM_DIR` is set.

## Screenshot harness

[`tools/harness`](../tools/harness) starts a disposable Jellyfin server bound to `127.0.0.1`, fills it with a generated library (made-up titles, generated artwork and short generated clips, plus a Live TV tuner and guide), and captures the real web client in known states: home, libraries, item pages, the video player, music, Live TV, dialogs, settings, the dashboard and sign-in. It can capture the same states with and without Moonstone at desktop, mobile, tablet and TV sizes, and it cleans up playback state after each capture.

The harness needs a Debian or Ubuntu `jellyfin` package install (server, web client and `jellyfin-ffmpeg`), and never touches the system service or its data. The screenshots in the [gallery](./gallery.md) come from it.

## Limits

The browser suites render Jellyfin's markup in emulated viewports, and the harness drives a real server in headless Chromium. Neither runs on physical TVs, phones or Jellyfin Media Player, so if something looks wrong on your hardware, please [open an issue](https://github.com/McEveritts/Moonstone/issues).
