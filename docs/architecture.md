# Architecture

[Overview](../README.md) · [Design language](./design-language.md) · [Testing](./verification.md)

Moonstone is a Custom CSS theme for **Jellyfin Web 12.2+** and **Jellyfin Media Player**. Thirteen ordered modules in [`src/`](../src) are joined by [`build.js`](../build.js) into one file, [`moonstone.css`](../moonstone.css), with the Inter font embedded so the theme makes no network requests of its own.

## Two shells, one set of tokens

Jellyfin 12.4 draws its UI two ways:

- **Material UI (MUI)** for the app bar of the default layout ("modern" in Jellyfin's terms: library links on wide screens, a menu button and drawer on narrow ones, and a toolbar row on library pages), menus, popovers, some dialogs, newer settings pages and the video player's top bar.
- **Classic views** for cards, item pages, the video player's bottom controls, the guide, readers and most settings pages, plus the `.skinHeader` header and `.mainDrawer` drawer that the TV layout and the "legacy" layouts still use.

Both read from the `--ms-*` tokens in [`01-tokens.css`](../src/01-tokens.css). Classic views use them directly. MUI reads its colours from `--jf-palette-*` variables (Jellyfin's MUI theme uses the `jf` prefix), which Moonstone sets from the same tokens, so an accent preset recolours both shells at once.

```mermaid
flowchart TD
    Tokens["--ms-* tokens<br/>(01-tokens.css)"] --> Bridge["--jf-palette-* bridge<br/>(:root, !important)"]
    Tokens --> Classic["Classic views<br/>.cardBox, item pages, .videoOsdBottom,<br/>guide, TV header and drawer"]
    Bridge --> MUI["MUI components<br/>app bar and drawer, menus,<br/>popovers, dialogs, player top bar"]
    Tokens --> MUI
```

### What Custom CSS can't reach

Jellyfin doesn't load Custom CSS into the admin dashboard or the metadata manager, so they keep Jellyfin's own theme whatever is in Custom CSS. Moonstone has no rules for them. Picking **Dark** as the **Server Dashboard theme** keeps them close to Moonstone's colours.

### Why the bridge uses `!important`

Jellyfin writes its MUI palette as `[data-theme="…"]` rules at runtime, and the stylesheet for the selected display theme sets the same variables. Custom CSS can't count on winning against either by source order, so the bridge variables on `:root` are `!important`. The `--ms-*` tokens are not, so anything added after Moonstone (a preset, or a user's own Custom CSS, which Jellyfin adds after the server's) can change them.

## Behaviour contract

A theme can break Jellyfin, not only restyle it. These rules keep it working:

- **Hidden player controls still finish hiding.** Jellyfin hides the player's bottom controls, the volume and brightness pills, the skip-intro button and Up Next by waiting for an opacity `transitionend` event. Every one of them keeps a real opacity transition. The skip button and Up Next take the first `transitionend` that reaches them, and Up Next hides whatever element sent it, so a button's hover or press transition finishing first would hide the button and leave the card invisible but still covering the corner. Those two fade opacity and nothing else, and nothing inside them transitions. Apart from that, the only `transition: none` in the theme is on `.skip-button.no-transition`, which Jellyfin uses when it wants no animation.
- **Reduced motion shortens instead of removing.** Every transition takes 1ms rather than none, because Jellyfin and the libraries it ships wait for `transitionend` in more places than a theme can list (the photo viewer's slides and the fade-in of the library's card images among them), and a 0s transition never fires it. The backdrop fade-in ends at once for the same reason (Jellyfin waits for its `animationend`), while the SyncPlay status icon, which Jellyfin hides on a timer, holds still on its first frame.
  - The rule can't tell which elements had a transition before, so it gives every element one. With reduced motion on, any style change on any element therefore fires a `transitionend`, and the event bubbles. That is safe as long as every listener either checks the event's target or listens on something whose insides don't change while it waits. In Jellyfin Web 12.4 they all do: the player controls check the target, the now-playing bar listens only while it slides away, and the skip button, Up Next and the volume and brightness pills fade opacity with nothing inside them transitioning.
  - The contract tests list every place Jellyfin Web listens for `transitionend`, with the reason each is safe (run them with `MOONSTONE_UPSTREAM_DIR` set to a built Jellyfin Web). A listener added in a later Jellyfin release fails that test until someone checks it against this rule.
- **Pages stay transparent.** Only the root element and Jellyfin's fixed background layer get the canvas colour. The body and page containers stay transparent, as they are upstream, so the video player and item backdrops (on a `z-index: -1` layer) still show through.
- **Subtitles are never restyled.** Caption font, size, colour, background and position belong to Jellyfin's subtitle settings. The one change is a lift: while the player controls are showing, the subtitle layer moves up by the dock's height (`--ms-subtitle-lift`, which follows `--ms-player-dock-clearance`) so the opaque dock doesn't cover it, and moves back as the controls fade. Jellyfin's own `.videoSubtitles` layer carries an inline `top` when it is anchored to the top, and the lift skips it. Chrome's native cue container has no such signal: a cue's line lives only in script, and Chrome lays cues out against the video box and clips them to it. So in Chromium browsers, captions anchored to the top move out of view while the controls show. [Still subtitles](./presets.md#still-subtitles) documents the two ways out (Subtitle styling: Custom, or the preset's `--ms-subtitle-lift: 0px`).
- **Drawer behaviour is untouched.** Moonstone styles the drawer but doesn't change how it opens, slides or closes. On touch screens the classic drawer also keeps Jellyfin's width (240 to 320px), because its swipe gestures are measured against that width; the narrower 232px McHub drawer is only used without a touch screen.

Each rule has a test (see [Testing](./verification.md)).

## Source modules

| Module | Scope |
| :--- | :--- |
| [`01-tokens.css`](../src/01-tokens.css) | `--ms-*` tokens (palette, type scale, geometry, motion) and the `--jf-palette-*` MUI bridge |
| [`02-canvas.css`](../src/02-canvas.css) | Canvas colour, backdrop veil, selection, caret and scrollbars |
| [`03-typography.css`](../src/03-typography.css) | Inter with Noto Sans fallbacks, font features, weights up to 600, headings, links, `kbd` |
| [`04-shell.css`](../src/04-shell.css) | Header, section tabs, drawer, shared buttons, alphabet picker, multi-select bar, toasts, banners |
| [`05-cards.css`](../src/05-cards.css) | Media cards, placeholders, badges, progress, hover overlay and play button, shelves, lists |
| [`06-item-detail.css`](../src/06-item-detail.css) | Item pages: backdrop, info band, poster frame, chips, action row, overview, fact grid, track selectors, chapters |
| [`07-player-osd.css`](../src/07-player-osd.css) | Video player: top bar and control dock islands, seek bar, volume and brightness pills, skip button, Up Next, stats, subtitle sync, subtitles lifted clear of the dock |
| [`08-dialogs-inputs.css`](../src/08-dialogs-inputs.css) | Dialogs, action sheets, MUI menus and popovers, form fields, checkboxes, radios, switches, sliders, spinners |
| [`09-login.css`](../src/09-login.css) | Sign-in panel and its secondary buttons (Quick Connect, forgot password, change server), the server's login disclaimer, user picker, and the forgot-password and PIN pages |
| [`10-accessibility.css`](../src/10-accessibility.css) | Focus rings, TV sizing, touch targets, reduced motion, forced colours |
| [`11-live-tv.css`](../src/11-live-tv.css) | Guide grid and program tiles, channel cards, Home Live TV shortcuts |
| [`12-music-readers.css`](../src/12-music-readers.css) | Audio dock, now playing, remote control, lyrics, photo slideshow, book, comic and PDF readers, screensaver |
| [`13-modern-shell.css`](../src/13-modern-shell.css) | The default layout's MUI app bar (library links, library toolbar), its drawer, MUI panels in user pages, and the content inset under the app bar |

## Build

`node build.js` reads the modules in order, adds a banner and the embedded font, and writes `moonstone.css`. Before writing, it runs four gates and stops on the first failure:

1. **Syntax:** balanced braces, brackets, parentheses, strings and comments.
2. **Offline:** no active `@import` and no `http(s)://` URLs, so the theme never fetches anything.
3. **Design contract:** no gradients, `backdrop-filter`, text shadows or blur and drop-shadow filters; only the overlay shadow; only 0, 4, 6, 8 and 12px corners (and 50% for circles); font weights of 600 or less; no font size under 12px (9pt, or `0.84rem`/`em`), none in units the gate can't check, and no `font` shorthand.
4. **Selectors** (when `MOONSTONE_UPSTREAM_DIR` points at a Jellyfin Web build or source tree): every class and id Moonstone targets must be used as one upstream, so most renamed or removed classes are caught. A class counts only where Jellyfin uses it as a class (in a stylesheet selector, a `class` attribute, a selector string or a class list handed to the DOM), not where the same word is a JavaScript name or part of a message. Attribute selectors and the structure between elements aren't checked; the browser suites cover the structures Moonstone depends on. CI has no Jellyfin Web build, so this gate runs locally.

`node build.js --check` runs the same steps and fails if the committed `moonstone.css` differs from a fresh build.

The embedded font is Inter's latin subset as a variable `woff2` file ([`assets/fonts/Inter-latin.woff2`](../assets/fonts/Inter-latin.woff2), [SIL Open Font License 1.1](../assets/fonts/LICENSE-Inter.txt)), declared as `"Moonstone Inter"` so it can't clash with an Inter the system already has. Other scripts fall back to Jellyfin's Noto Sans families.
