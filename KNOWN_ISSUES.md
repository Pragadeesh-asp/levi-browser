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
