# Changelog

All notable changes to Moonstone are listed here. Moonstone follows [Semantic Versioning](https://semver.org/): a minor version can change how things look, and a major version can drop support for a Jellyfin release or rename tokens that presets rely on.

## [0.1.0] - 2026-12-14

First release: a Custom CSS theme for Jellyfin Web 12.2+ (tested on 12.4.0) and Jellyfin Media Player in the McHub v0.2.0 design language.

### Added

- **McHub v0.2.0 look.** Flat `#07090e` canvas with surfaces that step lighter, hairline borders, one indigo accent, 4/6/8/12px corners, a single shadow for overlays, and no gradients, blur, glow or text shadows.
- **Inter, embedded.** The latin subset of Inter is built into `moonstone.css` as "Moonstone Inter", with Jellyfin's Noto Sans families as fallbacks. A `rem` type scale matches McHub's sizes on desktop and grows with the TV layout. Nothing is smaller than 12px.
- **Shell.** In Jellyfin 12.4's default layout, the MUI app bar becomes McHub's header: canvas chrome, a bottom hairline, quiet library links and icons, and the current library in accent-soft. The narrow-screen drawer gets flush 40px rows with a 3px selection bar. The TV and legacy layouts get the same treatment for the classic header, underline section tabs and a 232px drawer with colour-coded icons.
- **Cards.** McHub media cards (surface, hairline, 12px corners, flush artwork, padded text), 24px badges, 3px progress meters and an indigo play button. Placeholder art uses tinted fills.
- **Item pages.** On wide screens the item's artwork fills a hero band under a 50% veil, above an info band with a 25px title, rating and media chips, filled Play beside quiet actions, a fact grid, track selectors and chapters.
- **Video player.** Flat islands 16px inside the frame: a title bar at the top left (a full-width bar in the TV and classic layouts) and a control dock at the bottom, plus the volume and brightness pill, the skip-intro button, Up Next, player stats and subtitle sync. Subtitles move up above the dock while the controls are showing, without changing how they look.
- **Dialogs and forms.** Overlay surface dialogs, menus and popovers, sunken fields with a 3:1 outline and indigo focus, and accent checkboxes, radios, switches and sliders, for both classic and MUI controls.
- **Sign-in.** A 420px McHub panel with a 2px accent rule, a full-width sign-in button, quiet secondary actions and the server's login disclaimer as footer copy. User picker cards keep a fixed size.
- **Live TV.** A quiet guide grid with category tints and an accent airing program, plus Obsidian's channel card and Home shortcut fixes.
- **Audio and readers.** Audio dock, now playing, remote control, synced lyrics, photo slideshow, book, comic and PDF readers, and the logo screensaver.
- **Accessibility.** Visible focus rings everywhere, larger TV controls, 44–48px touch targets, reduced motion that still lets Jellyfin hide the player controls, and forced-colours support.
- **MUI palette bridge.** Jellyfin's `--jf-palette-*` variables follow Moonstone's tokens, so accent presets recolour MUI screens too.
- **Presets.** Emerald, Sky and Violet accents, a system font option, single-colour sidebar icons, backdrop strength and still subtitles.
- **Controller companion.** `moonstone-xbox-nav.js` and its apt hook helper, ported from Obsidian. It shares Obsidian's load guard, so having both installed doesn't attach handlers twice.
- **Checks.** Build gates for syntax, offline use, the design contract and upstream selectors; contract, docs, component and controller test suites; a screenshot harness that runs a throwaway Jellyfin 12.4 server; and CI on pushes and pull requests to `main`.

### Known limitations

- Jellyfin doesn't load Custom CSS into the admin dashboard or the metadata manager, so they keep Jellyfin's own theme.
- Moonstone is drawn over Jellyfin's Dark display theme. Other display themes add colours that Moonstone doesn't fully replace.
- With **Subtitle styling** set to Native, Firefox draws subtitles itself and Moonstone can't move them, so they can sit behind the player controls while those show. Jellyfin's default styling isn't affected.
