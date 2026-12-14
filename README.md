<div align="center">
  <img src="assets/logo/moonstone-mark.svg" alt="Moonstone logo" width="64" />
  <h1>Moonstone</h1>
  <p>Flat slate Custom CSS theme for Jellyfin Web 12.2+ and Jellyfin Media Player, in the McHub v0.2.0 design language.</p>

  [![Build and verification](https://github.com/McEveritts/Moonstone/actions/workflows/ci.yml/badge.svg)](https://github.com/McEveritts/Moonstone/actions/workflows/ci.yml)
  [![License: MIT](https://img.shields.io/badge/License-MIT-5856eb)](./LICENSE)

  **[Install](#install) · [Design](#design) · [Playback](#playback) · [Presets](./docs/presets.md) · [Gallery](./docs/gallery.md)**
</div>

[![Moonstone home screen](./docs/images/home-preview.png)](./docs/screenshots/home-desktop.png)

## Install

Paste this at the top of **Dashboard → Branding → Custom CSS** (under General on some versions), above any other CSS rules:

```css
@import url("https://cdn.jsdelivr.net/gh/McEveritts/Moonstone@v0.1.0/moonstone.css");
```

Save and reload (hard refresh with **Ctrl + F5** or **Cmd + Shift + R** if the old theme sticks). Then set **Settings → Display → Theme** to **Dark**, the theme Moonstone is drawn over.

If you'd rather not use a CDN, open [`moonstone.css`](./moonstone.css), click **Raw**, and paste the whole file. It carries its own font and makes no other network requests. To follow changes between releases, replace `@v0.1.0` with `@main`.

More install options, updates and troubleshooting: [Getting started](./docs/getting-started.md#install-the-theme).

## Design

Moonstone follows McHub v0.2.0 (AetherFlow UI v2): a flat near-black canvas, surfaces that step lighter instead of casting shadows, hairline borders, one indigo accent and Inter type. No gradients, blur, glow or text shadows, and the build fails if any creep in.

| Item page | TV guide | Sign-in |
| :---: | :---: | :---: |
| [![Item page](./docs/images/movie-detail-preview.png)](./docs/screenshots/movie-detail-desktop.png) | [![TV guide](./docs/images/livetv-guide-preview.png)](./docs/screenshots/livetv-guide-desktop.png) | [![Sign-in](./docs/images/login-manual-preview.png)](./docs/screenshots/login-manual-desktop.png) |

The same tokens drive Jellyfin's classic views and its Material UI parts (the app bar, menus and popovers), so both match. How McHub's components map onto Jellyfin: [Design language](./docs/design-language.md).

## Playback

The player controls are two flat islands floating inside the frame: the title bar at the top and the control dock along the bottom. The volume pill, skip-intro button and Up Next use the same surface. Subtitles keep the look you set in Jellyfin and move up above the dock while the controls are showing. If you place subtitles at the top of the screen and watch in Chrome or another Chromium browser, read [Still subtitles](docs/presets.md#still-subtitles) first: with Jellyfin's default subtitle styling, top captions are hidden there while the controls show.

[![Moonstone video player controls](./docs/images/video-osd-preview.png)](./docs/screenshots/video-osd-desktop.png)

## Customization

Add a snippet from [Presets](./docs/presets.md) after the `@import`:

| Option | What it does |
| :--- | :--- |
| **Accent colours** | Swaps indigo for Emerald, Sky or Violet (or your own colour) across both shells. Each preset is contrast-checked. |
| **System font** | Uses Jellyfin's Noto Sans and your platform's UI font instead of the embedded Inter. |
| **Single-colour sidebar icons** | Turns off McHub's per-destination icon colours. |
| **Backdrop strength** | Shows more of the item artwork behind pages when backdrops are on, or your server's splash screen behind sign-in. |
| **Still subtitles** | Stops subtitles moving up above the player controls. For people who place them at the top of the screen in a Chromium browser and don't want to switch **Subtitle styling** to Custom. |
| **Controller companion** | Optional script ([setup](./docs/getting-started.md#optional-controller-and-keyboard-companion)) for keyboard, remote and Xbox controller focus in MUI popovers, menus and the drawer, and Back/B to close them. |

Reduced motion and high contrast follow your operating system settings.

Many of Moonstone's rules need `!important` to beat Jellyfin's own, so CSS of your own needs it too, as in the presets.

## Compatibility

Built for Jellyfin Web 12.2+ (tested on 12.4.0) and clients that load server Custom CSS, including Jellyfin Media Player, which this release wasn't checked on (see [Limits](docs/verification.md#limits)). Covers the default layout on desktop, tablet and phone, plus the TV and legacy layouts. Jellyfin doesn't load Custom CSS into the admin dashboard, so it keeps Jellyfin's own theme. Standalone native mobile and TV apps that don't use Jellyfin Web don't load Custom CSS either.

Chrome and Edge 105+, Safari 15.4+, Firefox 121+ and apps built on those engines get everything. Older engines keep the theme and miss only some touches:

- **Before `:has()`** (Chrome and Edge 105, Firefox 121): the subtitle lift and player menus opening above the dock, menus that open from a button leaving the page undimmed, the 50% veil over item-page artwork, the green and red fills of the item page's Played and Favorite buttons and of the default layout's list-row checks and hearts (their icons keep the colours, and the empty heart still marks a non-favourite), hiding empty fact cells and fact grids, neutral icon placeholders, keyboard focus on dialog radio rows outside the TV layout, the sign-in page's backdrop veil, header hairline and empty disclaimer, the playing track in the queue, the footer's fill while something plays, extra room beside the phone alphabet rail, the text of Live TV channel cards in the TV and legacy layouts, and the Home Live TV shortcut row.
- **Before `:focus-visible`** (Chrome and Edge 86, Safari 15.4): keyboard focus rings outside the TV layout. The TV layout's remote-focus rings don't need it.
- **Before `aspect-ratio` and logical corner radii** (Chrome and Edge 88 and 89 respectively): episode stills keep Jellyfin's 3:2 crop, and some selection bars and button groups have square corners.

Apps built on Qt 5.15 (Chromium 87) miss the first and last groups. Engines older than Chromium 87, as on some smart TVs, also lack logical margins and insets, so some spacing differs there; Moonstone hasn't been tested on them. One more touch needs scroll-driven animations (Chrome or Edge 115+, Safari 26+): in the TV guide, the title of a program that began before the visible start ends in an ellipsis inside its tile. Elsewhere it is clipped at the tile's end, as in stock Jellyfin.

When video plays in a native player, as in Jellyfin Media Player (mpv), the player draws the subtitles, so Moonstone can't move them. The same goes for styled ASS/SSA subtitles and picture-based PGS and VobSub subtitles (common in anime and disc rips): Jellyfin draws them on a canvas that also holds signs at the top of the screen, so Moonstone leaves it where it is. In both cases, captions near the bottom can sit behind the control dock while it shows.

In Chrome and other Chromium browsers, Jellyfin's default subtitle styling uses the browser's native captions, and Moonstone can't tell where those are placed. Captions you put at the top of the screen (**Vertical position** 0 or above) are hidden while the player controls show. Set **Subtitle styling** to Custom, or add the [Still subtitles](docs/presets.md#still-subtitles) preset.

[Obsidian](https://github.com/McEveritts/Obsidian) is Moonstone's glass-style sibling and shares its controller companion. Use one theme at a time.

## Docs

[Getting started](./docs/getting-started.md) · [Gallery](./docs/gallery.md) · [Presets](./docs/presets.md) · [Design language](./docs/design-language.md) · [Architecture](./docs/architecture.md) · [Testing](./docs/verification.md) · [Changelog](./CHANGELOG.md) · [Issues](https://github.com/McEveritts/Moonstone/issues)

<details>
<summary><b>Development</b></summary>

Edit the modules in [`src/`](./src), then rebuild `moonstone.css` and run the fast checks:

```bash
npm run build && npm test
```

The browser suites need dev dependencies and Chromium (`npm ci && npx playwright install chromium`):

```bash
npm run test:browser
npm run test:xbox-nav
```

See [Testing](./docs/verification.md) for every gate and suite, including the screenshot harness.

</details>

[MIT License](./LICENSE). Inter is © The Inter Project Authors, under the [SIL Open Font License 1.1](./assets/fonts/LICENSE-Inter.txt).
