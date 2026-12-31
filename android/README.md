# LEVI Browser for Android

A browser with Spaces: each has its own tabs, bookmarks and sign-ins. Pages are shown by [GeckoView](https://mozilla.github.io/geckoview/), the engine of Firefox, which comes with the app. It needs Android 8 or newer and works without any other LEVI app.

## Android 0.4.0

Network errors now show an interactive beach with waves, fish, a day and night sky, Retry and Home. The animation runs in a separate local GeckoView session. GeckoView remains the website engine. Building the local animation requires Node.js 24 on PATH.

Start in the Space list. Tap the pencil to edit a Space or expand Skins to choose a theme. Fresh profiles start with the Windows Frosted Brutal theme and mint accent. Existing Spaces retain their saved colors. The mascot appears on the LEVI AI welcome screen.

Save a bookmark with the star, then tap Add site below search on a regular new tab. Hold a tile or go to Settings → Home shortcuts to change one of the four bookmarks for this Space. Settings → Appearance contains all six skins and motion controls.

Tools → Downloads shows this session’s transfers in the current Space. Private downloads appear only in their originating tab. Downloaded files remain in Android’s system Downloads. LEVI shows the total when the server provides a usable length. The upload rate is unavailable for a download.

Settings → Translation controls offers to translate into English. GeckoView may need to download a language model. The separate Google Translate option sends the page address, including query parameters, only after confirmation. Use it for public pages. Some websites prevent translation.

Tools → Open Tor Browser launches a separate installed app or offers the official download page. LEVI’s own tabs do not use Tor. Developer options can enable Firefox remote debugging for the current process. Enable this only on a trusted device and turn it off after inspection.

New tabs show search and shortcuts for Library, Tabs, Private and Privacy. On a website, tap the address field above the bottom controls to edit the URL or search. The bottom row contains back, forward, new tab, tab count and the three-dot Tools menu. The Space badge, memory and AI stay at the top.

Tap the tab count to see previews in the current Space. The magnifier searches the selected tab group. Tap a card to open it, its × to close it, or + to create a tab in the selected mode. The bottom label shows your Space. Regular tabs use reduced screenshots of the visible website, including when asleep. Preview images are held in a 12 MiB memory cache. A page can show its initial until it has been viewed or after the cache is cleared. Private tabs have no image previews.

Space Lock can ask for the Android device credential again when switching into a selected Space or copying links through Space Transfer. This enables the app lock as well. Everyone who knows the device credential can unlock it. It does not encrypt a Space with a separate password. When deleting a Space you can copy regular web tabs and bookmarks to another Space before confirming deletion.

Tap the three dots to open Tools from the bottom. The top shortcuts open Space tools, Library (bookmarks and history), Downloads and LEVI AI. Tap Show all or swipe up on the handle for a taller panel. Scroll for more actions. Memory and Settings stay at the bottom. Swipe down on the handle, tap outside or press Back to dismiss it.

Choose a Space or expand Skins on the launch screen. Assign a website to a Space under Sites and their Spaces. Inside a Space, open Tools and choose Space tools for snapshots, imports, Focus Mode, LEVI Pulse, tab limits, Tab Islands and QR sharing. Tap the star to bookmark a page in one Space or all current Spaces.

Snapshots save up to 500 regular web tabs and the Space's bookmarks. The ten most recent snapshots stay on the device. Restoring merges missing links without replacing current tabs. Passwords, cookies and live page state stay outside snapshots. The Android device lock protects the app as a whole. CPU shows the app process only.

### Repeating the phone stress trial

Install the x86_64 debug APK on a disposable Android test emulator with internet access. With adb on the path, run `./android/selftest/stress111.ps1 -Serial emulator-5572` from PowerShell, substituting your emulator serial. The script restarts the debug app and creates a new test Space. It uses the Windows benchmark list and visits every eighth page again for twelve revisits. The test probe and runner are debug-only.

Each output row contains the zero-based step, source index, verification result, elapsed milliseconds, count of live sessions in that Space, HTTP status and visible text length. A zero status means no usable measurement. The test checks for the expected URL, complete document, successful status, at least 500 visible text characters and no common error title. It does not certify video playback or signed-in websites.

## Install the public release

1. On the phone, open the [LEVI Android 0.4.0 release](https://github.com/Pragadeesh-asp/levi-browser/releases/tag/v0.4.0) and download one file:
   - [LEVI-0.4.0-Android-arm64.apk](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.0/LEVI-0.4.0-Android-arm64.apk): nearly every phone sold since 2017.
   - [LEVI-0.4.0-Android-arm32.apk](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.0/LEVI-0.4.0-Android-arm32.apk): older phones, when arm64 says the app is not compatible.
   - [LEVI-0.4.0-Android-x86_64.apk](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.4.0/LEVI-0.4.0-Android-x86_64.apk): Chromebooks and emulators.
2. Open the file. Android asks once whether your browser may install apps; allow it for this file.

LEVI is not in the Play Store, so Android may show its normal warning for an app installed from a website. Review the release and SHA-256 checksum, then allow your browser or Files app to install this APK if Android asks. Never turn off Play Protect or other security protections. The app does not update itself: Tools, Settings, "Look for an update" opens the releases page. A newer file installs over the old one and keeps your data.

## What it does

- Spaces, private tabs, bookmarks, history, find in page, desktop websites, and downloads to the phone's Downloads folder.
- On launch, choose a Space and preview any of the six browser skins shared with LEVI for Windows: Frosted Brutal, Sticker Lab, Night Glass, Night Watch, Last Dawn, and Neon Arcade. The skin and motion choices stay on the phone.
- Android-native split view, reading mode with adjustable text, saved per-site LEVI colour treatments, focus timers and browsing-time break reminders.
- Import and export bookmarks as Netscape HTML files, per-Space history and site-data controls, keyboard shortcuts, and AI page actions including summaries, key facts, scam checks and comparing two open pages.
- Live total browser memory and current-page memory stay visible in the toolbar and LEVI panels. "Memory and storage" breaks usage down by tab and Space. Tabs you have not used for a while sleep: they use no memory and come back as they were.
- Known trackers are blocked. "Block ads" adds uBlock Origin from Mozilla's add-on website.
- Prompts for Claude that wait until later. LEVI fills in the next one on claude.ai, and you press Send. It shows when a limit is reached and tells you when it ends. The list stays on the phone; it is not shared with a computer.
- LEVI AI uses an OpenAI-compatible service you configure, such as OpenRouter, an Ollama service on the phone, or another compatible endpoint. Page text is sent only after you choose an AI page action; private-tab chats stay in memory.

## Privacy

LEVI has no account and no statistics. Tabs, history, prompts and limits stay in the app's own storage, which Android removes with the app and which is left out of backups. On claude.ai, a small script reads the notice about a limit and the usage page, never a conversation; a switch turns it off. The page engine downloads lists of dangerous websites and trackers from Mozilla.

## Build

It needs JDK 17 and the Android SDK (platform 37). `./gradlew :app:assembleDebug` builds an app to try; `./gradlew :app:testDebugUnitTest` runs the unit tests. Release builds are signed when `android/signing.properties` (never committed) has `storeFile`, `storePassword`, `keyAlias` and `keyPassword`.

`selftest/run.py` drives the app on an emulator against a stand-in for claude.ai. GitHub runs it for every change; see `.github/workflows/android.yml`.

## Known limits

- Passwords are filled in by the password manager chosen in Android's settings, not by LEVI.
- Android uses a stacked split layout in portrait and side-by-side layout in landscape. The desktop's floating side panel, Google-specific window, command palette, Windows Hello vault, automatic updater, and mouse gestures do not have identical Android counterparts.
- Reading mode extracts article text and omits inline images and rich page formatting. Site colour treatments are lightweight CSS overrides, so some sites can override them.
- Websites cannot send notifications, and films with the strictest copy protection may not play.
- Large downloads stop when Android closes LEVI.
