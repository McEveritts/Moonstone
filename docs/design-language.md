# Design language

[Overview](../README.md) · [Architecture](./architecture.md) · [Presets](./presets.md)

Moonstone brings Jellyfin into the McHub v0.2.0 design language (AetherFlow UI v2, "Softened A"). The values on this page come from McHub v0.2.0's dark token set, and the build rejects any stylesheet that breaks the rules below (see [Testing](./verification.md#design-contract)).

## Principles

1. **Flat, fill-first depth.** Panels sit on a near-black canvas and get lighter one fill step at a time. Hairline borders separate them. Nothing glows, blurs or fades into a gradient.
2. **One accent.** Indigo marks what's selected, focused, playing or primary. Everything else is slate.
3. **One shadow, for overlays only.** Menus, dialogs and the player islands float above the page. Cards and buttons don't cast shadows.
4. **Quiet type.** Inter with McHub's alternate digits and letterforms (`cv11`, `ss01`), weights from 400 to 600, and no text shadows.
5. **Small, consistent corners.** 4px for chips, 6px for controls, 8px for menus and player islands, 12px for cards and dialogs.

## Palette

| Role | Token | Value |
| :--- | :--- | :--- |
| Canvas (page and chrome) | `--ms-canvas` | `#07090e` |
| Sunken (fields, tracks) | `--ms-surface-sunken` | `#090c13` |
| Surface 1 (cards, panels) | `--ms-surface-1` | `#0c1018` |
| Surface 2 (buttons, chips) | `--ms-surface-2` | `#121826` |
| Surface 3 (hover on surface 2) | `--ms-surface-3` | `#182032` |
| Overlay (menus, dialogs) | `--ms-surface-overlay` | `#111624` |
| Hairlines | `--ms-border-subtle` / `--ms-border-default` / `--ms-border-strong` | `#161d2b` / `#1f2839` / `#465775` |
| Field outline (3:1 on the canvas) | `--ms-border-control` | `#5f7191` |
| Text | `--ms-fg-primary` / `--ms-fg-body` / `--ms-fg-secondary` / `--ms-fg-muted` / `--ms-fg-faint` | `#f1f5f9` / `#d5dbe5` / `#cbd5e1` / `#a2b1c6` / `#8d9db3` |
| Accent (text, indicators) | `--ms-accent` | `#818cf8` |
| Accent fill (white text on it) | `--ms-accent-strong` | `#5856eb` |
| Focus ring | `--ms-focus` | `#a5b4fc` |
| Status (played; warnings; favourites and Delete) | `--ms-ok` / `--ms-warn` / `--ms-bad` | `#34d399` / `#fbbf24` / `#fb7185` |
| Player islands | `--ms-player-scrim` / `--ms-player-surface` / `--ms-player-track` | `rgba(12, 16, 24, 0.94)` / `#182032` (`--ms-surface-3`) / `#1f2839` (`--ms-border-default`) |
| Overlay shadow | `--ms-shadow-popover` | `0 24px 60px -20px rgba(0, 0, 0, 0.9)` |

## Type scale

Jellyfin sets the root font size to 93% on desktop, 90% on mobile and 125% in the TV layout. Moonstone's sizes are in `rem`, so they land on McHub's pixel sizes on desktop and grow with the 10-foot layout. The smallest step never drops below 12px, and the build fails if any rule goes under that.

| Token | Size | Desktop | Mobile | TV | Used for |
| :--- | :--- | ---: | ---: | ---: | :--- |
| `--ms-text-xs` | `0.84rem` | 12.5px | 12.1px | 16.8px | Meta lines, chips, sidebar headings |
| `--ms-text-sm` | `0.9rem` | 13.4px | 13.0px | 18px | Buttons, sidebar rows, card titles |
| `--ms-text-base` | `1rem` | 14.9px | 14.4px | 20px | Overviews, form fields, page title |
| `--ms-text-md` | `1.075rem` | 16px | 15.5px | 21.5px | Section and dialog titles, `h3` |
| `--ms-text-lg` | `1.275rem` | 19px | 18.4px | 25.5px | Sign-in title, `h2` |
| `--ms-text-xl` | `1.68rem` | 25px | 24.2px | 33.6px | Item titles, `h1`, synced lyrics |

## Components

How McHub's components map onto Jellyfin 12.4. The modules are in [`src/`](../src).

| McHub v0.2.0 | Jellyfin 12.4 | Module |
| :--- | :--- | :--- |
| App header: canvas chrome, bottom hairline, quiet nav, selected item in accent-soft | Default layout: `.MuiAppBar-root` library links, toolbar and icons. TV and legacy layouts: `.skinHeader`, `.pageTitle`, header buttons | `13-modern-shell`, `04-shell` |
| Sidebar rows: 40px (48px on touch screens), 26px inset, 3px indigo selection bar | `.MuiDrawer-paper` list items (narrow screens); `.mainDrawer .navMenuOption` (TV and legacy layouts) | `13-modern-shell`, `04-shell` |
| Underline tabs | `.emby-tab-button`, guide date tabs | `04-shell`, `11-live-tv` |
| Buttons: 40px inline and form buttons (`--ms-control-height` 36px inside the 48px app bar, `--ms-touch-target` on touch and item icon discs), surface 2 at rest (surface 3 + hairline inside overlays), indigo primary, red "bad" tone | `.raised`, `.emby-button`, `.button-submit`, `.button-delete`, `.MuiButton-root` | `04-shell`, `08-dialogs-inputs`, `13-modern-shell` |
| Media card: surface 1, hairline, 12px corners, flush artwork, 8px badge inset (concentric with 4px badges), indigo play disc | `.cardBox`, `.visualCardBox`, card text, badges, progress, `.cardOverlayFab-primary`, `.itemSelectionPanel` and Play in `.cardOverlayButton-br` | `05-cards`, `04-shell` |
| Episode card: surface 1, hairline, 12px corners, indigo play disc on the still | `.vertical-list > .listItem-largeImage` (season pages and other large-image lists) | `05-cards` |
| Title page: info band, uniform 24px chips, square Play and quiet actions | `.detailRibbon`, `.mediaInfoText`, `.mainDetailButtons`, `.itemDetailsGroup` | `06-item-detail` |
| Player: flat islands 16px inside the frame (8px on phones), concentric 6px icon buttons and flush 4px in-track chapter notches (6px active) | `.videoOsd-appBar`, `.osdHeader .headerTop`, `.videoOsdBottom .osdControls`, `.iconOsd`, `.skip-button`, `.upNextContainer`, `.sliderMarker` | `07-player-osd` |
| Menus and dialogs: overlay surface, hairline, one shadow; 12px dialogs over a flat canvas scrim, 8px menus that leave the desktop page undimmed | `.dialog`, `.actionSheet`, `.MuiPaper-root` popovers, menus and dialogs. In the player, menus open above the dock | `08-dialogs-inputs`, `07-player-osd` |
| Fields: sunken fill, `#5f7191` outline, single-ring indigo focus, unified 18px checkboxes | `.emby-input`, `.emby-select-withcolor`, `.emby-textarea`, `.checkboxOutline`, MUI inputs & checkboxes | `08-dialogs-inputs` |
| Chips and segmented toggles | `.MuiChip-root`, `.MuiToggleButton-root` | `08-dialogs-inputs` |
| Callout: 2px accent rule on a soft fill | `.infoBanner`, `.MuiAlert-root` | `04-shell`, `08-dialogs-inputs` |
| Sign-in panel: 420px (one wider panel in the TV layout), 2px accent top rule | `#loginPage .manualLoginForm`, `.visualLoginForm` (user picker), `.readOnlyContent` | `09-login` |
| Program guide: quiet tiles, airing program in accent with an indigo hairline and 3px start bar | `.tvguide .programCell` | `11-live-tv` |
| Status toggles: played in the ok tone, favourites in the bad tone; an empty heart until it is a favourite, and a fill of the tone behind a row's played check or favourite heart | `.listItemButton`, `.btnPlaystate`, `.btnUserRating`, `[is=emby-ratingbutton]`, MUI check and heart icons | `04-shell`, `06-item-detail` |
| Focus: a `#a5b4fc` ring, 3px in the TV layout, without zoom | Cards, buttons, rows, tabs, dialog options, fields | `10-accessibility`, `05-cards`, `08-dialogs-inputs` |
| Audio dock | `.nowPlayingBar`, lyrics, readers, slideshow | `12-music-readers` |
| Panels | `.MuiCard-root` and MUI `.MuiPaper-root` panels in user pages | `13-modern-shell` |

## Where Moonstone differs from McHub

- **Navigation stays where Jellyfin puts it.** McHub docks a sidebar on wide screens. Jellyfin 12.4's default layout puts library links in the app bar instead, and its drawers are positioned by script. Moonstone gives the app bar McHub's header treatment and the drawers McHub's sidebar rows, and leaves layout and behaviour alone.
- **Phone player islands sit closer to the edge.** McHub floats the player's islands 16px inside the frame. On phones Moonstone uses 8px, so the control dock keeps every button on one row down to 360px wide.
- **Every poster can carry a play disc.** McHub shows its indigo play disc on Continue Watching cards. On touch screens Jellyfin puts a play button on every poster and on episode stills; Moonstone draws each one as the same indigo disc, so Play always looks the same.
- **The TV sign-in panel is wider.** McHub's sign-in panel is 420px. In Jellyfin's 10-foot TV layout every sign-in step is one 32em panel (about 640px), so avatars and fields read from the sofa and the panel keeps its width from step to step.
- **Focus rings are wider in the TV layout.** McHub's focus ring is 2px. Seen from across a room, Moonstone draws it 3px wide in the TV layout, and it replaces Jellyfin's zoom on focused cards, selects and rows rather than adding to it.
- **Sizes follow Jellyfin's root.** McHub uses fixed pixel sizes. Moonstone uses `rem` so Jellyfin's TV layout and browser zoom still scale text.
- **Backdrops are veiled, not removed.** Jellyfin can show item artwork behind pages. Moonstone keeps the setting working and lays a 90% canvas veil over the artwork so pages stay flat and readable. See [Backdrop strength](./presets.md#backdrop-strength). On wide screens the band above an item's info ribbon shows the item's artwork under a lighter 50% veil, like McHub's title hero, and everything from the ribbon down stays opaque.
- **Subtitle appearance is untouched.** Font, size, colour and position belong to Jellyfin's subtitle settings, so Moonstone never restyles captions. Because McHub's control dock is opaque where Jellyfin's fades out, subtitles move up above the dock while the player controls are showing and slide back when they hide. For captions at the bottom of the screen, that works with Jellyfin's default subtitle styling in every browser. Some captions stay in place: Firefox's with **Subtitle styling** set to Native, captions drawn by a native player such as mpv in Jellyfin Media Player, and styled ASS/SSA and picture-based PGS and VobSub subtitles, which Jellyfin draws on a canvas that also holds signs at the top of the screen. Subtitles that Jellyfin's own layer anchors to the top of the screen stay put too. Chrome's native captions give CSS no way to tell top from bottom, so in Chrome and other Chromium browsers, captions placed at the top are hidden while the controls show. The fix is **Subtitle styling: Custom** or the [Still subtitles](./presets.md#still-subtitles) preset.
- **The admin dashboard keeps Jellyfin's theme.** Jellyfin doesn't load Custom CSS into the dashboard or the metadata manager.
