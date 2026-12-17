# LEVI Browser — Address Bar and Search Architecture Audit

Audit date: December 9, 2026

> **Status:** Historical pre-fix snapshot. Follow-up implementation updated the Electron address resolver and renderer. The sections below describe the source as it existed during the audit; see [Implementation follow-up](#implementation-follow-up) for the current behavior and verification.

## Scope and main finding

At the time of this audit, this was a read-only review of the Electron source. No application source, configuration, dependency, or browser data was changed for the audit. The only files created for that task were this audit and [the Claude handoff](LEVI_CLAUDE_HANDOFF.md).

The checked-out source already sends a bare, single word such as `GitHub`, `YouTube`, `Reddit`, or `Instagram` to the selected search engine. The decision is in `resolveAddress()` in [`electron/core.mjs`](../electron/core.mjs#L7), called by `navigateCommand()` in [`electron/main.mjs`](../electron/main.mjs#L812). Existing tests assert that `google` and `best laptops` become searches. Therefore, the reported “single word is treated as an incomplete URL” behavior is not explained by this resolver as it currently exists.

The checked-in [`docs/VERIFICATION.md`](VERIFICATION.md) also records a prior installed-build check where a phrase was searched with Bing selected. That is historical verification, not a fresh reproduction in this audit. If the symptom persists, compare the running installation with this source and inspect the saved search-engine value. A stale or invalid value in `localStorage` can leave the selector with an empty value; the main process then rejects the search template before resolving either a search or a URL.

One separate expected-behavior mismatch is visible in the resolver: `localhost:3000` is normalized to `https://localhost:3000/`. The existing test expects the same HTTPS behavior for `localhost:4173`. A local development server that serves plain HTTP may therefore fail unless the user types `http://localhost:3000` explicitly.

## Address and search classification

The renderer does not decide whether input is a URL or a query. It sends the raw text and the selected search template to the main process. `resolveAddress()` performs classification and URL construction.

| Input | Current source behavior | Notes |
|---|---|---|
| `GitHub`, `YouTube`, `Reddit`, `Instagram` | Search using the selected template | A single token without `.`, whitespace, `/`, `?`, or `:` is a `bareWord`; `localhost` is the exception. |
| `Best AI browsers` | Search using the selected template | URL parsing fails on the attempted HTTPS candidate, so the resolver falls back to search. |
| `github.com`, `youtube.com`, `example.org` | Open as HTTPS | The resolver adds `https://` when no scheme is supplied. |
| `https://github.com` | Open directly | The explicit HTTP(S) URL is preserved and normalized by `URL`. |
| `http://example.org` | Open directly over HTTP | HTTP and HTTPS are accepted. |
| `localhost:3000` | Open as `https://localhost:3000/` | May not work with a plain-HTTP local server; this is also the expectation in the current localhost unit test. |
| `javascript:…`, `file:…`, `ftp:…` | Reject | Only HTTP(S) destinations are accepted; credentials in URLs are rejected too. |

Implementation details in `electron/core.mjs`:

- Input is converted to a string, trimmed, and rejected if empty, over 8,192 characters, or containing control characters.
- The search template is validated **before** URL/search classification. It must parse as HTTPS, contain `{query}`, and have no username or password.
- `bareWord` is the explicit single-token search rule. `localhost` bypasses it.
- Other input is treated as a URL candidate. Without an explicit scheme, `https://` is prefixed.
- If parsing fails and the input did not use a disallowed explicit scheme, the full trimmed input becomes a search query.
- Query text is substituted with `encodeURIComponent(raw)`. Spaces consequently become `%20` in the request URL.
- The returned `URL.href` is the normalized target. The frontend places this target in the address field after the invoke resolves.

The main resolver does not hardcode Google as the only engine. Google is the fallback/default template in both the renderer and resolver, while the UI offers DuckDuckGo, Google, and Bing.

## Complete execution flow

1. `src/browser.ts` renders `#address` and `#search-engine`. Pressing Enter in `#address` prevents the default form action and calls `navigate(address.value)`. The Go button calls the same function. The new-tab page’s `#big-search` form also calls `navigate()`.
2. On initialization, the renderer reads `levi-browser-search-template` from `localStorage`, falling back to Google. A selector change writes the selected template back to `localStorage`.
3. `navigate(value)` closes overlays, gets the active tab ID, and calls `invoke('browser_navigate', { profileId, tabId, input: value, searchTemplate: searchEngine.value })`.
4. `src/runtime.ts` forwards `invoke()` to `window.levi.invoke()`; it does not classify or rewrite the address.
5. `electron/preload.cjs` allows `browser_navigate` and forwards it through `ipcRenderer.invoke('levi:invoke', command, args)`. Website content does not receive this preload bridge.
6. `registerIpc()` in `electron/main.mjs` validates that the caller is a trusted LEVI chrome frame. `navigateCommand()` verifies the current Space and tab, validates input/template types and length, then calls `resolveAddress()`.
7. `navigateTab()` applies `safeHttpUrl()` to the resolved target, updates pending tab/navigation state, and calls `tab.view.webContents.loadURL(target)`.
8. The tab is an Electron `WebContentsView`, so bundled Chromium loads and renders the page. Navigation events update history, address, loading state, title, and in-page errors.

Back and Forward call `moveHistory()` and navigate to a stored entry; they do not run address/search classification. Reload uses the current or failed URL. Redirects and page-initiated navigation are separately restricted to safe HTTP(S) URLs by `installPageSecurity()`.

## Search-engine configuration and persistence

| Question | Finding |
|---|---|
| Default | Google template: `https://www.google.com/search?q={query}` in `src/browser.ts` and as the `resolveAddress()` default. |
| User selection | A visible toolbar selector has three fixed options: DuckDuckGo, Google, and Bing. |
| Persistence | The selection is stored as `localStorage['levi-browser-search-template']` in the LEVI chrome renderer. It is not in `appSettings`, `settings.json`, or the per-Space JSON files. The browser `BrowserWindow` uses Electron’s default session; content tabs use the per-Space session. |
| Custom engines | Not configurable in the UI. `resolveAddress()` accepts a syntactically safe HTTPS template with `{query}`, but no custom-template editor or provider catalog exists. |
| Google hardcoded? | Google is the default/fallback and one selectable option; it is not the only supported provider. |
| Invalid saved preference | The renderer assigns the stored string directly to a `<select>` with fixed options. If it does not match one, `searchEngine.value` can be empty. `resolveAddress()` validates the template before classifying input, so this can reject even direct website navigation. |
| Home button | It navigates directly to `https://duckduckgo.com/`; it does not use the selected search template. |

## Browser rendering, IPC, and navigation security

- `createWindow()` creates the local chrome `BrowserWindow` with `contextIsolation: true`, `sandbox: true`, `nodeIntegration: false`, and `webSecurity: true`.
- `createTab()` creates a separate `WebContentsView` for each tab, attached to the Space’s session. Website views have no preload, no Node integration, sandboxing, and web security enabled.
- Each regular Space uses a persistent Electron partition named `persist:levi-space-<id>`. Private windows use unique non-persistent partitions.
- `installPageSecurity()` blocks non-HTTP(S) page navigation and redirects. Pop-up policy is applied there as well.
- The preload exposes a narrow allowlist of commands and events. `ensureTrustedInvocation()` rejects calls from non-chrome or non-main frames.
- This is Electron with bundled Chromium. The production app does not use Tauri WebView2, `BrowserView`, or an external browser executable for page rendering.

## Relevant source and configuration files

| File | Purpose and relevant functions | Dependencies / communication | Importance |
|---|---|---|---|
| `src/browser.ts` | Browser chrome UI; `navigate`, Enter/Go handlers, `updateNavigation`, `renderTabs`; search selector and saved value. | Calls `src/runtime.ts`; also uses `src/browser-panels.ts`, `src/profile-management.ts`, `src/appearance.ts`. | Critical |
| `browser-profile.html` | Page loaded for a Space window; imports `src/browser.ts`. | Vite entry; selected by `createWindow()` in Electron. | Critical |
| `src/runtime.ts` | Typed adapter around `window.levi.invoke()` and `.listen()`. | Calls the bridge exposed by `electron/preload.cjs`. | Critical |
| `electron/preload.cjs` | Allowlisted IPC commands/events; exposes `invoke` and `listen` through `contextBridge`. | `ipcRenderer`, `contextBridge`; calls `levi:invoke`. | Critical |
| `electron/main.mjs` | Window/session setup, trusted IPC, `navigateCommand`, `navigateTab`, `installPageSecurity`, tab state and Chromium loading. | Electron APIs; imports resolver/security helpers from `electron/core.mjs`. | Critical |
| `electron/core.mjs` | `resolveAddress`, `safeHttpUrl`, navigation error formatting, profile and URL helpers. | Node URL APIs and `tldts` for site comparison. | Critical |
| `tests/core.test.mjs` | Current unit expectations for address resolution, scheme safety, profile IDs, site comparison, and navigation errors. | Node built-in test/assert; imports `electron/core.mjs`. | Supporting |
| `package.json` / `package-lock.json` | Electron entry, scripts, build inputs, dependencies, and locked versions. | npm; Electron Builder and Vite. | Supporting |
| `vite.config.ts` / `tsconfig.json` | Vite’s multi-page inputs and relative asset base; TypeScript strict checking. | Vite and TypeScript. | Supporting |
| `electron/entry.cjs` | Loads `electron/main.mjs` and shows a startup error if import fails. | Electron CommonJS entry. | Supporting |
| `index.html` / `src/main.ts` | Launcher and Space selection/creation; opens a browser window but does not resolve address input. | Uses the same IPC bridge and profile-management UI. | Supporting |
| `src/browser-panels.ts` | History/bookmarks, downloads, and Privacy Center panels. Panel item clicks may call the browser’s `navigate()` function. | Calls the bridge for browser, download, and privacy commands. | Supporting |
| `src/appearance.ts` | Themes, motion preference, Space colors, toasts, and window controls. | Renderer `localStorage` and UI events. | Optional |
| `browser-alpha.html` / `browser-beta.html` | Alternate Vite pages that also load `src/browser.ts`. Current `createWindow()` loads `browser-profile.html` for Space windows. | Vite inputs. | Optional |
| `src/browser.css` / `src/page-browser.css` / `src/neo/chrome.css` | Browser toolbar/address control layout and visual styles; no URL/search classification. | CSS imported by the browser page. | Optional, only for a visual/input-focus issue |
| `docs/VERIFICATION.md` / `docs/ARCHITECTURE.md` | Prior manual runtime record and architecture notes. | Documentation only. | Supporting context |

## Existing tests and missing cases

`npm test` is configured as `node --test tests/*.test.mjs`; there is no separate test-runner configuration. `tests/core.test.mjs` has four tests. Its URL-resolution test covers `example.com`, `localhost:4173` (expects HTTPS), explicit HTTP, a phrase with DuckDuckGo, `google` with the default and DuckDuckGo templates, `best laptops`, `google.com`, and rejection of JavaScript, credential-bearing, and FTP addresses.

There are no renderer tests for Enter/Go, the new-tab search form, selector persistence, or IPC. There are no end-to-end tests of the installed app’s address bar. Resolver coverage also lacks the exact brand words in the request (`GitHub`, `YouTube`, `Reddit`, `Instagram`), invalid/stale stored templates, a Bing template assertion, template validation failures, and the expected plain-HTTP behavior for `localhost:3000`. `docs/VERIFICATION.md` records earlier live navigation/search checks, but those are not automated tests and were not rerun during this audit.

## Existing browser-feature inventory

Statuses below describe source implementation; this audit did not freshly exercise each UI feature.

| Feature | Status | Implementation |
|---|---|---|
| Address bar and search | Implemented in current source; reported installation symptom not reproduced here | `src/browser.ts` and `electron/core.mjs`; search engines are limited to three built-ins. |
| Multiple tabs and switching | Implemented | `createTab`, `selectTab`, `closeTab`, `renderTabs`; each tab owns a `WebContentsView`. `faviconUri` is currently returned as `null`, so the renderer uses fallback initials rather than a loaded favicon. |
| Navigation, Back, Forward, Reload, Stop | Implemented | `navigateTab`, `moveHistory`, IPC cases in `electron/main.mjs`, controls in `src/browser.ts`. |
| Bookmarks | Implemented | Per-Space JSON persistence and browser library panel; `browser_toggle_bookmark`, `browser_bookmarks`, `browser_is_bookmarked`. |
| History | Implemented | Per-Space history JSON, title updates, filter, and clear action; private history returns empty. |
| Downloads | Implemented | Electron download handling and persisted per-Space metadata; list/open/cancel/pause/resume and choose-folder commands. A download file is separate from its history entry. |
| Browser profiles / Spaces | Implemented | Profile catalog, creation/editing, independent persistent session partitions, and separate storage directories. |
| Cookies and sessions | Implemented | Chromium cookies/storage per Space partition; Privacy Center can inspect cookie metadata and remove cookies. Cookie values are not displayed. |
| Private browsing | Implemented | Unique non-persistent partition; session/cache cleared on close; private history/download metadata is not persisted. Downloaded files explicitly saved by the user remain on disk. |
| Website permissions | Implemented | Prompt plus saved allow/deny decisions for camera, microphone, location, notifications, and clipboard read; revocation UI exists. |
| Privacy controls | Partially implemented with documented limitations | Tracker blocking, request log, site exceptions, third-party cookie handling, JavaScript and popup settings, clear-data actions. Tracker lists are not exhaustive; see `docs/PRIVACY.md`. |
| Theme settings | Implemented | Three themes and reduced-motion setting in `src/appearance.ts`, stored in renderer `localStorage`. |
| Browser preferences | Partially implemented | Search provider selector, download directory, and privacy settings exist. There is no general settings store/editor for custom search URLs; the search provider lives in chrome `localStorage`. |

## Technical stack

| Area | Current project |
|---|---|
| Product version / entry | `levi-browser` 0.1.0; `electron/entry.cjs` imports `electron/main.mjs`. |
| Desktop runtime | Electron 45.6.1. |
| Chromium | 156.0.8078.129, queried from the installed Electron runtime’s `process.versions.chrome`. |
| Runtime languages | Electron main/preload: JavaScript (ES modules in main, CommonJS preload/entry); renderer: TypeScript and HTML; styles: CSS. |
| Frontend framework | None detected; renderer is direct DOM code with TypeScript modules. |
| Build | TypeScript typecheck plus Vite 8.3.8 multi-page build and a CSS-order check; Electron Builder 26.18.1 packages Windows/Linux. |
| Package manager | npm with `package-lock.json`. Project CLI Node was v24.21.0 at audit time; the Electron runtime reports Node 24.23.0. |
| Browser rendering | One Electron `WebContentsView` per tab, using bundled Chromium. |
| State management | Renderer-local variables and DOM updates; Electron main owns tab/session state in Maps/Sets. No Redux or other state library. |
| IPC | `contextBridge` and `ipcRenderer.invoke`/events through a narrow allowlist; main validates caller and command arguments. |
| Persistence | Per-Space JSON files plus Chromium persistent session partitions; private partitions are ephemeral. Search/theme preferences use renderer `localStorage`. |
| Relevant dependencies | `@ghostery/adblocker` 2.20.3 and `tldts` 7.6.6 at runtime; neither performs search resolution. Electron 45.6.1, TypeScript 7.0.2, Vite 8.3.8, Oxlint 1.94.0, and Electron Builder 26.18.1 are installed development/build tools. |

## Historical audit conclusion

For the reported brand-word behavior, the primary code path already implemented bare-word search. This conclusion describes the pre-fix source only.

## Implementation follow-up

- Updated `resolveAddress()` in `electron/core.mjs`: one-word and non-public-suffix text now searches; recognized public domains open with HTTPS; localhost and IP literals use HTTP; malformed or invalid-port dotted inputs search; explicit HTTP(S) is preserved; unsafe schemes and credential-bearing web URLs remain rejected.
- Search-template validation now occurs only when a search is needed. An empty template falls back to Google, while invalid nonempty templates produce a safe error. Direct URLs work even if an old stored template is invalid.
- `src/browser.ts` repairs a saved search-engine value that no longer matches an available option and shows a short “Searching with …” message after search navigation starts.
- Follow-up work adds the address-bar suggestion dropdown in Electron: local rows use only the current Space's bookmarks/history, and optional remote rows use allowlisted built-in provider endpoints behind query privacy filters and a persistent off switch. Private windows never request remote suggestions.
- Expanded resolver tests cover Google, DuckDuckGo and Bing templates, common non-domain suffixes, IDNs, localhost/IP addresses, bad ports, invalid templates and unsafe schemes.
- Verified: `npm test` (16 passing), `npm run typecheck`, `npm run lint`, `npm run build`, and `git diff --check` all pass.
- An isolated Electron instance launched and rendered the Space launcher. Desktop automation could inspect the window but its click/key input was not accepted, so the UI-level address submission and external page render were not verified in this run.
- Remote suggestion endpoint behavior is tested with mocked responses; no typed query was sent to a public provider during verification.
