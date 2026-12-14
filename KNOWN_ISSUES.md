# Known issues and limitations

- **Unsigned Windows binaries:** the installer has no publisher signature or download reputation yet, so Microsoft Defender SmartScreen may warn on first launch. Signing and a public distribution channel are not configured.
- **Linux packaging and runtime verification:** the x64 AppImage built under Ubuntu WSL but was not launched. The DEB/RPM build stopped at the DEB step with a WSL network `RequestError` after FPM downloaded. Native Ubuntu CI installs RPM tooling and is configured to build all three formats, but has not yet been run.
- **x64 only:** current package targets are Windows x64 and Linux x64. ARM builds are not configured.
- **No automatic updates:** Electron and its bundled Chromium must be updated by rebuilding and distributing a new LEVI release. LEVI does not yet offer an in-app updater.
- **Filter coverage:** built-in tracker rules are a small offline baseline. Optional EasyList/EasyPrivacy updates are user-initiated; lists can miss trackers or block useful requests. There is no cross-device sync for rules.
- **Third-party cookie classification:** request initiators and redirects do not always provide complete first-party context. The current header-based policy can miss some cases or break sign-in flows.
- **Private downloads:** browsing state and download metadata are temporary, but files intentionally saved by the user are kept in the download folder.
- **Browser features not included:** extensions, password storage, synchronization, bookmark import/export, and advanced site isolation controls are not implemented.
- **Profile scope:** Spaces separate persistent browser storage. They are not separate operating-system accounts and do not protect files from other processes running as the same user.
- **Performance:** no controlled resource benchmark has been run against representative websites and many active tabs on this release.

## Website questions (2026-12-14)

- `prompt()` works in the page itself, not inside embedded frames. Embedded frames also still see undecided permissions as denied.
- Going forward to a page that answered a form shows an error; go back and send the form again.

## Passwords (2026-12-14)

- A login saved for one address isn't offered on another address of the same company (for example `accounts.example.com` and `example.com`).
- The browser's own site login box (HTTP Basic) doesn't use saved passwords. There is no sync and no check against leaked-password lists.

## Google sign-in and protected video (2026-12-14)

- Google says it blocks sign-in from browsers built on embedding frameworks, and Electron is one. It decides this itself, so sign-in can be refused in one Space and work in another. LEVI can only explain it and offer the Space's own Edge window.
- Netflix and similar services need Widevine. castLabs' Electron build has it, but a finished app must be signed through their EVS service, which needs an account. Not tried.
- "Leave this page?" is still a Windows box, because the engine needs that answer at once. So are the file pickers.
- YouTube starts a video some seconds later in browsers that block its ads (about 6 seconds in our test). YouTube can also change at any time and show ads again until the lists catch up.
- Updates need a GitHub release that holds `latest.yml` and the installer from `release/`. The installer is not code-signed, so the checksum only proves that it matches the release page.
