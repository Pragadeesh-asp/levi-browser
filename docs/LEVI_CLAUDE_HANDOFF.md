# LEVI — Claude Address-Bar Search Handoff

This handoff records the pre-fix repository source audited December 9, 2026. The follow-up implementation has since changed `electron/core.mjs`, `src/browser.ts`, and `tests/core.test.mjs`; the historical notes below should not be used as a description of current behavior. See [Implementation follow-up](#implementation-follow-up).

## CLAUDE HANDOFF — FILES REQUIRED

### A. Essential files

| Exact relative path | Why Claude needs it |
|---|---|
| `src/browser.ts` | Owns `#address`, the Enter and Go handlers, the search-engine selector and saved value, `navigate()`, and the new-tab search form. It forwards the raw input and selected template. |
| `browser-profile.html` | The main-process route for Space windows loads this page; it imports `src/browser.ts`. This confirms which renderer code actually runs. |
| `src/runtime.ts` | Defines the renderer’s typed `invoke()` and `listen()` adapter over `window.levi`. It does not rewrite input. |
| `electron/preload.cjs` | Shows the allowlisted `browser_navigate` IPC command and the restricted bridge exposed to local chrome. |
| `electron/main.mjs` | Contains the trusted IPC check, `navigateCommand()`, `navigateTab()`, `WebContentsView` creation, `loadURL()`, and navigation-state updates. This is the main-to-Chromium boundary. |
| `electron/core.mjs` | Contains the canonical `resolveAddress()` URL/search classifier, template validation, query encoding, and `safeHttpUrl()`. This is where the code decides query versus URL. |
| `tests/core.test.mjs` | Captures existing URL/search expectations. Update or extend it if behavior changes; do not replace existing safe-scheme assertions. |
| `package.json` | Identifies the Electron entry point and the `typecheck`, `lint`, `test`, and build scripts. No new dependency is needed for the current implementation. |

These files are the smallest useful handoff that includes the renderer entry, IPC boundary, resolver, and current expectations. The full `electron/main.mjs` file is larger than the resolver because it also owns sessions and browser features, but the actual navigation code is in that file.

### B. Supporting files

| Exact relative path | When it helps |
|---|---|
| `package-lock.json` | Reproducing the project’s locked npm environment. It is unnecessary if Claude is only reviewing the source. |
| `vite.config.ts` and `tsconfig.json` | Rebuilding the renderer and understanding its multiple HTML entries and strict TypeScript checks. |
| `electron/entry.cjs` | Startup path if the failure occurs before the browser window is constructed. |
| `index.html` and `src/main.ts` | Launcher/Space selection path that opens the browser window. They do not classify address input. |
| `src/browser-panels.ts` | History and bookmark rows can open URLs by calling the browser navigation callback; useful if the issue also affects library links. |
| `src/appearance.ts` | Themes and renderer `localStorage`; useful if the issue may involve renderer storage or selector display. |
| `src/browser.css`, `src/page-browser.css`, `src/neo/chrome.css` | Only if the address field is visually hidden, loses focus, or fails to receive Enter. These files do not implement URL/search classification. |
| `docs/VERIFICATION.md` | Prior manual record of live Google/Bing, YouTube, GitHub, HTTP, and navigation checks. It is historical evidence, not a current reproduction. |
| `docs/ARCHITECTURE.md` and `docs/PRIVACY.md` | Background on Electron sessions, web contents, IPC boundaries, and profile storage. |

`browser-alpha.html` and `browser-beta.html` are optional alternate Vite pages that also import `src/browser.ts`; current `createWindow()` selects `browser-profile.html` for Space windows.

### C. Optional context

- `README.md` for build prerequisites and feature overview.
- `.github/workflows/ci.yml` if Claude changes tests or scripts and needs CI context.
- `PROGRESS.md` only if a related historical milestone is relevant; it contains earlier Tauri-era entries as well as newer Electron work.

Do not send `node_modules/`, `dist/`, installer/portable binaries, `release/`, `.local-test-data*`, browser profiles, session data, or secrets. `src-tauri/` is the retained historical/native source tree and is not part of the current Electron address-bar path.

## Current implementation context

### Existing behavior in source at audit time

`resolveAddress()` in `electron/core.mjs` currently:

1. Trims input and rejects empty/control-character/overlong input.
2. Validates the selected template as HTTPS with a `{query}` placeholder and no URL credentials.
3. Sends a single bare token (for example `GitHub`) to the selected engine. `localhost` is explicitly excluded from this rule.
4. Treats dotted hosts as HTTPS URLs by default and preserves explicit HTTP(S) URLs.
5. Falls back to a search for multiword input when URL parsing fails.
6. Encodes the query with `encodeURIComponent()` and substitutes it into the selected template.

The UI offers DuckDuckGo, Google, and Bing. Google is the default, not the only engine. The selection is stored in `localStorage['levi-browser-search-template']`. There is no custom-search-engine editor.

The current checked-out source therefore should search `GitHub`, `YouTube`, `Reddit`, and `Instagram`. Existing unit tests assert the equivalent case for `google` and assert a multiword query. The verification document also records a prior installed-build Bing search. This audit did not freshly launch and reproduce the user’s reported behavior.

### Trace to follow

```text
#address Enter / Go / #big-search submit
  -> src/browser.ts navigate(value)
  -> src/runtime.ts invoke('browser_navigate', args)
  -> electron/preload.cjs allowlisted invoke
  -> electron/main.mjs registerIpc() / ensureTrustedInvocation()
  -> navigateCommand() validates Space, tab, input, searchTemplate
  -> electron/core.mjs resolveAddress(input, searchTemplate)
  -> navigateTab() / safeHttpUrl(target)
  -> WebContentsView.webContents.loadURL(target)
  -> Chromium page render and navigation-state events
```

`updateNavigation()` in the main process updates per-tab history/state. The renderer’s `updateNavigation()` paints the canonical current URL back into the address input and shows loading/error state. Back and Forward use saved history entries and do not pass through search classification.

### Investigate these concrete divergence points

1. Confirm the running installed executable is built from the same source revision as the current workspace. Current source already has bare-word search logic.
2. Inspect the chrome renderer’s `localStorage` value for `levi-browser-search-template` without collecting or sharing browsing history. It must equal one of the three `<option>` values. A stale value can make `searchEngine.value` empty; because template validation occurs before URL classification, the main process will reject the request.
3. Confirm the browser window is running the `browser-profile.html` entry and that the `src/browser.ts` Enter handler is receiving the event.
4. Confirm the IPC payload contains `input` and `searchTemplate`, and that `navigateCommand()` reaches `resolveAddress()`. The renderer catches invocation errors and displays them through its toast helper.
5. Keep the existing HTTP/HTTPS and credential checks. Do not make all single words into hosts or force Google.
6. Decide and test the expected scheme for `localhost:3000`. Current code and the existing `localhost:4173` test produce HTTPS, which may not reach a plain-HTTP development server.

### Existing tests and gaps

`tests/core.test.mjs` is the only current test file. It uses Node’s built-in test runner through `npm test`. Existing coverage includes `google`, `best laptops`, `google.com`, an explicit HTTP URL, a DuckDuckGo template, `localhost:4173` with HTTPS, and unsafe schemes/credentials.

Missing coverage includes the exact brand inputs, selector persistence and stale values, an explicit Bing template result, invalid templates, the renderer Enter/Go and new-tab form, IPC-to-navigation wiring, and plain HTTP localhost behavior. There is no address-bar integration test in the current suite. A prior manual live-navigation record is in `docs/VERIFICATION.md`.

## Expected behavior checklist

| Input | Expected | Current source assessment |
|---|---|---|
| `GitHub` | Search using selected engine | Already implemented by `bareWord`. |
| `YouTube` | Search using selected engine | Already implemented by `bareWord`. |
| `Reddit` | Search using selected engine | Already implemented by `bareWord`. |
| `Instagram` | Search using selected engine | Already implemented by `bareWord`. |
| `Best AI browsers` | Search complete phrase | Already implemented by URL-parse fallback. |
| `github.com` | Open website directly | HTTPS prefix is added. |
| `youtube.com` | Open website directly | HTTPS prefix is added. |
| `https://github.com` | Open directly | Explicit HTTPS URL is accepted. |
| `localhost:3000` | Open local server | Currently becomes `https://localhost:3000/`; verify whether plain HTTP should be inferred. |
| `example.org` | Open website | HTTPS prefix is added. |

## Project/runtime facts

- Electron 45.6.1; embedded Chromium 156.0.8078.129.
- Renderer: vanilla TypeScript/HTML, built by Vite 8.3.8; no React/Vue framework.
- Electron main and preload: JavaScript modules; renderer state is local module state plus main-owned tab/session state.
- IPC: a narrow `contextBridge` command/event allowlist, with main-process sender validation.
- Browser engine: Electron `WebContentsView` instances; no Edge WebView2 runtime dependency.
- Search-related dependency: none. Resolution uses built-in `URL` and `encodeURIComponent()`.
- Project uses npm and `package-lock.json`; `npm test` runs Node’s built-in runner.

## Implementation follow-up

The active Electron resolver now classifies input using public-suffix recognition plus explicit localhost/IP handling. Bare words and phrases search with the selected HTTPS engine template. Public multi-label domains open over HTTPS, while localhost and IP literals open over HTTP. Common dotted non-domains, malformed hostnames, emails, and invalid ports search. Explicit HTTP(S) URLs remain direct; unsupported schemes, credentials, and invalid explicit web URLs are rejected. Blank search templates fall back to Google, and template validation no longer blocks direct website URLs.

The renderer repairs invalid or stale saved search-engine values to the Google default and displays a brief search-engine message after search navigation starts. Resolver coverage was expanded to include provider selection, real and non-real suffixes, IDNs, local/IP addresses, invalid ports, stale/invalid templates, and unsafe protocols. Tests, typecheck, lint, and production build pass; a desktop smoke test reached the launcher but UI automation could not submit an address, so an actual external page load is not claimed here.

The follow-up also adds Electron address-bar suggestions. `electron/suggest.mjs` builds the primary action and this Space's bookmark/history matches and implements bounded, cookie-free suggestions from only DuckDuckGo, Google, or Bing. The renderer handles arrows, Enter, Escape and mouse selection. Remote suggestions have a visible persistent toggle and are always disabled in Private windows. Their parser and fetch policy are tested with mock responses; no live typed query was sent to a provider. Windows UI interaction remains unverified because desktop automation could not deliver input during the smoke run.
