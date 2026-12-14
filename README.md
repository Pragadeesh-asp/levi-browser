# LEVI Browser

LEVI is a standalone desktop browser built with Electron and bundled Chromium. It keeps browsing storage in LEVI-owned profiles and does not use Chrome, Edge, Firefox, or Edge WebView2 as its page engine.

## Features

- Multiple tabs with address and search, back, forward, reload, stop, and keyboard shortcuts.
- Separate persistent Spaces with independent cookies, history, bookmarks, and site permissions.
- Temporary private windows with non-persistent sessions.
- Bookmarks, history, session restore, download manager, and a configurable download folder.
- A local Privacy Center for tracker filtering and request inspection, third-party cookie blocking, site exceptions, cookie removal, website permissions, pop-ups, JavaScript, and selective data clearing.
- Ad and tracker blocking with the EasyList and uBlock Origin lists, also for video ads, with a switch for each site.
- Scam-site warnings and adult-site blocking.
- A password manager for each Space, and bookmark import and export.
- LEVI AI, which connects to a service you choose.
- Split view, a side panel, reading and focus modes, and mouse gestures.
- Six skins: Frosted Brutal, Sticker Lab, Night Glass, Night Watch, Last Dawn, and Neon Arcade.
- Automatic updates for the installed Windows app.

## Install

Download LEVI for Windows from the [latest release](https://github.com/Pragadeesh-asp/levi-browser/releases/latest):

- `LEVI-0.2.0-Windows-x64-Setup.exe` — per-user NSIS installer.
- `LEVI-0.2.0-win-x64.zip` — portable application folder, including the LEVI executable and Chromium runtime.

See [installation instructions](docs/INSTALLATION.md) for Windows and Linux. Neither Windows package requires Edge WebView2 or another browser installation. The unsigned Windows installer may receive a Microsoft Defender SmartScreen reputation warning; see the installation guide.

## Develop and build

Requires Node.js 24 and npm. Run `npm ci`, then `npm run dev:electron` to open LEVI with the local Vite renderer. Run `npm test`, `npm run lint`, and `npm run build:win` for local verification and Windows packages. On Linux, `npm run build:linux` produces AppImage, DEB, and RPM packages. GitHub Actions builds both platforms on their native runners; see [build instructions](docs/BUILDING.md).

## Data and privacy

LEVI stores its profiles, cookies, history, bookmarks, site permissions, filter updates, and download metadata in its own application directory: `%LOCALAPPDATA%\LEVI Browser Electron` on Windows and Electron's app-data directory on Linux. It never changes another browser's profile. It reads the bookmark files and profile names of Edge, Chrome, Brave, Vivaldi, and Chromium only when you open the bookmark import. LEVI does not include analytics or send browsing history to LEVI servers. Privacy behavior and its limits are described in [the privacy guide](docs/PRIVACY.md).

## Current limitations

LEVI is an early browser release. It does not include browser extensions or account sync. Google may refuse sign-in inside LEVI, and some film and music services need protected video that LEVI lacks; LEVI can open those in a Microsoft Edge window kept for that Space, where LEVI's blocking does not apply. Sites such as YouTube change often, so ads can return until the lists catch up. Windows builds are x64 and not code-signed. Linux packages (AppImage, DEB, and RPM) build in CI but have not been launch-tested. See [known issues](KNOWN_ISSUES.md).
