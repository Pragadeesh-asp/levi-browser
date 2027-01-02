# LEVI BROWSER Progress

## Two pages at once, smarter Spaces, calm features and mascots (2026-12-13)

- Two things at once: split view, link preview (Alt+Shift+click), side panel and command bar (`electron/layout.mjs`, `electron/views.mjs`, `src/page-views.ts`, `src/command-bar.ts`). Bookmark names and addresses can be edited.
- Default browser: the Windows installer (`build/installer.nsh`) registers LEVI for http and https. Windows lets only the person choose the default, so "Make LEVI my default browser" opens that settings page. A link from another app opens a small window that asks for the Space (`pick.html`, `src/pick.ts`), unless the site has a Space of its own or there is only one Space.
- Files from this computer (`electron/files.mjs`): .htm .html .shtml .xht .xhtml .mht .mhtml .pdf .svg .webp open from Explorer or a typed path. HTML and SVG run on a private `levi-file://<key>` address per file, because Electron lets `file://` pages read other files. A saved page cannot use files above its own folder.
- Sites and their Spaces: a rule sends typed addresses, bookmarks and outside links to the Space chosen for the site (subdomains included). Links clicked inside a page stay in their Space, because moving them would break "Sign in with…" pages.
- Tabs: groups, pins, tabs down the side, and old tabs that close themselves after 3 days (12 hours to 1 week, or never) and move to the library under Tidied. A restored session keeps its groups and pins and loads tabs only when opened. Decisions without windows are in `electron/tabs.mjs`; the rest is in `electron/organise.mjs`.
- Calm features (`electron/calm.mjs`, `src/calm-ui.ts`): any website in one of LEVI's three themes, reading mode (Mozilla Readability 0.6.0, Apache-2.0), focus mode, and a break timer with a breathing break.
- Mascots: Floe, Patch and Nox, one per theme, live in the launcher and appear in focus mode and breaks (`src/mascot.ts`).
- Fixed: closing the last window could quit before the last session and history were on disk. Quitting now waits for saves, and half-written copies from earlier are removed at start.
- Not tested: audio in the side panel with a real device, and the break reminder after real use time (its timing is unit tested).

## Cookie banners, scam warnings and LEVI AI (2026-12-12)

- Cookie banners are declined automatically with DuckDuckGo's autoconsent rules (`@duckduckgo/autoconsent` 18.23.0, MPL-2.0, unmodified; licence and source link ship as `dist/autoconsent-LICENSE.txt`). The page script moved to `electron/page/preload.mjs` and is bundled into `dist/page-preload.cjs` by `scripts/build-page-preload.mjs`. It now runs in every frame, because many banners are frames.
- Scam warnings: `electron/scam.mjs` checks pages and frames against three downloaded lists (about 148,000 sites), and page addresses against look-alikes of about 40 well-known sites. A warning card offers "Go back to safety" and "Open it anyway".
- LEVI AI: `electron/ai.mjs` (any OpenAI-compatible service, FreeLLMAPI by default), `electron/ai-panel.mjs` (chats, settings, floating button), `src/ai-chat.ts` (the chat, shared by the AI page and the mini chat). The AI page is a tab (`levi:ai`) with saved chats and comparison of open tabs. The floating button drags anywhere, remembers its place and opens the mini chat (also Alt+I). Right-click menus and the address bar can ask it too.
- Not tested against a real AI service: FreeLLMAPI was not running, so the checks used a mock server.

## Home and the missing basics (2026-12-12)

- Home opens LEVI's own start page in the current tab, with the cursor in its search box (also Alt+Home). Back returns to the page before. This replaces the 2026-12-11 change that sent Home to the search engine's site.
- Find on page: Ctrl+F opens a bar under the toolbar with a match count. Enter and Shift+Enter (or F3, Ctrl+G) step through matches, Esc closes it. The page moves down 52px for the bar, because pages are drawn above the toolbar's surface.
- Sleeping tabs: a background tab not looked at for 30 minutes (5 minutes to 2 hours, or never) gives up its page process and loads again, at the same scroll position, when clicked. Tabs stay awake while they play sound, float a video, use the camera or microphone, hold typed text or a chosen file, answered a form (POST), may send notifications, or while a download runs in the window. Right-click a tab to sleep it or the others now, or to never sleep a site.
- Floating video: a toolbar button appears while a video plays, and video right-click menus have "Float video". A playing video with sound also floats by itself when the tab is left, and returns when the tab is opened (setting in the Privacy Center).
- Clear one site: the Privacy Center removes everything one site saved in the Space (cookies, storage, cache, all its subdomains), now or each time its last tab closes. Its open pages are closed first so they cannot save the data again, then reloaded.

## Whole-browser bug round (2026-12-12)

- Downloads: files that sites open in a new tab or window (`target=_blank`, `window.open`) now save, and the empty tab they leave closes itself. The toolbar button counts running downloads; the panel has "Show in folder". Downloads cut off by closing LEVI show as stopped. Private windows keep their list in memory only.
- Saving: writes to one JSON file now run one at a time with a retry. Overlapping writes failed with EPERM on Windows and could lose history and download entries.
- Sign-in: Google's page opened two Windows passkey dialogs by itself, because Electron turns a background passkey request into a full dialog. `electron/page-preload.cjs` (now `electron/page/preload.mjs`) reports that background mode as unavailable; a passkey the person chooses still works.
- Pages: "Copy" buttons, full-screen video and pointer lock work (all permissions had been refused). PDFs, `blob:` pages and `srcdoc` frames open. Added a right-click menu, zoom, print, F5, F11, Ctrl+Tab, Ctrl+Shift+T and working Alt+Left/Right. Added site icons, a "Leave this page?" question, tabs that close themselves, and an error card for a crashed page. `mailto:` and `tel:` links ask before opening another app.
- Keyboard: Ctrl+L, Ctrl+T and similar now move typing to the toolbar; before, keys still went to the page.
- Toolbar: own search engine menu instead of the system dropdown, drawn icons so every button is centred, messages moved to the tab strip (pages covered them), and a still of the page behind open panels instead of a blank area.
- Spaces: the storage path moved from the cards to Space settings, with "Open folder". "Manage Spaces" works again (it used a variable that did not exist).

## Search, Home, sign-in pop-ups and "get Chrome" prompts (2026-12-11)

- Typed words such as `claude` now search with the selected engine. The installed Dec 8 build had turned them into `https://claude/`. The resolver fix was already in the working tree; `claude` is now covered by a test.
- Home opens the start page of the selected search engine (it was always DuckDuckGo). Changed again on 2026-12-12: Home is now LEVI's own start page.
- Pop-ups: a pop-up the person caused (a click or key press within 5 s) now opens even while pop-ups are blocked, as in Chrome. `new-window` requests open a real window owned by the Space, which shares its session, keeps `window.opener` and shows the site's address in the title. Other opens become LEVI tabs that keep `window.opener`. Fixed an inverted per-site rule ("Allow pop-ups on this site" used to block) and the referrer host lookup. Removed leftover debug logging (`agentLog`).
- Content pages get a stock Chrome user agent. Electron's default UA made google.com show "Download Chrome" and can make Google refuse sign-in.
- Verified on an isolated copy (`LEVI_DATA_DIR` in scratch): claude.ai, "Continue with Google", opened Google's sign-in pop-up with its opener present. A pop-up with no click was blocked. google.com showed no Chrome promo with the new UA (it did with the old one).

## Electron migration and Windows release verification (2026-12-08)

- Replaced the active Tauri/Wry/WebView2 runtime with Electron and its bundled Chromium engine. Alpha, Beta, and user-created Spaces each use a separate persistent Chromium partition; private windows use temporary partitions.
- Implemented the browser chrome, tab navigation and session restore, history, bookmarks, downloads panel and folder selection, Privacy Center, tracker filtering, cookie controls, website permissions, and private browsing. Security boundaries include a sandboxed preload bridge, context isolation, disabled Node integration, navigation allowlisting, and denied popups/permissions by default.
- Built and installed the per-user Windows x64 NSIS installer, then tested the installed executable against live external websites. The packaged-only blank-window issue was traced to root-relative Vite asset URLs under `file://`; relative asset URLs fixed it.
- Live checks passed in the installed build: Google, YouTube, GitHub, HTTP example.com, address-bar search using selected Bing, independent Google and YouTube tabs, Back, Forward, and Reload. A deliberately invalid host displays a useful DNS error with Retry.
- Fixed a download/navigation state bug. Chromium can report `ERR_ABORTED` or `ERR_FAILED` when a main-frame attachment response is handed to the download manager. LEVI now correlates the download event with the active tab and restores the committed page/history state instead of showing a false page error. A real HTTPBin attachment completed as `levi-attachment-final.txt` (136 bytes) with no error card in the final installed build.
- Automated checks passed: `npm run typecheck`, `npm run lint`, `npm test` (4/4), and `npm run build:win`. `npm audit --omit=dev` reports no production advisories; the full tree has 8 moderate and 0 high/critical advisories, all in build tooling.
- Final release artifacts: `release/LEVI-0.1.0-win-x64.exe` (122,737,722 bytes) and `release/LEVI-0.1.0-win-x64.zip` (156,095,295 bytes). They are unsigned; no SmartScreen reputation or publisher signature is established.
- Built `release/linux/LEVI-0.1.0-linux-x86_64.AppImage` (128,688,942 bytes) under Ubuntu 26.04 WSL; file inspection confirms an x86-64 Linux ELF, but it was not launched. The DEB stage failed with a WSL network `RequestError`/`AggregateError` after FPM downloaded, so DEB and RPM artifacts were not produced. Native Ubuntu CI now installs RPM tools before building all three formats and still needs to run.
- Live browser checks used `LEVI_DATA_DIR` under `.local-test-data-navigation-final`; the download destination was isolated there too. The ordinary installed user data and other browser profiles were not changed.

Entries below this release record document earlier Tauri-era milestones and manual checks; they are retained as project history.

## Standalone-browser architecture assessment (2026-12-07)

- Completed the initial repository and dependency audit requested in the standalone, cross-platform, privacy-first browser brief. Findings, the current architecture diagram, engine comparison, recommendation, platform requirements, privacy design, release estimates, risks, and approval-gated roadmap are in [the architecture assessment](docs/ARCHITECTURE_ASSESSMENT.md).
- Historical recommendation at assessment time: evaluate Electron as the current production baseline and keep Tauri 3/CEF as a lower-migration candidate only after its alpha APIs stabilize and Windows Chromium sandboxing is available. The implementation has since migrated to Electron.
- The assessment was advisory only; subsequent implementation and verification are recorded above.

## Redesign: neo-brutalism with glass (2026-12-07)

Branch `wip/week1-stabilize`. Not committed.

- **Direction chosen by the user:** B · Frosted Brutal, with a custom title bar. The three mockups are in `artifacts/redesign/browser-mockups.html` with screenshots `option-*.png`. Final app screenshots are `artifacts/redesign/final-*.png`.
- **Three themes, switchable at runtime and saved:** Frosted Brutal (default), Sticker Lab and Night Glass. Switch them with the ◐ button in each Space toolbar or in the launcher's Theme card. A *Motion effects* switch turns the animations off; the system's reduced-motion setting does the same. Theme and motion are saved in localStorage (`levi-theme`, `levi-motion`). The launcher and every Space window share one WebView2 profile, so a change in one window repaints the others at once.
- **A colour for each Space** runs through:
  - the Space chip and active tab;
  - the site pill, load bar and Search button;
  - a 4px frame round the page;
  - the moving colour backdrop;
  - Night Glass shadows;
  - the launcher card.

  Change it from the Space menu (chip ▾), from the swatches on each launcher card, or in the Add/Edit Space dialog. All three offer 8 swatches plus any colour. It is stored as the Space's existing `accent`. `--space-fill` lightens the chosen hue until black text on it reaches 7.5:1, so any colour stays readable. The launcher now also listens for `browser:profiles-changed` (it didn't before), so a recolour from a Space window shows there too.
- **Custom title bar.** Space windows and the launcher have no Windows title bar. Minimise, maximise/restore and close sit at the right of the tab strip, and the empty strip drags the window. The old Space-window menu, whose only job was Ctrl+L, was removed; the toolbar and the page shortcut hook already handle Ctrl+L. `CHROME_HEIGHT` is now 102 (46 tab strip + 56 toolbar). A non-maximised page is inset by `FRAME` = 4px on the sides and bottom (`content_bounds` in main.rs).
- **Window edges.** Tauri attaches its borderless-resize helper only to a window's main webview, and Space windows are built from child webviews, so `edgeResize()` in `appearance.ts` starts the native resize from the toolbar surface's edges.
- **New-tab page:**
  - a glass hero with a big search;
  - this Space's bookmarks as tiles;
  - the *Open Spaces* list (tab counts, refreshed every 5 s; click to open a Space);
  - Restore last session;
  - shortcuts.
- **Alive:**
  - buttons lift on hover and press flat on click;
  - tabs pop in and fold away;
  - the favicon becomes a spinner and a bar sweeps along a loading tab;
  - a load bar in the Space colour runs along the toolbar;
  - a glass sheen, a pulsing live dot, the star pop, a tab-count bump and toasts.
- **Other fixes found on the way:**
  - The Add/Edit Space dialog now hides the page while it is open. A loaded website used to cover it.
  - The danger red is darker (#A11B1B), so *Clear history* is legible.
- **Fonts:** Bricolage Grotesque, Instrument Sans, Unbounded and JetBrains Mono (OFL), bundled from `@fontsource-variable/*`, so the CSP needs no change. New styles are in `src/neo/` (tokens, chrome, launcher, dialog) and `src/appearance.ts`. The old `levi-theme.css`, `levi-carbon.css`, `browser.css` and `style.css` are no longer loaded by the launcher or the Space windows. Only the probe pages still use them.
- **Checks passed:**
  - `npm run build` (tsc, vite, one stylesheet per page);
  - `npm run lint`;
  - `cargo fmt --check`;
  - 36 Rust tests, including the new `pages_sit_below_the_toolbar_and_inside_the_frame`;
  - clippy (the same 2 older warnings).
- **Self-test copy** (`com.levi.browser.selftest`, separate data folder, driven over CDP):
  - launcher, Space window, two pages, a new tab, Space menu, recolour, Library, tab search and the theme panel all work;
  - a theme picked in the launcher repainted the Space window;
  - the theme was still set after closing with the new ✕ buttons and reopening;
  - dragging the left edge over a loaded page resized the window (1120 → 1040).
- **Contrast audit:** every visible text node, in every theme, in both windows, measured against the page colour and each backdrop colour. Minimum 7.6:1 (10.2:1 on the new-tab page). No text under 13px.
- The real Alpha/Beta data and `com.levi.browser.foundation` were not touched. `%LOCALAPPDATA%\LEVI\ecosystem` was backed up before testing and restored afterwards; the hashes match.

## Ecosystem bridge v1 (2026-11-22)

Same branch, `wip/week1-stabilize`, commit `d9f75da`.

- Publishes `%LOCALAPPDATA%\LEVI\ecosystem\browser.json` (schema 1: version, executable, launch syntax, Spaces) atomically at startup and after a profile is created or renamed. LEVI Command Center reads it to offer "Open in Space".
- Accepts `--space <id> --open <url>` on the command line. Only local processes can pass arguments, so websites can't trigger it. URLs must be http/https without credentials, and the Space must exist.
- `tauri-plugin-single-instance` forwards a second launch to the running Browser instead of starting another process on the same WebView2 folders. A second launch without a request brings the profile manager forward.
- Requested pages wait in a per-Space queue until that Space's chrome takes them (`browser_take_launch_urls`, chrome-label checked). The chrome reuses an empty first tab; otherwise each page gets a new tab.
- **Checks passed:** 26 Rust tests (5 new), `npm run build` (with `tsc`), `npm run lint`, `cargo fmt --check`, clippy (2 older warnings).
- **Not verified:** a native run that receives a launch request from Command Center, and single-instance forwarding with a real second launch.

## Week 1 stabilization (2026-11-22)

Branch `wip/week1-stabilize` (local; not pushed). It starts from `a80f217`, a snapshot of all previously uncommitted work (profile management, LEVI theme, tab work). `artifacts/` screenshots stay untracked.

- **New profiles can receive browser events.** `capabilities/browser-chrome.json` listed only `chrome-alpha` and `chrome-beta`, so a profile created with "Add Profile" (chrome label `chrome-p-…`) had its `listen()` calls rejected, `refresh()` never ran and the tab strip stayed empty. It now matches `chrome-*`; website content webviews are labeled `content-*` and stay excluded. A Rust test checks generated labels against the capability file.
- **Log files without browsing history.** Navigation diagnostics now go through `tauri-plugin-log`. Failures log as warnings; success events, which can name a website host, log at debug level. The rotating file in `%LOCALAPPDATA%\com.levi.browser.foundation\logs` keeps info and above only, so visited hosts are never written to disk. Debug builds still print the diagnostics to the console.
- **Type-checking and lint.** Added TypeScript 7.0 (same as Command Center) with a strict `tsconfig.json`, oxlint, and `typecheck`/`lint` scripts; `npm run build` now type-checks first. The first check found an unused `navigationState` variable and `profileMenu.hidden` (typed `boolean | "until-found"`) passed as a boolean; both are fixed.
- **Repository hygiene.** `.gitattributes` (LF everywhere; no files changed) and a GitHub Actions workflow on `windows-latest`: `npm ci`, type-check + build, oxlint, `cargo fmt --check`, clippy, `cargo test`.
- **Checks passed:** `npm run build` (with `tsc`), `npm run lint`, `cargo fmt --check`, 21 Rust tests. Clippy shows the 2 existing style warnings.
- **Not verified:** creating a new profile in the native app and seeing its tab strip load (the fix is confirmed against Tauri 2.12's capability rules and by test, not by a native run), and the CI workflow on GitHub (branch not pushed). The audit's history, popup, download and session-restore items are not part of this milestone.

## Premium desktop UI and profile management update (2026-11-17)

- Updated Browser chrome tokens to Gunmetal Black `#1C2126`, Lunar White `#F4F4F0`, and Neon Lime `#C7F000`; the same values are used by Command Center. Native website WebViews remain separate and are not themed or injected.
- The former two-card Alpha/Beta landing view now reads the local saved profile catalog. Alpha and Beta keep their established profile IDs and existing WebView2 directories. New profiles use distinct `profiles/<id>` directories, created only when website content is first opened. Profile creation and metadata changes notify all open Browser chrome windows to refresh their menus.
- Added local profile creation and metadata editing, a profile switch menu in browser chrome, clear local-storage isolation copy, and a validated append-only JSONL profile catalog under the app's local-data directory. No profile deletion is exposed. No Alpha/Beta data directories were removed, moved, or reset.
- Removed the redundant visible search-engine label above the selector. Inspected pointer styles: only ordinary interactive-control cursors are used; no custom cursor asset or JavaScript cursor overlay is present.
- `npm run build` passed; `cargo test` passed (20 tests), including profile persistence and malformed persisted-ID rejection; `cargo fmt --check` and `cargo build` passed. `npm run lint` is not available in this repository. Native profile-menu interaction and new-profile creation remain pending hands-on visual verification. Existing Mission 002B.1b native multi-tab lifecycle checks remain explicitly unverified as recorded below.
- No commit or push. The app identifier, Vite port, Alpha/Beta UDF paths, and native WebView architecture are unchanged.

## Current milestone

**Mission 002B.1b — Native multi-tab implementation complete locally; awaiting manual verification and review.**

### Shared LEVI Design System V2 — Browser foundation (2026-11-15; superseded palette)

- At that milestone, `src/levi-tokens.css` used Electric Black `#080B12`, Electric Navy Blue `#1646A0`, and Electric Crimson Red `#DC2638`. The active palette was replaced on 2026-11-16 by the Gunmetal/Lunar/Lime palette documented above.
- Applied the shared system to Browser chrome, active/inactive tabs, address controls, launcher, empty state and local profile inspection page. Crimson marks the active tab and primary launcher action; the lighter blue accent is used for navigation/focus; Electric Navy anchors surfaces.
- Added restrained layered card shadows, hover/press feedback, explicit keyboard focus and reduced-motion handling. External website WebViews are not styled or injected.
- Frontend production build passed. Rust tests (16), Rust formatting check and `git diff --check` passed in this session. Native visual inspection of the updated palette is still pending; the desktop automation input-geometry failure prevented controlled profile interaction. Mission 002B.1b multi-tab native verification remains incomplete, as listed below.
- No commit or push. Command Center has equivalent tokens and theme overrides in its own repository; the two repositories remain independent.

Phase 1 review update (2026-11-16): added shared semantic aliases for backgrounds, surfaces, text, borders, focus, buttons, status, shadows and interaction timing while retaining the existing token names. The tab strip now supports horizontal overflow and scrolls the active tab into view. `npm run build`, 16 Rust tests, `cargo fmt --check`, `cargo build`, and `git diff --check` passed. Existing Browser launcher screenshot artifacts were inspected. The two-profile event-target fix, full native multi-tab lifecycle matrix, resize behavior and post-restart tab behavior remain unverified; see the checklist below. No native website/profile verification was repeated in this review.

### Mission 002B.1b — Native multi-tab implementation

- Connected the Rust `BrowserRegistry` to genuine per-tab native Tauri/Wry website WebViews. Each tab has a collision-checked stable ID/label, generation-aware creation lifecycle, independent URL/history/loading/error/title state, and its own profile-scoped WebView surface.
- Alpha tabs reuse the existing Alpha WebView2 user-data directory; Beta tabs reuse the existing Beta directory. No profile directories were cleared or changed. Website WebViews remain outside browser-chrome capabilities, and uncontrolled popup/new-window requests are denied.
- Added a horizontal tab strip with new/select/close controls, active-tab styling, page-title labels, loading state, and a fallback glyph. Selecting and closing tabs hides/shows native WebViews; closing the final tab leaves the profile window open with an empty new tab.
- Per-tab Back, Forward, Reload, Stop and address navigation target stable tab IDs. Native callbacks carry tab generation and stale callbacks are ignored. Browser operations are serialized; registry locks are not held over native WebView operations. One resize listener is registered per profile window.
- Navigation and tab-state events include the owning profile ID. During a two-profile native session, cross-profile events reached frontend listeners and were ignored by the profile-ID guard. The cause was confirmed in the locked Tauri 2.12.5 and `@tauri-apps/api` event code: frontend `listen()` defaults its target to `Any`, while `emit_to(EventTarget::webview(chrome_label), ...)` targets the correct chrome. Both browser listeners now specify their own `Webview` target label (`chrome-alpha` or `chrome-beta`); the profile-ID guard remains as defense in depth. This API-level cause and source change are verified by code inspection, but the isolation fix still needs native two-profile retesting.
- Automated tests: 16 Rust tests passed, including generated ID/label collision checks, per-tab navigation, profile ownership/isolation, active/inactive/final closure, generation invalidation, creation retry/stale completion, and existing URL validation.
- `npm run build`, `cargo test` (16 tests), `cargo fmt --check`, `cargo build`, and `git diff --check` passed. Native desktop launch was visually observed: Alpha chrome rendered, a real Example Domain page rendered in a second native tab, a new empty tab hid the previous content, switching back restored the website, and closing an inactive tab preserved the active page. Existing local storage probe pages rendered in native Alpha and Beta tabs: Alpha showed `ALPHA-LOCAL-7C2A`, Beta showed `BETA-LOCAL-91DF`, and a second Alpha tab showed Alpha's marker. Cross-profile event mismatch was reproduced in the frontend console and ignored after the profile-ID guard was added. These are direct manual observations, not automated integration tests.
- Earlier manual observations covered native Alpha rendering, Alpha tab switching and inactive-tab closure, and local storage markers in Alpha and Beta. New final-verification checks could not be performed: the Windows desktop-control service returned `coordinate input geometry is unavailable` when attempting to activate Beta from the launcher. The test launcher was closed normally. Not yet verified: Beta's required three-tab switching/closure sequence, rapid create/close stress in both profiles, independent Back/Forward/Reload/Stop across tabs, profile close/reopen with multiple tabs, post-fix native cross-profile event isolation, and 1/3/5/10-tab resource measurements. No automated native WebView integration suite exists.
- Changed files for this milestone: `src-tauri/src/main.rs`, `src-tauri/src/tabs.rs`, `src/browser.ts`, `src/browser.css`, and this document. Work is uncommitted and unpushed.
- Next step: user-assisted manual verification using the checklist in the completion report. Do not start Mission 002B.2 until review and approval.

### Manual verification checklist — Mission 002B.1b

1. Open Alpha and create five tabs with `+` or Ctrl+T; navigate each to a distinct harmless page.
2. Switch through every tab and confirm only the selected page is visible and each tab restores its own title, URL and page state.
3. On at least two tabs, navigate between two URLs and exercise Back, Forward, Reload and Stop independently.
4. Close an inactive tab, then close the active tab; confirm a neighboring tab is selected. Close the final tab and confirm the profile window remains open on a blank new tab.
5. Resize, minimize and restore the profile window; confirm the content viewport remains below the chrome.
6. Repeat in Beta. Use a harmless local storage marker page if available to confirm same-profile tabs share state while Alpha and Beta remain isolated. Do not use real account credentials.
7. If practical, record process memory at 1, 3, 5 and 10 live tabs and note switching responsiveness. Avoid opening 10 tabs if system pressure becomes noticeable.
8. Close and reopen each profile, verify its native window and profile directory remain intact, and report any WebView2 errors. Tabs themselves are currently process-local and are not restored after restart.

### Mission 002B.1a — Registry model

- Added a Rust `BrowserRegistry` with profile lifecycle, ordered stable tab IDs, active-tab selection, per-tab WebView labels, metadata, and independent navigation state.
- Added model operations for initial profile tabs, adding/selecting/closing tabs, neighboring-tab selection, creation lifecycle, profile close/removal, ownership validation, and stale-tab callback rejection.
- Wired the existing Alpha/Beta navigation store to each profile's initial registry tab. Existing native windows and single website WebViews remain unchanged; additional native tabs and UI are not implemented in this milestone.
- Alpha and Beta retain their existing WebView2 data-directory mapping. The registry is process-local and does not persist tabs across application restarts.
- Automated Rust tests: 12 passed. `npm run build`, `cargo fmt --check`, `cargo build`, and `git diff --check` passed. Native UI verification for additional tabs is not applicable because native multi-tab creation is explicitly out of scope.
- Changed files: `src-tauri/src/main.rs`, `src-tauri/src/tabs.rs`, and this progress record.
- Next task, only after approval: Mission 002B.1b — native child WebView lifecycle and tab UI integration.

## Architecture

Electron + bundled Chromium. Each Space uses its own persistent Chromium session partition, with browser chrome in a sandboxed renderer and website pages in separate `WebContentsView` tabs. Temporary private windows use non-persistent partitions. See [architecture](docs/ARCHITECTURE.md).

## Historical verified results — Tauri foundation

- Mission 001 Windows proof: Alpha and Beta rendered in native WebView2 windows with separate `localStorage` and cookie markers (`ALPHA-LOCAL-7C2A` and `BETA-LOCAL-91DF`). No cross-profile leakage was observed on the local probe origin, and values persisted across close/reopen and app restart.
- Mission 002A frontend production build passed, including separate Alpha and Beta browser chrome pages.
- Mission 002A Rust tests pass for HTTP/HTTPS, scheme-less domains, configured HTTPS search URLs, and unsupported/malformed scheme rejection.
- Native screenshots confirm the launcher and Alpha browser chrome render in actual Tauri/WebView2 windows.
- The first native URL submission exposed a blocking child-webview creation path; the navigation command was changed to async.
- User-reported native verification: Alpha visibly rendered `https://example.com` and Wikipedia; address synchronization, Back, Forward, Reload and Home worked. These are manual results, not automated tests.
- User-reported profile verification: Alpha and Beta retained their distinct localStorage and cookie markers after application restart. These are manual results, not automated tests.
- User-reported Mission 002A.3 lifecycle verification: Alpha and Beta each closed and reopened within the same running application, began with fresh navigation state, and left the other profile unaffected. These are manual results, not automated tests.
- Final automated verification: `npm run build`, `cargo test` (5 passed), `cargo fmt --check`, `cargo build`, and `git diff --check` passed.
- The retained Mission 002A.2 Rust log records Alpha child-WebView creation/show, navigation start, page-load completion and state-event emission. It does not capture frontend DevTools event receipt or Beta navigation.
- Mission 002A.3 resets process-local navigation state when a profile window is destroyed, guards the closing interval, and returns empty state when no content WebView exists. Automated store lifecycle tests pass; native behavior remains user-reported rather than automatically tested.
- Vite development server remains pinned to `127.0.0.1:4173` with strict port selection.

### Mission 002A.2 — Manual verification diagnostics

- Added redacted `[LEVI_DIAG]` Rust events for navigation invocation, URL validation, child-WebView creation/reuse/show, parent-window visibility, navigation start, page-load start/finish, and address-state event emission/failure. URL diagnostics include scheme and host only; paths, queries, page contents and credentials are not logged.
- Browser chrome logs when the state listener is ready, when an address-state event arrives, and when the navigation invoke resolves or rejects. Initial state is queried only after listener registration completes.
- The diagnostic log contains Rust stderr events; frontend listener-receipt messages are available only in the WebView DevTools console. A visible address-bar update remains the user-facing confirmation.
- Native behavior and Alpha/Beta storage isolation have user-reported manual verification; there is no automated Tauri/WebView integration suite. Keep this distinction when reporting results.

## Mission 002A implementation

- Editable address field with Enter submission and Ctrl+L focus shortcut.
- HTTP and HTTPS support, automatic HTTPS for unschemed domains, and search queries sent through a configurable DuckDuckGo, Google or Bing search URL.
- Back, Forward, Reload, Stop and Home controls, with disabled states based on tracked top-level navigation.
- Native WebView2 website content in a separate child webview, attached to the existing Alpha or Beta UDF. Empty state and local chrome remain separate from website content.
- Loading feedback, Rust validation errors, and WebView2's built-in network error document.
- Rust caller-label checks restrict browser control commands to the local shell or matching local browser chrome.

## Limitations and pending verification

- No automated test verifies actual WebView pixel rendering or Windows window lifecycle; those results are user-confirmed manual checks.
- WebView2's built-in network error page is shown for load failures; Tauri's current page-load hook does not expose a structured network error reason.
- Back/forward tracking follows top-level navigation and does not observe same-document SPA `history.pushState` changes.
- Multi-tab UI and native surfaces are implemented locally; full manual stress verification is pending. Tabs are process-local and are not restored after an application restart. Native favicon extraction and structured WebView2 network failure reasons are not available in the current integration, so the tab strip uses a fallback glyph and page failures rely on WebView2's error document.
- Downloads, permission prompts, bookmarks, persistent browser history, crash recovery and Command Center integration remain out of scope.
- `npm run lint` is not configured. Resource measurements remain indicative rather than controlled. Automated regression coverage for Alpha/Beta storage isolation remains absent. See [verification](docs/VERIFICATION.md).

## Recovery and source control

- Previous Git baseline: `6612b0175cc01fe2b80d6cef162ad967cee642ce` (`chore: establish LEVI Browser baseline`).
- GitHub owner: `Pragadeesh-asp`.
- GitHub repository: [https://github.com/Pragadeesh-asp/levi-browser](https://github.com/Pragadeesh-asp/levi-browser); previously verified private, owned by `Pragadeesh-asp`, default branch `main`.
- Remote: `origin` → `https://github.com/Pragadeesh-asp/levi-browser.git`.
- Branch: `main` tracks `origin/main`.
- Mission 002A was committed and pushed as `a19432fda30344f3da7a62400ddf36a8bddc17bc`. Mission 002B.1a was committed and pushed as `5c6d0cffb3855f92954b86a513527b3a311dc3d0`. Mission 002B.1b is currently uncommitted and unpushed.
- Retained Alpha/Beta test UDFs are outside this repository under `%LOCALAPPDATA%\com.levi.browser.foundation\profile-isolation-lab\alpha` and `...\beta`; they were not moved, deleted or reset. The app-local `EBWebView` directory remains untouched.
- Next task: complete the user-assisted Mission 002B.1b manual matrix and review this uncommitted milestone. Do not start Mission 002B.2 without approval.

## Checkpoint rules

Follow [DEVELOPMENT_RULES.md](DEVELOPMENT_RULES.md). Stage and review a milestone's exact files, run relevant verification, update this document, commit the verified milestone, and push only after it is complete and verified. Keep secrets, local databases, generated output, and all WebView2 profile/session data out of Git.

## LEVI visual foundation update (2026-11-16)

- Applied the shared Electric Black (`#080B12`), Electric Navy Blue (`#1646A0`) and Electric Crimson Red (`#DC2638`) semantic design tokens to browser chrome and added a shared typography scale.
- Increased browser chrome readability for the address bar, tab labels and controls. These styles do not affect website content rendered in native WebViews.
- Existing native multi-tab and Alpha/Beta storage architecture was preserved. No browser assistant or page-content collection was added; adding a panel over native website WebViews needs a separate bounds/lifecycle design to avoid covering or intercepting page content.
- `npm run build` passes. Native visual interaction, layout at normal Windows scaling, motion/focus behavior and the outstanding Mission 002B.1b lifecycle/stress checks remain unverified in this update. No commit or push was made.

## Electron address-bar search fix (2026-12-09)

- Ported the attached address-bar intent into the active Electron implementation; the archive's Tauri patch was not applied because `src-tauri` is not the production browser path.
- Updated URL/search classification to preserve configurable HTTPS search providers, open recognized public domains directly, use HTTP for localhost and IP literals, search common non-domain dotted text and invalid ports, and reject unsafe explicit schemes and credential-bearing URLs.
- Repaired stale saved search-engine settings in the renderer and added a brief selected-engine search message.
- Expanded address resolver regression coverage. `npm test` (7 passing), `npm run typecheck`, `npm run lint`, `npm run build`, and `git diff --check` pass.
- An Electron smoke run reached the launcher using an isolated temporary profile. Desktop automation could inspect the window but could not deliver click/key input, so the address bar and external page rendering still need a manual end-to-end check. The test instance and Vite server were closed; normal user profile data was untouched.

## Address-bar suggestions (2026-12-09)

- Ported the attached Tauri-only suggestion feature into Electron: the dropdown shows the default open/search action, this Space's bookmarks/history, and optional results from the selected built-in search engine.
- Added Enter, arrow-key, Escape, mouse selection, stale-response protection, and ARIA combobox/listbox state. The typed search remains the default until a suggestion row is selected; exact saved site-name matches can open that site.
- Remote suggestions use only the fixed DuckDuckGo, Google, or Bing endpoints, with omitted credentials, no redirects, a 2.5-second timeout and a 64 KiB response cap. Address-like, email, path, long-number, long-token and secret-like text is not sent. The dropdown discloses the selected engine and has a persistent off switch; Private windows always keep remote suggestions off.
- Added 9 suggestion tests for local ranking/deduplication, privacy filtering, endpoint allowlisting, response parsing, redirects and oversized bodies. `npm test` (16 total), typecheck, lint and production build pass.
- No live suggestion request was made during testing; provider fetch behavior was tested with local mock responses. Interactive Windows address-bar testing remains unverified because desktop input automation did not accept input in the previous smoke run.

## Fifteen everyday bugs (2026-12-14)

- Back and Forward stay inside the page engine, so scroll position, typed text and a page's own state survive. Reloading a page that answered a form asks first.
- Open tabs are saved as they change, so a crash keeps them; window size and place are remembered per Space.
- Undecided permissions read as "not decided", and location asks. Screen sharing, site logins (HTTP Basic) and `prompt()` use a small LEVI window (`ask.html`, `electron/ask.mjs`).
- Two downloads with one name, the stuck download badge, http-only sites, raw error texts, the address while loading, the narrow address bar and 204 answers are fixed.
- `npm test` (42), typecheck, lint and an automated run of every item on a separate packaged copy pass.

## Password manager (2026-12-14)

- Each Space has its own encrypted logins (`electron/vault.mjs`, `electron/passwords.mjs`, `electron/hello.mjs`). The page script (`electron/page/logins.mjs`) finds sign-in fields; LEVI's own box (`fill.html`) fills or offers to save; the Passwords window (`passwords.html`) lists, edits, checks, makes, imports and exports.
- Windows Hello or a master password guards showing, copying, changing and exporting.
- `npm test` (50), typecheck and lint pass. Saving, updating, filling, two-page logins, strong passwords, frames, pop-ups, shadow DOM, keyboard use, private windows, import, export, the locks and a damaged store were run on a separate packaged copy with made-up logins.

## Tools menu, shortcuts, gestures, adult sites (2026-12-14)

- The toolbar keeps AI, theme, downloads, private window and one Tools menu (`src/tools-menu.ts`), which names and explains the other features. F1 lists every shortcut and gesture.
- New: Ctrl+1-9, Ctrl+N, Ctrl+Shift+N, Ctrl+wheel, mute button on tabs, mouse gestures (`electron/page/gestures.mjs`).
- Adult sites are blocked everywhere and searches are strict (`electron/adult.mjs`).
- `npm test` (52), typecheck and lint pass; checked on a separate packaged copy.

## LEVI's own questions (2026-12-14)

- Website permissions, opening other apps, sending a form again, deleting a login, exporting passwords and allowing adult sites ask in LEVI's own window (`ask.choose`). Closing a permission question decides nothing; the same page can't ask again.
- A refused Google sign-in and protected video are explained, with Microsoft Edge as a way out.

## Version 0.2.0: ads, updates, import, skins (2026-12-14)

- Ads: the uBlock Origin and EasyList lists, compiled in a process of their own (`electron/filters.mjs`, `filter-worker.mjs`, `page/ads.mjs`), with video-ad scripts and a switch for each site.
- Spaces page: small two-shade tiles with the initial in the middle, the name below and an Edit button.
- Skins with their own picture and mascot: Night Watch, Last Dawn, Neon Arcade (`src/scenes.ts`).
- Bookmarks: import from Chromium browsers or a file, and export (`electron/import.mjs`).
- Updates: `electron/updates.mjs`, from the GitHub releases of this repository.
- Google and protected video: a Microsoft Edge window that belongs to the Space (`electron/edge-window.mjs`).

## Version 0.2.1: newer engine, memory and storage (2026-12-15)

- Electron 45.7.0, with fixes from Chromium and V8.
- Memory and storage, off by default (Tools): figures in the tab bar, a card for the tab under the mouse (`usage.html`, a see-through view above the page), and lines on the Spaces page. `electron/usage.mjs`, `usage-sums.mjs`, `src/usage.ts`, `src/usage-card.ts`. A process that several tabs share is split between them.
- A first download of the ad lists that fails is tried again after a minute.
- YouTube no longer freezes for seconds while ads are blocked: the scripts of a page now share one store (`pageScript` in `electron/filters.mjs`). Before, each wrapped the one before it and the work doubled eight times.
- LEVI no longer freezes behind an error box when a server hangs up during one of its own downloads. These now use the page engine's network, in a session of their own.

## Version 0.3.0: prompts, limits, and LEVI for Android (2026-12-15)

- Prompts that wait (`electron/prompts.mjs`, `electron/queue.mjs`, `src/prompts-ui.ts`): a list under Tools. LEVI opens claude.ai in the right Space, fills in the next prompt and stops; the person presses Send. Its state (waiting, opened, sent) follows the page.
- Claude's limits (`electron/limits.mjs`, `electron/page/claude.mjs`): the notice on open claude.ai pages and the usage page give the time a limit ends. A chip in the tab bar counts down, and a notification says when Claude is ready again.
- Works alone or with LEVI Command Center: both read and change the same files in `%LOCALAPPDATA%\LEVI\ecosystem`, one at a time.
- Fixed: with LEVI already running, "Open in Space" from Command Center opened the Space picker, because Chromium reorders the arguments of a second start.
- Android app in `android/`: Spaces, tabs that sleep, memory per tab, storage per Space, ad blocking with uBlock Origin, and the same prompts and limits, on that phone only.
- Tested against a stand-in for claude.ai with the same kind of editor. Not tested on the real, signed-in site, where the wording of a notice may differ.

## Windows Space cleanup and browser QA

Persisted cleanup intent before removal, guarded the deletion dialog, clarified attachment navigation logs and removed the lock indicator on failed loads. Installed the local build and verified 102 loaded fixture pages with default renderer settings. See LEVI-QA-followup.md for scope, memory measurements and remaining device tests.

## Windows adaptive sleeping

Added Auto and verified 111 public documents, draft retention and 24 rapid wakes. See LEVI-memory-QA.md for matched memory results and limits of the interrupted and shortened stability runs.

## Windows Space chooser and extension import

Set the packaged window icon explicitly and checked its Windows icon handle. Verified 58px Space squares and a 300px square mascot with five Spaces and with 16 extra test tiles. Added local Chrome extension ID/version folder import through permission review. A synthetic manifest passed staging and multiple versions required selection. Direct Web Store installs and full Chrome API compatibility remain unavailable. Build, lint and 76 tests passed.

## Windows launcher and Space tools preview

Added collapsible Skins, a themed Space picker, Space tools, extension compatibility checks and Windows update handling. Updated Electron to 45.8.2. Packaged Windows build restored 18 tabs from a forced QA exit. See WINDOWS-SPACE-TOOLS-QA.md for usage, test results and limitations. No Android source changes.

## Browsing Tools and Space imports

Moved Space controls out of the launcher and into the browser Tools menu. Added compact bookmark tiles, per-save scope, bookmark import and authenticated encrypted login copy. Verified the Windows package with five isolated Spaces, 77 unit tests, lint, build, typecheck and the synthetic encrypted import script. See WINDOWS-SPACE-TOOLS-QA.md. Windows Hello remains unverified on a real user account.

## Windows 0.3.3

Prepared the Windows-only release from 086ca01 with direct Setup and portable links, updater metadata and checksums. The packaged build displayed 0.3.3 and loaded SQLite over HTTPS. The shared bookmark option worked in an isolated QA profile. Lint, production build and 77 unit tests passed. Android remains on its separate 0.3.2 release.

## Windows Electron optimization and Space tools (2026-12-22)

- Paused WebView2. Deferred sleeping and restored views, batched tab messages, reused sleeping controls and reduced background polling. Measured 111 live loads and 12 wakes on each build. See docs/ELECTRON-111.md for the tradeoffs and separate session restore check.
- Highlighted Space tools in Tools, replaced accordions with nine selectable sections and added Pulse metric cards. Packaged smoke test verified navigation and direct import.
- Verified the lime L on the actual Windows taskbar with a dedicated packaged shell identity and icon. Preserved the NSIS upgrade GUID. Built a local unsigned installer without replacing the existing installation. Typecheck, lint, build and 77 tests passed.

## Windows Electron 0.3.4 (2026-12-22)

- Paused decorative animations behind websites and in inactive windows. Reused connected sleeping tab controls, removed duplicate wake layout work and shortened automatic sleep for excess tabs in large Spaces.
- Live 111-page stress and all 12 revisits passed. Saved-session checks validated tab order and active selection. See docs/ELECTRON-034.md for CPU, memory and latency tradeoffs.
- Typecheck, lint, build, 77 unit tests and packaged Space tools navigation passed. Built Windows setup, upgraded locally with verified backup and confirmed installed files and logo. No publication.

## Android 0.3.4 local Windows-style interface
- Added the Space launcher with Floe artwork, skin picker, site assignments, compact toolbar, bookmark scope and Space tools. Added local snapshots, imports, QR sharing, host grouping, Pulse and resource limits.
- Gradle debug and release builds, release lint and 11 JVM tests passed. Verified version and signing on all three APKs. Android 14 x86_64 release loaded example.org, restored the closed page from a snapshot and reopened with the active tab after restart.
- One debug startup input timeout while packaging. No ANR observed on two signed cold launches (4741 ms and 2892 ms). Physical phones, device credentials and long sessions still need verification. Android uses app-wide locking and system password management. No publication.

## Android 0.3.5 phone layout and live trial
- Moved navigation and tab count to the phone dock, added searchable tab cards and synchronized the Space palette with Windows. Fixed the native reader channel. Added selected Space credential checks and a copy-before-delete flow.
- Android 14 debug trial passed 111/111 page checks and 12/12 revisits in 591.88 seconds. Median times were 4434 ms and 3112 ms. Up to three live sessions were observed in the test Space. An earlier emulator run was interrupted.
- Large-grid input timed out after the trial. Bounded rendering to five rows and delayed filtering. Reinstalled over the 111 saved tabs, tested SQLite search, pagination, close and wake without another app timeout. The full workload preceded this UI change.
- All 11 JVM tests, release lint, builds and three APK signing checks passed. Signed x86_64 upgraded over 0.3.4 and reopened example.org. Real ARM hardware, protected credentials and long-duration stability remain unverified. No Windows edits or publication.

## Android 0.3.6 mobile browsing and Space chooser
- Moved the website address field to the bottom and kept the active editor above the keyboard. Added start-page shortcuts, a compact Space list and a mascot inside LEVI AI only.
- Debug and release builds, release lint and 11 unit tests passed. Verified all APK signatures and checksums. Upgraded the signed Android 14 emulator app, opened its existing Space and created a mint Space. Checked skins, AI, example.org, Wikipedia and address editing. No physical phone or AI account test. No publication.

## Android 0.3.7 preview switcher
- Added viewport thumbnails in a 12 MiB in-memory cache, regular/private filters, search, bottom actions and bounded rows. Private tabs skip image capture.
- Android 14 signed x86_64 retest showed six live-site thumbnails, including sleeping tabs. Verified single and odd layouts, search, wake, closing, private window protection and updating Mozilla to MDN. Earlier GitHub interaction timed out before a system graphics crash. No new LEVI timeout or crash in the final retest with other sites.
- Release lint, 11 unit tests, three APK signatures and checksums passed. Physical phones and a fresh 111-tab preview run remain untested. No Windows edits or publication.

## Android 0.3.8 bottom Tools menu
- Replaced the full-screen menu with an expandable, skin-aware bottom sheet. Preserved existing action handlers, grouped page and Space actions, and pinned memory and Settings.
- Debug and signed release builds, release vital lint, 11 unit tests and all three APK signature and checksum checks passed. Updated selftest gestures and checked Python syntax. Full selftest and physical phones remain untested.
- Upgraded the Android 14 x86_64 emulator. Verified MDN underneath, Show all/less, drag up/down, outside tap, Back, scrolling to Shortcuts, Space tools, memory and Settings. System UI timed out at boot and recovered. No LEVI crash or ANR logged. Local screenshots in release/android038/screenshots. Windows unchanged and no publication.

## Desktop bookmarks, download details and page tools
- Added the one-line bookmark bar, moved home tiles into the search card and anchored bookmark dialogs below the star. Added live download throughput and total sizes. A download has no measured per-file upload rate.
- Added website DevTools, consent-based Google page translation, an explicit Windows Tor Browser launcher and lookup of Chrome-installed extensions by listing link or ID. Tor runs separately. No direct Web Store installation or embedded Tor network.
- Production build, lint and 77 tests passed. An isolated Electron test verified the bar and popup, opening and closing DevTools, an 8 MiB download and German Wikipedia in English. A repeat translation hit a Wikimedia rate limit. The local extension test used a synthetic Chrome profile with two versions and a simulated folder selection. Manifest V3 version 2.0 installed after review. The ad list read failed in that test. Abrupt test exits logged blocked IPC during shutdown. No change to security checks. No production installation or publish.

## Android 0.3.9 settings, bookmarks, translation and downloads
- Grouped Settings, retained the six skins and search choices, added four configurable shortcuts per Space, GeckoView translation with consent, optional Google translation, a separate Tor Browser launcher, USB debugging control and session download progress.
- Signed emulator upgrade retained the Studio bookmark tile. Tapping it opened MDN. A local 8 MiB download showed total, measured speed and percentage and saved 8,388,608 bytes. German Wikipedia prompted for permission and rendered English on-device. A cold model load outlasted the initial 20-second fallback. The final build keeps tracking slow translations and offers a manual web option. Final signed emulator retest confirmed German detection, English text after consent and restoration of the original German via Tools. The MDN shortcut persisted. Android Studio 2026.2.3 imported the app module and finished Gradle sync. Its generated Java 25 daemon configuration was left untracked.
- Debug and release builds, release vital lint, 13 unit tests and three signing and checksum checks passed. The emulator had Android System UI timeouts during boot. No LEVI ANR appeared in the inspected logs. Screenshots and APKs are in release/android039. Physical-device testing, remote inspection and launching Tor remain unverified. No publication.

## Windows 0.3.5 local upgrade
- Built the unsigned x64 installer and ZIP, upgraded the all-users 0.3.4 installation in place and confirmed the registered version and binary hashes. Verified the installed window with an isolated Space list. All 9,809 original browser and ecosystem files matched the backup after testing.
- Build, lint and 77 tests passed. Local report and screenshots in release/windows035. Bookmark actions, DevTools, a synthetic extension import, translation consent and file transfer were exercised. German Mozilla translated. Wikipedia returned a provider error. Only Tor chooser cancellation was tested.
- Open defect: the Downloads list can show stopped immediately after a successful transfer until reopened. Reproduced with resumed and unknown-length downloads. Compare final history persistence with active entry removal before public release. No publication.

### Windows navigation errors — Lost at sea
Added a local interactive water scene with draggable objects, ice, glass controls and reduced motion. Security warnings and site-provided responses retain their usual behaviour. Production build, lint and 77 tests passed. In an isolated Electron profile verified a refused connection, dragging, pause, Home cleanup and Retry after server recovery. Checked the standalone preview switches from 404 to DNS. No installer changes.

### Skin-aware Windows navigation errors
Matched all six skins with local daytime (06:00–17:59) and nighttime scenes, skin typography and high-contrast controls. Checked 12 Electron preview captures and simulated hours 05, 06, 17 and 18. Build, lint, 77 unit tests, refused navigation, Home cleanup and Retry passed. Local source only.

### Unified Windows beach scene
One beach across skins with draggable clownfish and starfish, palm trees, sand, sun, moon, meteor trails and glass controls. Verified production build, lint, 77 tests and Electron error screenshots with simulated hours, pause, Home cleanup and Retry recovery. Installed version unchanged.

### Beach typography
Bundled local Baloo 2 and Nunito with licences for offline errors, split the title colour by time and gave the floating letters individual colours. Production build, lint, 77 tests and Electron day/night captures, pause, Home and Retry passed. Installed build unchanged.
Beach scene — Added an original blue tang with animated fins and shared fish physics. Verified Electron rendering, Home and Retry, production build, lint and 77 tests.

### Windows and Android 0.4.0

The mobile browser uses a private GeckoView session for the bundled beach. On the x86_64 emulator an upgrade retained the test Spaces. A DNS failure showed the night scene, the ice button responded and Try again triggered another request. The first render was slow under host memory pressure. Both ARM packages received signature checks only. Android passed 13 unit tests.

Windows now queues confirmed links for Vault and Command Center from regular tabs. Fixed the completion race in Downloads and the wait for Home on failed navigations. Lint, production build and 77 unit tests passed. Checked both inboxes in isolation, a 4 MiB download and the installed beach in six skins, including DNS, pause, day and night, Home and recovery. Verified the installed EXE, ASAR and icon against the ZIP, updater metadata and package hashes.

### Vault desktop QA recovery on Windows

Run `node scripts/vault-qa/run-desktop-qa.cjs` from the Browser checkout with the sibling LEVI Vault checkout present. The launcher waits for Electron and holds file handles for both outputs. See `release/v040/desktop-run.log` for checkpoints. To resume after saving the example favourite, set `LEVI_QA_CHECKPOINT` to the matching temporary QA folder name and add `--resume-nav`. Recovery copies just the QA databases into a fresh temporary profile.

Six checks passed with `node --test scripts/vault-qa/qa-output.test.cjs`, including real Windows pipes. Interrupting IPC and exiting the launcher were also tested separately. Both produced failed runs with no remaining QA processes. The resumed run recovered one favourite and passed navigation, note capture and isolated login checks. Verified Vault 1.1.1 separately through its installed Windows application. No change to the released Browser binaries.

### Windows Browser 0.4.1 and local AI usage

LEVI counts text in new sends and streamed replies for eight supported chat websites in regular Spaces. Only numeric daily aggregates and Space/provider identifiers are shared with Command Center. The counter can be disabled and cleared in Prompts and limits. Tested 79 Browser checks, lint, production build, eight controlled Electron chat layouts and the two inbox actions. Verified the upgraded EXE, application archive and icon against the ZIP. The original 0.4.0 Android packages remain separate.

### Windows Browser 0.4.2 and Copilot

The signed-out Copilot check redirected to copilot.com. Recognize that exact host and alternate reply elements, and reject lookalike origins. All 79 Browser tests, lint and the production build passed. Packaged Electron tests passed on nine controlled host layouts across eight services, including counter opt-out, per-Space clearing, streaming and the Vault and Command Center actions. No signed-in chat was submitted.

### Windows 0.4.3 • bookmarks, mini chat and AI credits

The separate bookmarks strip expands under the address bar, with per-Space icons-only mode. The floating AI chat reads the visible tab using Windows OCR, previews the text and waits for the user to attach it. Eight supported chat sites can share explicit credit readings with Command Center 0.3.2. Chat estimates and credit values remain separate.

82 tests passed, along with lint and the production build. Electron QA using the packaged archive passed all 17 checks, including controlled chat and credit fixtures on nine hosts, opt-out, per-Space clearing, local canvas text recognition, seven bookmark logos, expansion, icons-only mode and both handoffs. Command Center opened Example Domain in the selected Space. Verified the installer update metadata and matched the portable ZIP’s EXE, application archive and icon to the packaged build. Actual signed-in credit layouts remain provider-dependent.
