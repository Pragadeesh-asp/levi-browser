# Verification

Verification status: 2026-12-08.

## Automated checks

Run from the repository root:

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

The test suite covers URL resolution and scheme safety, profile ID validation, site comparison, and tracker request matching. `npm run typecheck`, `npm run lint`, `npm test` (3 tests), and `npm run build` pass. Production dependencies report no npm audit advisories; the full development dependency tree reports 8 moderate advisories and no high or critical advisories, all in build tooling.

## Windows runtime checks

The per-user NSIS installer was installed and launched on Windows 11. The packaged launcher and Alpha/Beta windows render from the installed `app.asar` with Chromium bundled; the app does not use Edge WebView2. A packaged-only asset-path issue was fixed by making Vite emit relative asset URLs, then the installer was rebuilt and reinstalled.

Observed in the installed build:

- `https://example.com/` and `https://example.org/` render in separate tabs, and switching tabs restores the selected page and address.
- A bookmark appears in Alpha's Library and on Alpha's new-tab page. The History list records both visited example domains.
- The Privacy Center opens with tracker, cookie, popup, JavaScript, permissions, cookie-list, and selective-clear controls.
- A private window displays the PRIVATE marker and temporary-session notice.
- Alpha and Beta use separate data directories. Beta's bookmarks start empty after saving an Alpha-only bookmark.
- The download-folder chooser saves a destination inside the disposable verification profile. A completed file transfer could not be verified: both a loopback fixture server and a public attachment endpoint failed from this restricted app/network environment.

The verification instance used `LEVI_DATA_DIR` under the repository's ignored `.local-test-data-packaged` directory. The ordinary `%LOCALAPPDATA%\LEVI Browser Electron` data directory was absent before the test run. No other browser profiles or default-browser settings were changed.

Windows outputs are `release/LEVI-0.1.0-win-x64.exe` (per-user installer, 122,736,012 bytes) and `release/LEVI-0.1.0-win-x64.zip` (portable folder archive, 156,093,510 bytes). The ZIP archive listing check passed. Both packages are unsigned because no publisher certificate is configured.

## Linux packaging

The x64 AppImage built in Ubuntu 26.04 under WSL and was copied to `release/linux/LEVI-0.1.0-linux-x86_64.AppImage` (128,688,942 bytes). `file` identifies it as an x86-64 Linux ELF executable. It was not launched, so Linux runtime behavior is unverified.

The combined Linux build stopped while starting the DEB target: electron-builder reported a `RequestError`/`AggregateError` after downloading its FPM helper. The DEB and RPM were not produced. The native Ubuntu CI job is configured to install the RPM build tools before requesting AppImage, DEB, and RPM, but that workflow has not run in this verification record.
