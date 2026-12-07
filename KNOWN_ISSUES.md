# LEVI BROWSER: known issues

Updated 2026-12-07, after the neo-brutalism and glass redesign.

- **Glass can't blur a website.** Pages are native WebView2 views drawn above the toolbar's surface. Glass only blurs the toolbar's own colour backdrop. Panels and the Space dialog hide the page while open, so they never sit over a website.
- **The load bar is estimated.** WebView2 reports only "loading" and "done". The bar creeps towards 90% and runs to the end when the page finishes.
- **A force-killed app can lose a theme change made in its last few seconds.** WebView2 writes localStorage lazily. A normal close keeps it; this was tested.
- **Window edges:** resizing from the left edge was tested over a loaded page. The other edges and corners use the same code but were not dragged in a test. Windows Snap Layouts (hovering maximise) is not offered, because the maximise button is drawn by the page.
- **Old stylesheets remain** (`levi-theme.css`, `levi-carbon.css`, `browser.css`, `style.css`, `levi-effects.css`). The probe pages (`profile-*.html`) still load them. They can be removed when the probe pages are retired.
- **Older clippy warnings:** `std::io::Error::other` and one function with 8 arguments.
