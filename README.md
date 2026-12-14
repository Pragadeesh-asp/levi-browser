# LEVI Browser

LEVI is a standalone desktop browser built with Electron and bundled Chromium. It keeps browsing storage in LEVI-owned profiles and does not use Chrome, Edge, Firefox, or Edge WebView2 as its page engine.

## Features

- Multiple tabs with address and search, back, forward, reload, stop, and keyboard shortcuts.
- Separate persistent Spaces with independent cookies, history, bookmarks, and site permissions.
- Temporary private windows with non-persistent sessions.
- Bookmarks, history, session restore, download manager, and a configurable download folder.
- A local Privacy Center for tracker filtering and request inspection, third-party cookie blocking, site exceptions, cookie removal, website permissions, pop-ups, JavaScript, and selective data clearing.
- Frosted Brutal, Sticker Lab, and Night Glass themes.

## Install

Windows builds are written to `release/`:

- `LEVI-0.2.0-Windows-x64-Setup.exe` — per-user NSIS installer.
- `LEVI-0.2.0-win-x64.zip` — portable application folder, including the LEVI executable and Chromium runtime.

See [installation instructions](docs/INSTALLATION.md) for Windows and Linux. Neither Windows package requires Edge WebView2 or another browser installation. The unsigned Windows installer may receive a Microsoft Defender SmartScreen reputation warning; see the installation guide.

## Develop and build

Requires Node.js 24 and npm. Run `npm ci`, then `npm run dev:electron` to open LEVI with the local Vite renderer. Run `npm test`, `npm run lint`, and `npm run build:win` for local verification and Windows packages. On Linux, `npm run build:linux` produces AppImage, DEB, and RPM packages. GitHub Actions builds both platforms on their native runners; see [build instructions](docs/BUILDING.md).

## Data and privacy

LEVI stores its profiles, cookies, history, bookmarks, site permissions, filter updates, and download metadata in its own application directory: `%LOCALAPPDATA%\LEVI Browser Electron` on Windows and Electron's app-data directory on Linux. It never reads or modifies Chrome, Edge, or Firefox profile directories. LEVI does not include analytics or send browsing history to LEVI servers. Privacy behavior and its limits are described in [the privacy guide](docs/PRIVACY.md).

## Current limitations

LEVI is an early browser release. It does not include browser extensions, account sync, a built-in password manager, or automatic updates. Tracker lists are built in and update only when requested. Windows builds are x64. The Linux x64 AppImage built under WSL but was not launch-tested; DEB and RPM packaging is configured in CI and still needs a successful CI run. See [known issues](KNOWN_ISSUES.md).
