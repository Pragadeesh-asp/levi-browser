# Verification

Verification status: 2026-12-08.

## Automated checks

Run from the repository root:

```powershell
npm run typecheck
npm run lint
npm test
npm run build:win
```

All four checks pass. The test suite has 4 passing tests covering URL resolution and scheme safety, profile ID validation, site comparison, and navigation error descriptions. The Windows build completed and produced both the NSIS installer and portable ZIP.

## Windows runtime checks

The final per-user NSIS installer was installed over the existing installation at `%LOCALAPPDATA%\Programs\LEVI Browser` and launched from that installed path. Browser pages render in Electron's `WebContentsView` using bundled Chromium; the build does not depend on Edge WebView2. TLS certificate validation and `webSecurity` remain enabled.

Observed in the final installed build:

- `https://www.google.com/` loaded the live Google home page.
- Typing `LEVI configurable search verification` in the address bar with Bing selected opened live Bing results. The search engine selector remained configurable.
- `https://www.youtube.com/` loaded the live YouTube interface and navigation.
- `https://github.com/` loaded GitHub's live homepage.
- `http://example.com/` loaded over HTTP.
- Back returned from example.com to GitHub; Forward returned to example.com; Reload loaded it again.
- Google and YouTube remained independently loaded in two tabs, and switching tabs preserved each page and URL.
- A deliberately invalid `.invalid` host produced an in-page DNS error with the failed address and Retry control.
- An HTTPBin attachment completed as `levi-attachment-final.txt` (136 bytes) in LEVI Downloads. The final build showed no page-load error for the completed attachment. The file was saved only under the isolated test profile's download directory.

The installed Chromium content view and external network requests were functional. The failure found during investigation was in navigation state handling: Chromium can report `ERR_ABORTED` or `ERR_FAILED` when a main-frame response is handed to the download manager. LEVI previously surfaced that handoff as a website error. The download event is now tied to the active tab navigation so successful attachments leave the current page and history state intact; ordinary navigation failures still show a useful error. No certificate checks or browser security settings were weakened.

The verification run used `LEVI_DATA_DIR` under `.local-test-data-navigation-final`, and set its download destination to that same isolated test root. The installed application was upgraded at its original per-user path. No normal browser profile, default-browser setting, or existing LEVI user profile was used or changed by the live checks.

Final Windows outputs:

- `release/LEVI-0.1.0-win-x64.exe` — per-user installer, 122,737,722 bytes.
- `release/LEVI-0.1.0-win-x64.zip` — portable folder archive, 156,095,295 bytes.

Both packages are unsigned because no publisher certificate is configured; SmartScreen may still warn for downloaded copies.

## Linux packaging

The x64 AppImage built in Ubuntu 26.04 under WSL and was copied to `release/linux/LEVI-0.1.0-linux-x86_64.AppImage` (128,688,942 bytes). `file` identifies it as an x86-64 Linux ELF executable. It was not launched, so Linux runtime behavior is unverified.

The combined Linux build stopped while starting the DEB target: electron-builder reported a `RequestError`/`AggregateError` after downloading its FPM helper. The DEB and RPM were not produced. The native Ubuntu CI job is configured to install the RPM build tools before requesting AppImage, DEB, and RPM, but that workflow has not run in this verification record.
