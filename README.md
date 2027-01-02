# LEVI Browser

**[Download LEVI 0.4.3 for Windows x64](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.3/LEVI-0.4.3-Windows-x64-Setup.exe)** · [Portable ZIP](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.3/LEVI-0.4.3-win-x64.zip) · [Checksums](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.3/SHA256SUMS.txt) · [Android ARM64](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.0/LEVI-0.4.0-Android-arm64.apk)

The Windows build is unsigned. Read the [installation and verification guide](docs/INSTALLATION.md) before running it.

## Windows 0.4.3

- **Bookmarks** now sit in a single row below the address bar. Click the empty strip or the arrow to expand it. Use the grid button to show icons only and **Aa** to bring names back. Common icons come bundled from [Simple Icons](https://simpleicons.org/). Other bookmarks use a saved site icon or an initial until a visit supplies one.
- **Read the visible tab** with **Alt+I → What’s on my screen?** in the floating AI chat. Windows recognizes text locally, including text in images. Edit it, copy it or add it to your question. Only pressing Send submits the draft to your configured AI. Check sensitive details and instructions from websites first. Recognition depends on installed Windows language packs.
- **AI credits** appear in Command Center when the website shows a supported English credit label in its account or usage controls. The latest reading includes the service, Space ID, observation time and numeric amount. Open the provider’s usage panel to refresh it. A token estimate never becomes a credit balance.

[Command Center 0.3.2](https://github.com/Pragadeesh-asp/levi-command-center/releases/tag/v0.3.2) can find your Spaces and show token estimates for Claude, ChatGPT, Gemini, Copilot, Perplexity, Grok, DeepSeek and Mistral. Choose a destination in Command Center’s **Prompts** page.

- The counter estimates new prompts and replies in regular LEVI tabs on supported sites. It runs locally and starts enabled. In **Prompts and limits**, turn off **Share token estimates and visible AI credits with Command Center** or clear the current Space’s estimates and credits.
- Only daily counts, provider names and Space IDs go into the usage file. Counts older than 30 days expire on the next write. Private windows are excluded. Site changes can cause missed or inaccurate estimates. These numbers do not establish a bill, quota or reset time.
- To save a page or link, right-click and confirm **Save to LEVI Vault** or **Send to Command Center**. Review the full URL first, including its query string. Open **Capture → Browser inbox** in Vault 1.1.2 or **Settings → LEVI ecosystem → Import browser tasks** in Command Center.

Android remains on [0.4.0](https://github.com/Pragadeesh-asp/levi-browser/releases/tag/v0.4.0).

## New in 0.4.0 for Windows and Android

When a site stops responding, LEVI shows an interactive beach. Drag a letter, make a wave or freeze the water while you wait. The sun gives way to a moon and shooting stars at 6 PM local time. Choose **Try again** to reconnect. Security warnings stay separate.

- **Windows** adds a bookmark bar, translation prompts and live download progress. Right-click an ordinary page or link to send its URL to the local Vault or Command Center inbox. Receiving links requires a companion build with inbox support. Private tabs omit both commands. The Downloads panel waits for the final history write before reporting completion.
- **Android** adds a bottom Tools sheet, tab previews, four customizable bookmark shortcuts and translation prompts. The beach uses local assets and needs no connection.

## Windows features

- Find **Space tools** at the top of the Tools menu. Nine sections stay visible while you check memory, manage snapshots or switch on Focus Mode.
- Restore saved workspaces without creating a Chromium view for every sleeping tab. LEVI pauses decorative animations behind websites and in inactive windows.
- Look for the lime **L** on the Windows taskbar. Packaged builds now have a separate Windows identity from development builds.

In our earlier [0.3.4 Windows test](docs/ELECTRON-034.md), all 111 pages and 12 revisits loaded. Compared with the preceding optimized build, estimated idle CPU fell from 8.01% to 0.13% and average wake time fell from 973 to 778 ms. Median wake time and peak private memory increased. Results reflect one plugged-in laptop.

## Using Spaces

- Press **Ctrl+D** to save a bookmark in this Space or all existing Spaces. New Spaces can import bookmarks and saved logins from **Tools → Import from another Space**. Locked Spaces require Windows Hello.
- Open **Tools → Space tools** for Space Lock, Pulse, Focus Mode, snapshots, site grouping and QR sharing. Space Lock controls access when reopening a Space. It does not encrypt the entire profile.
- Choose **Auto** under Sleeping tabs to let older tabs sleep sooner when memory is low. Existing manual settings are preserved.
- The launcher has smaller tiles, a square mascot, collapsible Skins and a themed site picker. Extension review flags potential compatibility issues before installing a local copy. Direct Chrome Web Store installs remain unsupported.

LEVI is a standalone browser for Windows and Linux, built with Electron and bundled Chromium, and [for Android](android/README.md), built with Mozilla's GeckoView. It keeps browsing storage in LEVI-owned profiles and does not use Chrome, Edge, Firefox, or Edge WebView2 as its page engine.

## Android

The Android app follows LEVI's six-skin design language with touch-first controls. It starts with the same Space and skin chooser as Windows, and keeps live browser and current-page memory figures visible in its toolbar and LEVI panels. It includes private tabs, bookmarks and history, downloads, GeckoView tracking protection, optional uBlock Origin, adjustable reading mode, split view, per-site colour treatments, focus and break reminders, bookmark HTML import/export, and hardware-keyboard shortcuts. LEVI AI can summarize pages, explain selected text, check page text for scam signs, and compare two pages using an OpenAI-compatible service that you configure. See the [Android guide](android/README.md) for setup, privacy details and platform-specific limits.

Android uses its selected system autofill provider for passwords. The Windows-only side panel, Google window, Windows Hello vault, command palette, automatic updater and mouse gestures do not have direct Android counterparts. Android split view stacks pages in portrait and places them side by side in landscape.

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
- Live browser and current-page memory figures in the Android toolbar, with per-tab and per-Space details in Memory and storage.
- A list of prompts for Claude: LEVI fills in the next one on claude.ai and you press Send. It shows when a usage limit is reached, and tells you when it ends.
- Six skins: Frosted Brutal, Sticker Lab, Night Glass, Night Watch, Last Dawn, and Neon Arcade.
- Automatic updates for the installed Windows app.

## Install

Download LEVI for Windows from the [latest release](https://github.com/Pragadeesh-asp/levi-browser/releases/latest):

- [Windows x64 Setup](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.3/LEVI-0.4.3-Windows-x64-Setup.exe) — NSIS installer with a per-user option.
- [Windows x64 portable ZIP](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.3/LEVI-0.4.3-win-x64.zip) — portable application folder, including the LEVI executable and Chromium runtime.

For Android 8 or newer, download LEVI [Android 0.4.0](https://github.com/Pragadeesh-asp/levi-browser/releases/tag/v0.4.0): `LEVI-0.4.0-Android-arm64.apk` fits nearly every phone sold since 2017; choose [ARM32](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.0/LEVI-0.4.0-Android-arm32.apk) for older devices or [x86_64](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.0/LEVI-0.4.0-Android-x86_64.apk) for compatible Chromebooks and emulators. See [the Android guide](android/README.md).

See [installation instructions](docs/INSTALLATION.md) for Windows and Linux. Neither Windows package requires Edge WebView2 or another browser installation. The unsigned Windows installer may receive a Microsoft Defender SmartScreen reputation warning; see the installation guide.

## With LEVI Command Center

LEVI Browser needs no other app. If [LEVI Command Center](https://github.com/Pragadeesh-asp/levi-command-center) is installed on the same Windows computer, both show the same list of prompts and the same limits, and Command Center can open a prompt in the Space you choose. They share small files in `%LOCALAPPDATA%\LEVI\ecosystem`; nothing goes over the network.

## Develop and build

Requires Node.js 24 and npm. Run `npm ci`, then `npm run dev:electron` to open LEVI with the local Vite renderer. Run `npm test`, `npm run lint`, and `npm run build:win` for local verification and Windows packages. On Linux, `npm run build:linux` produces AppImage, DEB, and RPM packages. GitHub Actions builds both platforms on their native runners; see [build instructions](docs/BUILDING.md).

## Data and privacy

LEVI stores its profiles, cookies, history, bookmarks, site permissions, filter updates, and download metadata in its own application directory: `%LOCALAPPDATA%\LEVI Browser Electron` on Windows and Electron's app-data directory on Linux. It never changes another browser's profile. It reads the bookmark files and profile names of Edge, Chrome, Brave, Vivaldi, and Chromium only when you open the bookmark import. LEVI does not include analytics or send browsing history to LEVI servers. Privacy behavior and its limits are described in [the privacy guide](docs/PRIVACY.md).

## Current limitations

LEVI is an early browser release. It does not include browser extensions or account sync. Google may refuse sign-in inside LEVI, and some film and music services need protected video that LEVI lacks; LEVI can open those in a Microsoft Edge window kept for that Space, where LEVI's blocking does not apply. Sites such as YouTube change often, so ads can return until the lists catch up. Windows builds are x64 and not code-signed. Linux packages (AppImage, DEB, and RPM) build in CI but have not been launch-tested. See [known issues](KNOWN_ISSUES.md).
