# Getting started

[Overview](../README.md) · [Presets](./presets.md) · [Gallery](./gallery.md)

## Install the theme

### Server-wide Custom CSS

1. Sign in to Jellyfin as an administrator.
2. Open **Dashboard → Branding → Custom CSS** (under **General** in some versions).
3. Back up anything already in the field, then remove other theme imports so their rules don't clash with Moonstone's. If you're switching from Obsidian, remove its `@import` too.
4. Add Moonstone using either method:

   **CDN import** (paste above any other CSS rules):

   ```css
   @import url("https://cdn.jsdelivr.net/gh/McEveritts/Moonstone@v0.1.0/moonstone.css");
   ```

   **Local copy:** open [`moonstone.css`](../moonstone.css), click **Raw**, and paste the whole file in. Moonstone carries its own font, so it makes no other network requests.

5. Save and reload (**Ctrl + F5** or **Cmd + Shift + R** if the old styling stays cached).

Custom CSS applies to Jellyfin Web and clients that load it, including Jellyfin Media Player. Standalone native mobile and TV apps aren't affected.

### Single user or client

If your client shows **Settings → Display → Custom CSS**, you can apply Moonstone there instead. Don't add it in both places.

### Recommended display settings

Moonstone is drawn over Jellyfin's **Dark** theme. In **Settings → Display**, set **Theme** to **Dark**. The other built-in themes add their own colours and backgrounds, which Moonstone doesn't fully replace. This is a per-user setting, so each user sets it in their own profile.

Jellyfin doesn't apply Custom CSS to the admin dashboard, so it always keeps Jellyfin's own theme. Setting **Server Dashboard theme** to **Dark** keeps it closest to Moonstone.

**Display mode** can be left on Auto. Moonstone styles the desktop, mobile and TV layouts.

### Updates

- **Pin a release (recommended):** the `@v0.1.0` URL above always serves the same file. To update, change the tag to a newer release from the [releases page](https://github.com/McEveritts/Moonstone/releases) and read the [changelog](../CHANGELOG.md) first.
- **Track `main`:** replace `@v0.1.0` with `@main` to pick up changes as they land (jsDelivr caches branch URLs, so changes can take several hours to reach you).
- **Manual updates:** paste [`moonstone.css`](../moonstone.css) directly and replace it when you want to update.

## Tuning

Add any override from [Presets](./presets.md) **after** the `@import` (or the pasted stylesheet) to change the accent colour, use the system font, use single-colour sidebar icons, show more of the backdrop artwork or keep subtitles still.

## Optional controller and keyboard companion

If you run Jellyfin Web on your own server and use a keyboard, TV remote or Xbox controller, [`scripts/moonstone-xbox-nav.js`](../scripts/moonstone-xbox-nav.js) fixes a few Jellyfin 12.2+ navigation problems in MUI popovers:

- Moves focus into the filter and view popovers when they're opened with a keyboard or remote.
- Makes MUI view-menu items focusable and activates them with Enter, Space or `GamepadA`.
- Back/B closes an open popover instead of leaving the library.
- Up/Down moves focus inside the desktop filter and view popovers.

It's the same script as Obsidian's `obsidian-xbox-nav.js`, and the two share a load guard, so having both installed never attaches the handlers twice. You only need one of them.

### Manual install

1. Back up Jellyfin Web's `index.html`.
2. Copy [`scripts/moonstone-xbox-nav.js`](../scripts/moonstone-xbox-nav.js) next to `index.html`.
3. Add this before `</body>`:

   ```html
   <script defer="defer" src="moonstone-xbox-nav.js"></script>
   ```

4. Reload Jellyfin Web.

<details>
<summary><b>Keep it across Debian/Ubuntu apt upgrades</b></summary>

On Debian and Ubuntu package installs (`/usr/share/jellyfin/web`), upgrading `jellyfin-web` overwrites `index.html`. A `DPkg::Post-Invoke` hook can put the script tag back after each upgrade using [`scripts/ensure-moonstone-jellyfin-web.sh`](../scripts/ensure-moonstone-jellyfin-web.sh):

1. Install the companion script and the helper into root-owned paths, then run the helper once:

   ```bash
   sudo install -m 0644 -o root -g root scripts/moonstone-xbox-nav.js /etc/jellyfin/moonstone-xbox-nav.js
   sudo install -m 0755 -o root -g root scripts/ensure-moonstone-jellyfin-web.sh /usr/local/sbin/ensure-moonstone-jellyfin-web
   sudo /usr/local/sbin/ensure-moonstone-jellyfin-web
   ```

2. Add the APT hook:

   ```bash
   sudo tee /etc/apt/apt.conf.d/99-moonstone-jellyfin-web >/dev/null <<'EOF'
   DPkg::Post-Invoke { "if [ -x /usr/local/sbin/ensure-moonstone-jellyfin-web ]; then /usr/local/sbin/ensure-moonstone-jellyfin-web || true; fi"; };
   EOF
   sudo chmod 0644 /etc/apt/apt.conf.d/99-moonstone-jellyfin-web
   ```

3. To update the script later:

   ```bash
   sudo install -m 0644 -o root -g root scripts/moonstone-xbox-nav.js /etc/jellyfin/moonstone-xbox-nav.js
   sudo /usr/local/sbin/ensure-moonstone-jellyfin-web
   ```

4. To remove it completely:

   ```bash
   sudo /usr/local/sbin/ensure-moonstone-jellyfin-web --remove
   sudo rm -f /etc/apt/apt.conf.d/99-moonstone-jellyfin-web \
     /usr/local/sbin/ensure-moonstone-jellyfin-web \
     /etc/jellyfin/moonstone-xbox-nav.js
   ```

The helper backs up `index.html` to `/var/backups/jellyfin` before changing it. If you already use Obsidian's helper, keep one of the two hooks, not both.

</details>

To remove a manual install, delete the `<script>` tag and `moonstone-xbox-nav.js`.

## Troubleshooting

| Symptom | What to check |
| :--- | :--- |
| Nothing changes | Make sure the `@import` is the very first line of Custom CSS and hard refresh. If jsDelivr is blocked on your network, paste `moonstone.css` directly. |
| Colours look wrong in places | Set **Theme** and **Server Dashboard theme** to **Dark** in **Settings → Display**, and remove other themes from Custom CSS. |
| Text isn't in Inter | A reverse proxy may send a `Content-Security-Policy` whose `font-src` doesn't allow `data:` fonts. Allow `data:` in `font-src`, or keep the fallback (Jellyfin's Noto Sans). |
| Native mobile or TV app looks unchanged | Only clients that run Jellyfin Web load Custom CSS. |
| Controller navigation didn't change | Check in DevTools that `moonstone-xbox-nav.js` loaded, and that a Jellyfin upgrade didn't remove the script tag. |

If something looks broken on your setup, [open an issue](https://github.com/McEveritts/Moonstone/issues) with your Jellyfin Web version, client or browser, screen size, display mode and any presets you use.

## Uninstall

Remove the Moonstone `@import` (or the pasted CSS) and any preset snippets from Custom CSS, save and refresh.
