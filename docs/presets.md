# Presets

[Overview](../README.md) · [Getting started](./getting-started.md) · [Design language](./design-language.md)

Moonstone has one look: McHub v0.2.0's flat slate surfaces with an indigo accent. It has no effects to turn down, so the presets only change colour, type and a few details. Add any snippet to the **end** of your Jellyfin Custom CSS (**Dashboard → Branding → Custom CSS**, or **Settings → Display → Custom CSS** for a single user), after the `@import` or the pasted stylesheet.

Every snippet here is checked by `npm test` against the current token set, and each accent preset is checked for contrast (white on the filled accent at least 4.5:1, accent text on the canvas at least 4.5:1, and focus ring on the canvas at least 3:1).

## Accent colours

The accent drives primary buttons, Play, links, the active tab underline, the sidebar selection bar, progress meters, toggles, focus rings and the guide's airing program. Jellyfin's MUI parts (the app bar, menus, popovers and newer settings pages) follow it as well, because Moonstone's MUI palette bridge reads the same tokens.

Green, sky blue and violet are also Moonstone's status and navigation icon colours, so with one of these accents, "played" checkmarks or sidebar icons can match the accent.

### Emerald

```css
/* --- MOONSTONE ACCENT: EMERALD --- */
:root {
  --ms-accent: #34d399 !important;
  --ms-accent-rgb: 52 211 153 !important;
  --ms-accent-strong: #047857 !important;
  --ms-accent-strong-rgb: 4 120 87 !important;
  --ms-accent-strong-hover: #065f46 !important;
  --ms-accent-strong-hover-rgb: 6 95 70 !important;
  --ms-accent-fg: #a7f3d0 !important;
  --ms-accent-soft: rgba(16, 185, 129, 0.14) !important;
  --ms-accent-soft-hover: rgba(16, 185, 129, 0.22) !important;
  --ms-accent-tint: rgba(16, 185, 129, 0.2) !important;
  --ms-accent-hairline: rgba(52, 211, 153, 0.22) !important;
  --ms-focus: #6ee7b7 !important;
  --ms-selection: rgba(16, 185, 129, 0.35) !important;
  --ms-guide-airing: #08221e !important;
}
```

### Sky

```css
/* --- MOONSTONE ACCENT: SKY --- */
:root {
  --ms-accent: #38bdf8 !important;
  --ms-accent-rgb: 56 189 248 !important;
  --ms-accent-strong: #0369a1 !important;
  --ms-accent-strong-rgb: 3 105 161 !important;
  --ms-accent-strong-hover: #075985 !important;
  --ms-accent-strong-hover-rgb: 7 89 133 !important;
  --ms-accent-fg: #bae6fd !important;
  --ms-accent-soft: rgba(14, 165, 233, 0.14) !important;
  --ms-accent-soft-hover: rgba(14, 165, 233, 0.22) !important;
  --ms-accent-tint: rgba(14, 165, 233, 0.2) !important;
  --ms-accent-hairline: rgba(56, 189, 248, 0.22) !important;
  --ms-focus: #7dd3fc !important;
  --ms-selection: rgba(14, 165, 233, 0.35) !important;
  --ms-guide-airing: #081f2d !important;
}
```

### Violet

```css
/* --- MOONSTONE ACCENT: VIOLET --- */
:root {
  --ms-accent: #a78bfa !important;
  --ms-accent-rgb: 167 139 250 !important;
  --ms-accent-strong: #7c3aed !important;
  --ms-accent-strong-rgb: 124 58 237 !important;
  --ms-accent-strong-hover: #6d28d9 !important;
  --ms-accent-strong-hover-rgb: 109 40 217 !important;
  --ms-accent-fg: #ddd6fe !important;
  --ms-accent-soft: rgba(139, 92, 246, 0.14) !important;
  --ms-accent-soft-hover: rgba(139, 92, 246, 0.22) !important;
  --ms-accent-tint: rgba(139, 92, 246, 0.2) !important;
  --ms-accent-hairline: rgba(167, 139, 250, 0.22) !important;
  --ms-focus: #c4b5fd !important;
  --ms-selection: rgba(139, 92, 246, 0.35) !important;
  --ms-guide-airing: #19152e !important;
}
```

### Your own accent

Start from a colour family with light and dark steps (the presets use Tailwind's 200–800 steps) and fill in each token:

| Token | Role | Default (indigo) |
| :--- | :--- | :--- |
| `--ms-accent` | Links, active tab underline, selection bar, progress, focused borders | `#818cf8` (400) |
| `--ms-accent-rgb` | The same colour as space-separated channels, for MUI | `129 140 248` |
| `--ms-accent-strong` | Filled buttons with white text: Play, primary, checkboxes, MUI primary. Keep it at 4.5:1 or more against white | `#5856eb` |
| `--ms-accent-strong-rgb` | Channels of the strong fill | `88 86 235` |
| `--ms-accent-strong-hover` | Hover and pressed state of the strong fill | `#4f46e5` (600) |
| `--ms-accent-strong-hover-rgb` | Channels of the hover fill | `79 70 229` |
| `--ms-accent-fg` | Text on tinted fills (selected chips, toggles, avatars) | `#c7d2fe` (200) |
| `--ms-accent-soft` | Selected rows and sidebar items (500 at 14%) | `rgba(99, 102, 241, 0.14)` |
| `--ms-accent-soft-hover` | MUI focus fill (500 at 22%) | `rgba(99, 102, 241, 0.22)` |
| `--ms-accent-tint` | Selected toggles, chips and avatars (500 at 20%) | `rgba(99, 102, 241, 0.2)` |
| `--ms-accent-hairline` | Accent hairlines (400 at 22%) | `rgba(129, 140, 248, 0.22)` |
| `--ms-focus` | Keyboard focus ring (300). Keep it at 3:1 or more against `#07090e` | `#a5b4fc` |
| `--ms-selection` | Text selection (500 at 35%) | `rgba(99, 102, 241, 0.35)` |
| `--ms-guide-airing` | Opaque fill of the program airing now in the TV guide: the soft fill composited over `#07090e` | `#14162e` |

## System font

Moonstone embeds Inter (latin subset) so text looks the same in every browser. To use Jellyfin's Noto Sans and your platform's UI font instead:

```css
/* --- MOONSTONE PRESET: SYSTEM FONT --- */
:root {
  --ms-font-ui: "Noto Sans", var(--ms-font-cjk), system-ui, -apple-system, "Segoe UI", Roboto,
    sans-serif, "Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji" !important;
}
```

`--ms-font-cjk` holds Jellyfin's Chinese, Japanese and Korean Noto Sans families in the order Jellyfin picks for the UI language, so Han characters keep the right regional forms.

The embedded font stays inside `moonstone.css`, but browsers only decode a font face when it's used, so this preset saves the decoding work and not the download.

## Single-colour sidebar icons

McHub colour-codes sidebar icons by destination on hover and when selected (teal for movies and shows, sky for Live TV, green for music and photos, amber for admin, violet for settings and books). To use only the accent:

```css
/* --- MOONSTONE PRESET: SINGLE-COLOUR SIDEBAR ICONS --- */
.navMenuOption-selected .navMenuOptionIcon {
  color: var(--ms-accent) !important;
}

@media (hover: hover) and (pointer: fine) {
  .navMenuOption:hover .navMenuOptionIcon {
    color: var(--ms-accent) !important;
  }
}
```

## Backdrop strength

With **Settings → Display → Backdrops** turned on, Moonstone lays a 90% canvas veil over item backdrops so text stays readable. Lower the alpha to let more of the artwork through:

```css
/* --- MOONSTONE PRESET: STRONGER BACKDROPS --- */
:root {
  --ms-backdrop-veil: rgba(7, 9, 14, 0.78) !important;
}
```

Values below about `0.7` can make muted text hard to read over bright artwork.

The sign-in page sits on the flat canvas, as McHub's does, so a server's splash screen (**Dashboard → Branding**) doesn't show behind it. To let it through, give the sign-in veil some transparency:

```css
/* --- MOONSTONE PRESET: SPLASH SCREEN BEHIND SIGN-IN --- */
:root {
  --ms-backdrop-veil-login: rgba(7, 9, 14, 0.85) !important;
}
```

## Still subtitles

While the player controls are showing, Moonstone moves subtitles up by the height of the control dock so the dock doesn't cover them. If you place subtitles at the top of the screen (**Settings → Subtitles → Vertical position** 0 or above), Jellyfin's own subtitle layer (Edge, Firefox, Safari and the TV apps) is left where it is.

Chrome and other Chromium browsers are different. With Jellyfin's default subtitle styling they draw native captions, and CSS can't tell a caption at the top from one at the bottom. The lift moves top captions out of the picture, so **they're hidden while the player controls show**, which includes whenever playback is paused. You have two ways round it:

- Set **Subtitle styling** to **Custom** on the same settings page. Jellyfin then draws the subtitles itself, top captions stay where they are, and bottom captions still move clear of the dock.
- Or keep subtitles still everywhere with the Still subtitles preset. Captions near the bottom can then sit behind the dock while it shows.

```css
/* --- MOONSTONE PRESET: STILL SUBTITLES --- */
:root {
  --ms-subtitle-lift: 0px !important;
}
```

## Motion and contrast

Moonstone follows your operating system's settings, so there are no presets for these:

- **Reduce motion** (`prefers-reduced-motion`) shortens every transition to 1ms, stops the press and focus scaling on buttons and cards, and makes image fade-ins instant. Transitions are shortened rather than removed because Jellyfin waits for them to end before it hides the player controls.
- **High contrast / forced colours** (`forced-colors`) gives panels and controls system-colour borders, and turns focus rings and selection markers to `Highlight`.
