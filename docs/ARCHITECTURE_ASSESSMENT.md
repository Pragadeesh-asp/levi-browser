# LEVI Standalone Browser — Architecture Assessment

> Historical assessment. Its Tauri/WebView2 recommendation preceded the user's approval to migrate to Electron. LEVI has since migrated to Electron with bundled Chromium. Current product details are in [the architecture guide](ARCHITECTURE.md), [installation guide](INSTALLATION.md), and [privacy guide](PRIVACY.md); the earlier recommendation and status statements below are no longer current.

**Assessment date:** 2026-12-07
**Status:** assessment only; no browser-engine migration or privacy feature implementation is included.
**Scope:** tracked application source, native and frontend dependencies, build configuration, CI, and project documentation. Generated `dist/` and `target/`, installed `node_modules/`, and local visual-QA artifacts were not treated as source code. This is an architecture and product-gap review, not a formal security audit or a new runtime test pass.

## 1. Executive summary

LEVI is a Tauri 2.12 desktop application with a Rust backend and a Vite/TypeScript interface. It uses Tauri's Wry runtime, which delegates page rendering to the operating system: WebView2 on Windows and WebKitGTK on Linux. LEVI creates a separate application-owned data directory for each Space, so its profile data is separated from Chrome, Edge, Firefox, and from other LEVI Spaces. That is useful profile isolation, but it is not an engine bundled and controlled by LEVI.

The current project already contains an evolving browser interface: Spaces, tabs, HTTP/HTTPS navigation, search, back/forward/reload, history, bookmarks, session URL restore, themes, and a local LEVI ecosystem bridge. The basic browser workflows are visible in the latest source and `PROGRESS.md`; several older documents still describe the earlier local isolation proof. The app does not yet meet the standalone privacy-first browser brief: there is no tracker/request blocker, permission center, cookie manager, download workflow, private session, cross-platform test matrix, or engine update/release plan.

**Recommendation:** do not ship the current Tauri 2/Wry build as a standalone browser. If engine work must start on a currently mature cross-platform stack, prototype Electron with bundled Chromium, persistent per-Space sessions, and strict renderer sandboxing. Keep Tauri 3's official CEF runtime as a lower-rewrite alternative to re-evaluate after it leaves alpha and can keep Chromium sandboxing enabled on Windows. Do not migrate yet: make the engine spike and its security tests the approval gate.

“Own browser engine” should mean that LEVI ships and updates a known Chromium build. Building a new browser engine from scratch is far outside the scope and maintenance capacity implied by this repository.

## 2. Existing architecture

```mermaid
flowchart TB
    subgraph App[LEVI desktop application]
        Launcher[Launcher window\nlocal Vite page]
        Chrome[Space chrome window\nlocal TypeScript UI]
        Rust[Tauri Rust command and event layer]
        State[ProfileStore · BrowserRegistry\nLibraryStore · LaunchQueue]
        Launcher <--> Rust
        Chrome <--> Rust
        Rust <--> State
    end

    subgraph Pages[Remote website content]
        Page1[content WebView for tab 1]
        Page2[content WebView for tab 2]
    end

    Runtime[OS-provided Wry engine\nWebView2 on Windows\nWebKitGTK on Linux]
    Profiles[(LEVI local app data\nprofile UDFs, catalog, library)]
    Ecosystem[(Shared local LEVI ecosystem\nmanifest and usage-limit signal)]

    Rust -->|creates and controls| Page1
    Rust -->|creates and controls| Page2
    Page1 --> Runtime
    Page2 --> Runtime
    Page1 --> Profiles
    Page2 --> Profiles
    State --> Profiles
    Rust --> Ecosystem
    Page1 -. every 30 seconds on claude.ai .-> Rust
```

The launcher and Space toolbars are local Tauri webviews. Website content is hosted in separate native child webviews labeled `content-*`; local browser chrome uses `chrome-*`. Tauri capabilities grant window APIs to local chrome only, and Rust command handlers check the caller's webview label. Content navigation accepts HTTP and HTTPS and rejects native Tauri schemes. Pop-up webviews are denied today. On Windows, each Space's content webviews use the same LEVI-owned WebView2 user-data directory, so tabs in that Space share cookies and sign-ins; different Spaces receive different directories. The repository's verified Alpha/Beta proof established separation for synthetic localStorage and cookie values on Windows, not OS-user security boundaries.

Relevant implementation: [Tauri coordinator](../src-tauri/src/main.rs), [profile catalog](../src-tauri/src/profiles.rs), [tab state](../src-tauri/src/tabs.rs), [history/bookmark/session store](../src-tauri/src/library.rs), [frontend browser chrome](../src/browser.ts), [launcher](../src/main.ts), and [capabilities](../src-tauri/capabilities/).

## 3. Repository and dependency audit

| Area | Current contents | Assessment |
| --- | --- | --- |
| Frontend | Vite multi-page build; TypeScript for launcher, Space chrome, profile dialog, and appearance; CSS themes and bundled OFL fonts. `index.html` and `browser-profile.html` are the main app entry points. Alpha/Beta probe pages and their legacy styles remain in the tree. | Mostly reusable. Tauri-specific `invoke`/`listen` calls need an adapter if the host changes. |
| Native host | Rust, Tauri 2.12.5, default Wry runtime 2.12.3. `main.rs` manages native windows, child webviews, navigation, tabs, resize, session events, and application commands. `tauri` enables the `unstable` feature. | Runtime and webview lifecycle are the main migration boundary. |
| Rust dependencies | `serde`, `serde_json`, `tokio`, `url`, `tauri-plugin-log`, `tauri-plugin-single-instance`; Windows-only `webview2-com` and `windows` crates support WebView2 keyboard shortcuts. | No CEF, Electron, request-filtering, download manager, permission UI, or updater dependency is present. |
| JavaScript dependencies | `@tauri-apps/api` 2.12.4, Tauri CLI 2.12.4, Vite 8.3.8, TypeScript 7.0.2, Oxlint, and four font packages in the current lockfile. | Small frontend dependency set; current production app does not bundle a browser engine. |
| Persistence | Profile metadata is an append-only JSONL snapshot catalog. History, bookmarks, and last-session URLs are per-Space JSON files. WebView user data stores cookies, local storage, and site state. Theme/search preferences are localStorage values. | Local-first, but there is no application-level encryption for LEVI's JSON history/bookmark/session files, no user-facing full profile-data deletion, and no clear-all-browsing-data workflow. The profile catalog grows with each metadata update. |
| Build and CI | Windows-only GitHub Actions workflow runs Node build/lint, Rust format, clippy, and cargo tests. `bundle.active` is false; the current `build:exe` uses `tauri build --no-bundle`. Only `src-tauri/icons/icon.ico` is present. | No Linux build/test job, Linux bundle configuration, installer, or bundled engine. Linux package icons and release assets are missing. |
| Project state | Latest `PROGRESS.md` records a 2026-12-07 UI redesign and 36 Rust tests. `README.md`, `docs/ARCHITECTURE.md`, and `docs/VERIFICATION.md` still call the project a narrow proof and list features as absent. | Documentation drift is a release risk. The verification document also records an older memory sample and says no release-mode app was launched. |

The code uses generated, restricted profile IDs and keeps browsing data under LEVI's app-data root. The architecture document additionally requires symlink/junction escape checks, but the current path construction does not canonicalize and reject a profile directory that has been replaced by a symlink or junction. This is a local-tampering defense-in-depth gap; profile directories are not security boundaries against other processes running as the same OS user.

The current browser defaults to DuckDuckGo and has a search-engine selector. Navigation is limited to HTTP/HTTPS. History and bookmarks are LEVI-owned rather than a full engine history UI. `Clear history` clears the LEVI JSON history list; it does not clear cookies, cache, WebView site data, saved bookmarks, or the stored last-session URL list.

### Current feature inventory

| Capability | State in this repository |
| --- | --- |
| Spaces/profiles and separate profile data | Implemented; Windows storage isolation has a narrow proof. Not an OS account boundary. |
| Tabs, address bar, search, back/forward/reload, stop | Implemented in current source; native crash/restart behavior still needs release testing. |
| History, bookmarks, last-session URL restore | Implemented in a local per-Space JSON library. No full-data clear/export/import workflow. |
| Search engines | A built-in selector, defaulting to DuckDuckGo; no evident general custom-template settings UI. |
| Pop-ups and downloads | Pop-ups are denied; a download manager and safe download policy are absent. |
| Site permissions and cookies | No LEVI permission center or cookie management UI/policy found. |
| Tracker/request blocking and fingerprinting controls | Not implemented. No network-request inspection/blocklist path found. |
| Private browsing | No ephemeral/private profile workflow found. |
| Windows/Linux parity | Linux remains unbuilt and unverified. Page-focused browser shortcuts are explicitly a no-op outside Windows. |
| Browser engine distribution | Not implemented in Tauri 2 build; current Windows build relies on WebView2. |

One non-obvious local integration is `limits.rs`: LEVI automatically evaluates a small DOM text probe on open `claude.ai` tabs every 30 seconds and writes a matched usage-limit notice to the shared local LEVI ecosystem file. The code is designed not to send the text to a service and tries to skip conversation content, but it is still automatic page inspection. It should be documented prominently and made opt-in or disabled by default for a privacy-first browser.

## 4. Browser-engine options

| Option | Windows / Linux engine | Footprint and memory | Browser control | Update/security burden | Fit for LEVI |
| --- | --- | --- | --- | --- | --- |
| **Tauri 2 + Wry (current)** | WebView2 on Windows; WebKitGTK on Linux. Depends on the system webview and its version. | Small app payload. Current release EXE is 10.3 MiB, but that excludes the engine. Memory is per-webview/process and page-dependent. | Tauri exposes some navigation, download, and permission hooks, but current code only handles navigation and page events. Engine behavior differs by OS. | Microsoft services WebView2 Evergreen; Linux distros service WebKitGTK. LEVI cannot ship one consistent engine version. | Good small desktop shell, fails the “LEVI ships its own engine” requirement. |
| **Tauri 3 + official CEF runtime** | Bundled CEF/Chromium on Windows and Linux; Tauri APIs remain the shell. | Official Tauri docs say bundles are hundreds of MB larger than Wry and the first build downloads about 1 GB of CEF files per platform. More memory than Wry is expected; LEVI-specific measurements do not exist. | Best reuse of Rust commands and much of the UI. Adds Chromium preferences, content settings, permission callbacks, and DevTools Protocol access. Some low-level CEF observer APIs are explicitly unstable. | Tauri documents this as **Tauri 3.0 alpha**; APIs may change. Its current Windows CEF runtime runs unsandboxed regardless of policy, and `SandboxPolicy::Required` fails. Linux AppImage can also lose the sandbox on systems restricting user namespaces. | Most promising low-rewrite experiment, but currently fails the project's “never disable browser security” release gate on Windows. Reassess after stable APIs and a working Windows sandbox. |
| **Electron + bundled Chromium** | Bundled Chromium and Node.js runtime on Windows and Linux. | Large package; planning allowance below. Chromium multi-process model means memory grows with renderer count and page complexity. | Mature session partitions, per-session cookies/cache/proxy/request hooks, permission handlers, and modern web contents views. Electron's renderer sandbox is enabled by default since Electron 20; enabling Node integration disables it. | LEVI must package and rapidly adopt Electron/Chromium security releases. Electron releases on an eight-week cycle and supports only the latest three stable major versions. | Most practical production baseline if LEVI must ship its own Chromium engine now. Requires rebuilding the Tauri native host and carefully constraining Electron IPC. |
| **Direct CEF / custom Tauri 2 runtime** | Bundled Chromium can target Windows and Linux. | CEF resources and subprocess support add a large distribution and build footprint. | Deepest native Chromium control, but requires more C/C++/FFI, lifecycle, process, profile, and packaging code. | LEVI would own integration and CEF branch upgrades. CEF binary branches track Chromium milestones and update availability can lag Chromium releases. | Highest maintenance and integration risk. Do not build a private runtime when the official Tauri 3 CEF path exists, unless a required API cannot be obtained elsewhere. |

Sources: [Tauri v2 platform prerequisites](https://v2.tauri.app/start/prerequisites/), [Tauri 3 CEF runtime status, size, and sandbox limitations](https://v3.tauri.app/develop/cef/), [CEF release branches](https://github.com/chromiumembedded/cef/blob/master/docs/branches_and_building.md), [Electron process model](https://www.electronjs.org/docs/latest/tutorial/process-model), [Electron sandbox](https://www.electronjs.org/docs/latest/tutorial/sandbox/), [Electron sessions](https://www.electronjs.org/docs/latest/api/session), and [Electron release policy](https://www.electronjs.org/docs/latest/tutorial/electron-timelines).

### Recommendation and decision gate

For a production implementation that must work on Windows and Linux with one shipped Chromium version, **Electron is the recommended baseline today**. It has a supported multi-process Chromium model and persistent partition APIs suitable for one session per Space. Use a local, privileged Electron main process for window/session/network policy; keep remote pages in sandboxed content webviews with Node disabled; expose only a small, typed preload bridge to the local LEVI chrome. Electron is not a ready-made browser: LEVI still owns browser UI, permissions, downloads, history, privacy policy, and updates.

In parallel, a small Tauri 3 + CEF spike is worth tracking because it could preserve more Rust business logic and Tauri commands. Do not approve it for release while it is alpha or while its Windows renderer is unsandboxed. Do not try to make Tauri 2/Wry satisfy the bundled-engine requirement by packaging the current WebView2-dependent executable.

| Reuse or replace | Components |
| --- | --- |
| Retain with review | Vite/TypeScript/CSS visual system, theme and Space UI, profile IDs and user-facing workflows, URL validation rules, history/bookmark/session data model, and the principle that website content gets no privileged app bridge. Keep Alpha/Beta data untouched until a separately approved migration with backup/rollback. |
| Rework for Electron | Tauri window/webview construction and bounds management in `main.rs`; Tauri commands/events and all `@tauri-apps/api` calls become a narrow preload/IPC interface; per-profile storage becomes Electron `Session` partitions; WebView2 accelerator shortcuts are replaced by cross-platform Electron/browser-chrome shortcuts; the native app lifecycle, crash handling, download, popup, and permission paths move to Electron's main process. Rust models can be ported to the main process or kept behind an explicit sidecar protocol, but the existing Tauri command interface does not carry over unchanged. |
| Rework for Tauri 3 + CEF | Update Tauri, CLI, plugins, build scripts, and runtime selection together; resolve CEF-specific entry-point, packaging, profile, permission, process, and platform behavior. Most Tauri commands and frontend patterns have a better chance of carrying over, but direct Wry/WebView2 hooks such as `shortcuts.rs` need runtime-specific implementations. |
| Replace for either engine target | Windows-only CI and `.ico`-only app branding; add per-OS packaging, signing, security-update automation, supported OS/distro policy, third-party notices/SBOM, and engine-specific end-to-end tests. |

## 5. Windows and Linux migration requirements

### Windows 10 and 11

- Bundle a pinned Chromium/Electron or CEF runtime in the installer and portable app folder. Do not require Chrome, Edge, or Firefox. The current WebView2-dependent EXE is not sufficient.
- Keep renderer sandboxing, site isolation, certificate checks, and Chromium security defaults enabled. Never accept Chromium command-line switches from untrusted launches in release builds.
- Use one persistent engine session/profile per Space and a separate temporary session for private windows. Define deletion and migration semantics before storing credentials.
- Ship an NSIS setup `.exe` and a portable `.zip` containing the full app runtime. A Chromium browser is not a truly single-file executable: the installed program needs DLLs, resources, locale data, and subprocess support. A single setup `.exe` can unpack those files, but the running app remains a directory of files.
- Sign the Windows installer and binaries, publish checksums, and define a supported app/engine update path.
- Windows 10 Home/Pro and most standard editions reached end of support on 2025-10-14. They can still run LEVI, but no longer receive ordinary Microsoft security updates unless covered by ESU or a different lifecycle edition. This is a material caveat for a privacy/security-focused primary browser. [Microsoft lifecycle notice](https://learn.microsoft.com/en-us/lifecycle/announcements/windows-10-end-of-support).

### Ubuntu, Debian, Fedora, and other Linux distributions

- Choose a supported baseline explicitly (for example, Ubuntu 24.04 and Debian 12, plus a named Fedora release); “other compatible distributions” cannot be guaranteed without a matrix.
- With current Tauri 2/Wry, build and runtime packages depend on WebKitGTK 4.1 and native Linux libraries. Tauri documents packages such as `libwebkit2gtk-4.1-dev` for Debian/Ubuntu and `webkit2gtk4.1-devel` for Fedora. The system engine version varies by distribution. [Tauri Linux prerequisites](https://v2.tauri.app/start/prerequisites/).
- With Electron or CEF, bundle Chromium but still test distro system libraries, sandbox support, GPU fallback, fonts, notifications, certificates, file pickers, media devices, and Wayland/X11 behavior.
- Create Linux icon assets and packaging metadata; the repo currently only has a Windows `.ico`. Add Linux CI and native smoke checks before claiming support.
- Produce `.deb` and `.rpm` packages first. Test AppImage separately: Tauri's CEF documentation explains that AppImage cannot ship the setuid `chrome-sandbox` helper, so sandboxing depends on user namespaces and can fail on some hardened Ubuntu configurations. Do not silently fall back to an unsandboxed browser. [Tauri CEF Linux sandbox notes](https://v3.tauri.app/develop/cef/).
- Build and sign each OS/architecture release independently. A Windows `.exe` is not portable to Linux.

## 6. Privacy-first architecture proposal

1. **Default-deny permissions.** Store decisions by `(Space, origin, permission)` with allow/block/temporary grant, expiry, and revoke UI. Prompt only at the moment of use; never grant implicitly. Cover camera, microphone, location, notifications, clipboard, downloads, pop-ups, and display capture.
2. **Network policy in the engine session.** Apply a maintained local tracker list before requests leave the device. Record only local request metadata needed for the request inspector. Provide per-site allow/block/temporary exceptions and show which rule changed a page. Make it possible to cancel an active request when the engine supports cancellation; label WebSocket, service-worker, and already-sent request limits clearly.
3. **Cookie and storage controls.** Default to third-party-cookie blocking where engine support allows it; give sites reversible exceptions. Implement site-specific and global clear-data actions that cover LEVI history, session URLs, cookies, cache, local storage, service workers, and permissions—not only the custom history JSON file.
4. **Fingerprinting resistance with honest limits.** Offer a conservative default set of protections and test compatibility on real sites. Avoid claiming anonymity or perfect fingerprint blocking; many protections trade compatibility for reduced entropy and some fingerprint surfaces are engine-level.
5. **Local-first data model.** Keep profiles under LEVI-owned directories and never import or mutate another browser's folders. Protect cookie secrets through the OS credential store where supported. Keep history/bookmark files private to the user account, document that ordinary same-user processes can access them, and offer export/clear/delete controls.
6. **No telemetry or account requirement.** No analytics SDK, advertising ID, cloud sync, or automatic browsing-data upload. Requests to websites and the selected search engine are expected browsing traffic. Make any filter-list or engine update network access transparent and avoid per-site reporting.
7. **Review automatic integrations.** Move the current Claude usage-limit DOM probe behind an explicit opt-in or disable it. Document the LEVI ecosystem manifest and command-line launch interface. Keep external websites without privileged app IPC.
8. **Safe downloads.** Ask for a destination, prevent auto-open, show active/finished/blocked items, validate filenames, and use OS security scanning where available without uploading files to a cloud service by default.

Tracker lists, permission UI, content settings, and request inspection are LEVI product features; choosing Chromium alone does not provide a complete privacy center. Blocking also cannot guarantee that no tracking occurs: pages can use first-party endpoints and fingerprinting, and list updates can lag new behavior.

## 7. Distribution and size/resource estimates

| Release path | Expected payload | Notes |
| --- | --- | --- |
| Current Tauri 2 no-bundle EXE | 10.3 MiB EXE in this workspace; WebView2 is external on Windows. | Not standalone. Linux Wry similarly depends on system WebKitGTK. |
| Electron Windows/Linux | Planning allowance: roughly 100–300 MiB compressed installer/ZIP and 250–500 MiB installed per architecture. | Rough engineering estimate, not measured from a LEVI package. Actual size depends on Electron version, locale pruning, codec/resource choices, and packager. Ship NSIS installer plus portable ZIP folder. |
| Tauri 3 + CEF | Expect a distribution in the hundreds-of-MiB range above Wry; first build needs about 1 GB of CEF cache per target platform. | Tauri's official documentation gives the order-of-magnitude, not a LEVI artifact size. CEF libraries/resources ship with the package. |

The only recorded LEVI process-tree memory sample is from the older verification document: about **318 MiB** for the shell and **614–663 MiB** with one profile open. It varied between runs, was not a controlled benchmark, and predates the latest UI work. No Electron or CEF LEVI build has been benchmarked. For capacity planning only, reserve about **1 GiB for the app shell plus one ordinary active page** and expect complex pages or several tabs to use multiple GiB; measure on target laptops before publishing minimum RAM requirements. Profile cache growth is also not currently quota-managed.

Recommended release sequence: Windows x64 signed NSIS installer and portable ZIP first; Ubuntu/Debian `.deb` and Fedora `.rpm` after native CI; AppImage only after sandbox behavior is proven on supported distributions. Keep app binaries separate from user profiles. If “portable” should also carry a user's profile data, make that a separately named opt-in mode; do not silently move profile storage beside the executable or onto removable media.

## 8. Phased roadmap (approval required before implementation)

| Phase | Deliverable | Exit gate |
| --- | --- | --- |
| 0. Requirements and baseline | Correct docs; settle OS versions, architectures, privacy defaults, data-clear semantics, and whether portable mode includes data. Capture current app size/memory and launch behavior. | Agreed acceptance matrix; no conflicting “proof” vs “browser” descriptions. |
| 1. Engine spike | Small Electron and Tauri 3/CEF vertical slices on Windows and Linux: local chrome + one content tab + two isolated persistent Spaces + temporary session + popup/navigation controls + permission/download/request hooks. | Demonstrate profile separation, sandbox state, runtime update path, and package size on both OSes. CEF must pass the Windows sandbox gate. |
| 2. Engine decision | Compare the spikes against app size, memory, site compatibility, API reach, update speed, crash behavior, and migration cost. | Select one runtime; document a decision record before changing the production branch. |
| 3. Browser host and data migration | Move native window/tab/session layer; define stable profile IDs, safe path checks, permission ledger, storage migration and rollback. | Automated tests for profile separation, IPC boundaries, persistence, close/crash, and migration; no changes to existing Alpha/Beta data without an explicit migration. |
| 4. Privacy center and safety | Add request/block rules, cookie settings, per-site permissions, downloads, site data clearing, privacy explanations, and opt-in integrations. | Red-team origin/IPC boundary review, permission tests, and breakage tests on representative sites. |
| 5. Release hardening | Windows and Linux packaging, signatures, SBOM/third-party notices, engine update cadence, release notes, crash diagnostics without URLs/content, and supported distro matrix. | Fresh-machine install/upgrade/uninstall tests on each supported OS and architecture; signed artifacts and a documented security update process. |

## 9. Principal risks and limits

- **Engine security is a continuous obligation.** A bundled Chromium build makes LEVI responsible for shipping patched engine releases promptly. Electron's current policy is an eight-week release cycle with only the latest three stable major versions supported. [Electron version policy](https://www.electronjs.org/docs/latest/tutorial/electron-versioning) [and release support](https://www.electronjs.org/docs/latest/tutorial/electron-timelines).
- **CEF/Tauri 3 is not production-ready for this security target today.** It is alpha, and the documented Windows process sandbox is unavailable. This conflicts directly with “never disable browser security protections.” [Tauri CEF documentation](https://v3.tauri.app/develop/cef/).
- **Linux fragmentation is real.** System WebKitGTK versions and Linux sandbox/container policies vary. Test named distributions, not an undefined “Linux” target.
- **Profiles are application-level separation only.** Separate directories isolate cookies/storage between Spaces but do not isolate data from other processes running as the same OS user.
- **Privacy controls can break sites and cannot promise perfect blocking.** Request cancellation, WebSocket/service-worker control, fingerprint defenses, and third-party sign-in all need per-engine tests and clear UI.
- **The current code has no complete data-erasure path.** Clearing the custom history list does not clear the engine's cookies/cache/site storage or the last-session restore data. Profile deletion is not exposed.
- **Sensitive local data is not encrypted by LEVI.** Custom history/bookmark/session JSON relies on the user's OS account and disk protections; protect cookie secrets through the platform credential store in the target architecture.
- **Release docs and support are behind source.** Feature inventory, test counts, current engine choice, and whether LEVI is a proof or usable browser must be reconciled before public distribution.
- **Windows 10 is past ordinary support.** Continue compatibility only with a clear caveat for ESU/LTSC users; do not imply LEVI can replace missing OS security patches. [Microsoft lifecycle notice](https://learn.microsoft.com/en-us/lifecycle/announcements/windows-10-end-of-support).

## 10. Source references

- [Tauri v2 Linux/Windows prerequisites](https://v2.tauri.app/start/prerequisites/)
- [Tauri v2 webview versions](https://v2.tauri.app/reference/webview-versions/)
- [Tauri 3 CEF runtime](https://v3.tauri.app/develop/cef/)
- [CEF branches and build process](https://github.com/chromiumembedded/cef/blob/master/docs/branches_and_building.md)
- [Electron process model](https://www.electronjs.org/docs/latest/tutorial/process-model)
- [Electron security recommendations](https://www.electronjs.org/docs/latest/tutorial/security/)
- [Electron sandbox](https://www.electronjs.org/docs/latest/tutorial/sandbox/)
- [Electron session partitions](https://www.electronjs.org/docs/latest/api/session)
- [Electron app packaging](https://www.electronjs.org/docs/latest/tutorial/application-distribution)
- [Windows 10 end of support](https://learn.microsoft.com/en-us/lifecycle/announcements/windows-10-end-of-support)
