# Screenshots

These are full-size captures of Jellyfin Web 12.4.0 with Moonstone 0.1.1 applied. The [gallery](../gallery.md) shows them with captions, and [`../images`](../images) holds the downsized previews used in the README.

They were taken by the [screenshot harness](../../tools/harness/README.md), which runs a disposable, loopback-only Jellyfin server with a generated library. Every title, person, poster, track, book, photo and channel in them is fictional and was generated for the harness, so nothing here is copyrighted media.

File names are `<scenario>-<viewport>.png`:

| Viewport | Size | Layout |
| :--- | :--- | :--- |
| `desktop` | 1920 × 1080 | Jellyfin's default layout |
| `tablet` | 1180 × 820 | Jellyfin's default layout |
| `mobile` | 390 × 844 at 2× (780 × 1688 pixels) | Jellyfin's default layout, touch |
| `tv` | 1920 × 1080 | TV layout (`localStorage.layout = "tv"`) |

To make your own, follow [End-to-end](../../tools/harness/README.md#end-to-end) in the harness README and pass `--css moonstone.css`.
