# LEVI Browser architecture

LEVI is an Electron desktop browser. Electron bundles Chromium, so page rendering does not depend on an installed Chrome, Edge, Firefox, or WebView2 runtime.

## Process model

- **Main process (`electron/main.mjs`):** owns windows, profile sessions, browser data, navigation policy, privacy filters, downloads, permissions, and local persistence.
- **LEVI chrome renderer:** launcher and browser controls use `contextIsolation: true`, `sandbox: true`, and `nodeIntegration: false`. The preload exposes a small allowlisted command/event bridge. The renderer cannot access Node.js or arbitrary IPC channels.
- **Website renderer:** each tab is an Electron `WebContentsView` with its own Chromium web contents, renderer sandbox, context isolation, web security, no Node integration, and no preload. It cannot call the LEVI bridge.

The LEVI chrome permits only its packaged renderer pages (or the fixed loopback Vite origin in development). Website tabs permit HTTP and HTTPS navigation. Pop-ups and embedded webviews are denied. Certificate validation uses Chromium defaults; LEVI does not ignore certificate errors.

## Profiles and storage

The Windows data root is `%LOCALAPPDATA%\LEVI Browser Electron`; Linux uses Electron's application-data directory. Each profile has a validated opaque ID and a `persist:levi-space-<id>` session partition. Cookies, cache, local storage, and website session state are separated across Spaces and persist across launches. LEVI-owned JSON files hold profile metadata, bookmarks, history, last-session tabs, site permissions, tracker exceptions, and download metadata.

Spaces provide browser-storage separation within the same desktop account. They are not separate OS identities. The app never reads or modifies data in another browser's profile directory.

Private windows use a unique, non-persistent partition. Closing the last private window clears session storage and cache, cancels unfinished downloads, removes their partial files, and discards private history, bookmarks changes, permissions, and download metadata. Completed files explicitly downloaded by the user remain in the chosen folder.

## Privacy filtering

`@ghostery/adblocker` compiles bundled rules from `electron/tracker-list.txt` and optionally user-requested EasyList/EasyPrivacy updates. It inspects HTTP, HTTPS, and WebSocket requests. The Privacy Center keeps a bounded in-memory request log, exposes tracker decisions, and saves site-specific allow/block rules per Space. It does not contact LEVI servers.

Third-party cookie controls strip `Cookie` request and `Set-Cookie` response headers for requests classified as third-party. Permission checks default to deny. LEVI prompts before camera, microphone, location, notification, or clipboard access; saved grants can be revoked. Pop-ups are blocked and JavaScript is enabled by default, with global and site-level controls.

## Packaging and maintenance

Electron Builder creates a per-user NSIS installer and portable ZIP on Windows, and AppImage, DEB, and RPM targets on Linux. Chromium and Electron resources are included. The Windows installer is unsigned and may receive a SmartScreen reputation warning. Linux package generation runs on a native Ubuntu GitHub Actions runner; the Windows development host cannot validate Linux launches.

Electron updates also update Chromium. The lockfile pins each build, and Dependabot proposes dependency updates monthly. A new release requires security review, unit tests, packaging on both platforms, and launch verification. Automatic updates and code signing are not yet configured.

See the [privacy guide](PRIVACY.md), [installation guide](INSTALLATION.md), and [build guide](BUILDING.md).
