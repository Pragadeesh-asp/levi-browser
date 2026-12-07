# Privacy and browser data

LEVI does not include analytics, advertising identifiers, or a LEVI-operated telemetry endpoint. Browsing data remains on the device. Visiting a website still sends the network requests required by that website. Updating EasyList and EasyPrivacy sends direct HTTPS requests to their list hosts only after the user selects **Update EasyList + EasyPrivacy**.

## Local storage

The Windows data root is `%LOCALAPPDATA%\LEVI Browser Electron`; Linux uses Electron's application-data directory. LEVI keeps profile metadata, bookmarks, history, privacy choices, download metadata, filter-list updates, and Chromium session data there. Each Space uses a separate persistent Electron session partition. This separates browser storage between LEVI Spaces; it is not a Windows account or filesystem security boundary.

LEVI does not inspect, import, copy, or modify Chrome, Edge, or Firefox profiles.

## Privacy controls

- Built-in tracker rules are enabled by default. EasyList and EasyPrivacy can be added by a user-initiated update. Filter matches and request details are kept in memory for the current app session; saved allow/block exceptions remain local to their Space.
- Third-party cookie blocking removes third-party `Cookie` request headers and `Set-Cookie` response headers. Top-level site cookies remain available. Web standards and redirects can make third-party classification imperfect.
- Pop-ups are blocked by default. JavaScript is enabled by default for compatibility and can be disabled globally or per website.
- Camera, microphone, location, notification, and clipboard permissions are denied unless the user responds to LEVI's prompt. Remembered grants appear in the Privacy Center and can be revoked.
- Cookie values are never shown in the interface. Users can list and remove cookies for the active site.
- The Privacy Center can clear cookies, cache, website storage, history, and download-list metadata. Clearing a download entry does not delete the downloaded file.

## Private windows

Private windows use a non-persistent session partition. LEVI keeps no private history or download metadata and clears the session when the window closes. A file the user explicitly downloads is saved to the chosen download folder and remains there after the private window closes. Network requests still reach visited sites and any allowed resources.

## Security boundaries and limitations

Remote pages run in sandboxed Chromium web contents without a preload bridge or Node integration. The LEVI chrome uses a narrow allowlisted IPC bridge. Only HTTP and HTTPS page navigation is allowed; pop-up windows are denied, and Chromium certificate validation remains enabled. Separate Spaces isolate cookies and storage, but share the same Windows user and application process family.

Tracker lists are not exhaustive, and blocking can affect site functionality. LEVI does not currently provide an independently audited anti-fingerprinting system, extension sandbox, password manager, sync service, or automatic update mechanism. See [known issues](../KNOWN_ISSUES.md).
