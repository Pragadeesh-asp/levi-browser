# LEVI Windows QA follow-up

**Final installed build, default renderer settings — 102 loaded test pages passed.** The app held 103 tabs including the original media tab. Twice checked 102 independent Chromium page targets with unique URLs, completed documents, matching script markers and 100 paragraphs each. No tabs were sleeping, loading or reporting errors. Button actions in pages 1, 51 and 102 returned the expected 42. All 102 closed and the original tab remained usable.

The ramp reached 80 pages in 68.8 seconds including deliberate pacing and system checks. Subsequent batches were limited to five or fewer. Node reported as little as 20 MiB free immediately after the final batch. A later Windows sample showed 514 MiB available physical and about 1.08 GiB free virtual memory. Summed working set was 3.10 GiB across 109 processes, then 0.55 GiB across seven after closing the test tabs. The laptop was under significant pressure. This run demonstrates functional capacity for this workload, not comfortable use at 100 heavy sites or proof against leaks.

After closing the stress tabs, google and best laptops returned the expected Google Search titles and URLs. google.com, GitHub and YouTube returned their homepage titles and HTTPS URLs. The browser exited with code 0. Chromium logged a WidgetHost message rejection once during the final session without a correlated visible failure. Monitor it during longer runs. The temporary server was stopped.

Local 0.3.0 builds based on 203eab2. Windows x64, Electron 45.7.0. All runtime tests used disposable Spaces under Windows Temp. The harness drove renderer controls and LEVI IPC through a loopback debugging connection. No production profiles were used as test fixtures. No public release.

## Fixes and evidence

| Finding | Change and result |
|---|---|
| Lost cleanup on failed writes | Persist intent before closing windows or removing data. Commit the remaining catalog atomically before folder cleanup. Two new tests cover repeated failed writes and failed catalog commit. The startup sweep protects live IDs. Existing folders also prevent ID reuse. Other transfer and download operations are still not a single rollback transaction. |
| Duplicate delete | Main process rejects overlapping deletion. Choice controls, Back and Escape are guarded during the request. Both tested modes disabled Back and Erase while busy. |
| Back disabled on next use | Finally resets controls. Back was enabled at the start of both consecutive deletions. |
| New Space offered Close its window | Visibility now depends on an existing open Space. Checked the new form in the installed app. |
| Attachment looked like a navigation error | Correlate recent attachment URLs and use a neutral message for unresolved cancellations. A complete 11-byte download matched the expected payload. A deliberately truncated response was recorded as interrupted. No spurious ERR_ABORTED in this run. |
| New certificate indicator issue | The expired certificate was rejected but the original toolbar still displayed a lock. The final revision changes the indicator on failed navigation. |

## Stress and responsiveness

The first installed revision ran both stress tests. Each URL served a real HTML document from loopback with a unique page number, canvas drawing, JavaScript, a button, links and 100 paragraphs. These are lightweight same-origin documents. They do not simulate 102 independent heavy sites. Counts below exclude the original tab.

| Run | Evidence |
|---|---|
| Default settings | Stopped the ramp at 40 loaded documents for memory pressure. 47 processes and 3.70 GiB summed working set. The session file contained 41 entries after clean exit. |
| Second run | Requested Chromium renderer process limit 8 for this launch only. The 108 processes observed at 102 loaded tabs show this did not impose an eight-process ceiling. Paused at 60 then resumed in batches after checking free RAM and commit headroom. |
| 102 loaded plus original | Verified twice through separate page targets. 102 unique URLs, complete document state, matching JavaScript marker and 100 paragraphs each. LEVI reported zero sleeping, loading or failed tabs. Tabs 1, 51 and 102 handled button clicks. Selection IPC took 47, 45 and 54 ms, excluding visual paint. |
| Pressure and recovery | At 60 pages, 66 processes and 4.74 GiB summed working set. At 102, 108 processes and 2.56 GiB with about 1 GiB free virtual memory. Closed all 102 and returned to one tab, six processes and 0.65 GiB. Windows can trim working sets and shared memory can count multiple times. The smaller later figure does not imply reduced demand. |

## Comparison

Ten sequential loopback navigations per browser. All ten returned 100 paragraphs. Median navigation timing loadEventEnd was 39 ms for LEVI, 43 ms for Edge and 42 ms for Brave, rounded. First loads were 364, 127 and 147 ms respectively. Edge and Brave ran headless during packaging, LEVI ran with a visible window through the address field. These figures exclude browser startup and address submission and are unsuitable for ranking. DuckDuckGo Desktop was detected but not benchmarked.

## Additional runtime checks on the first revision

- Closed and reopened a private window. Both began without Alpha's cookie or storage marker. The private marker did not return on reopening. Neither private URL appeared in normal history. Beta also saw neither Alpha marker.
- A synthetic login saved through the password manager command and a duplicate was rejected. An earlier malformed request with a missing note was rejected. No personal accounts or passwords were used. Electron reported a safeStorage deprecation warning.
- Seeded Beta's test registry with a local Manifest V3 extension. Its content script set the expected marker on the local page. This checks loading, not the folder picker or Web Store compatibility.
- Moved open Beta to closed Receiver. The bookmark arrived. Erased closed Receiver. Both dialogs closed without Back. Recreating Beta allocated a different ID. Both old partitions logged EBUSY and remained queued before restart.
- Forced a single disposable page renderer crash. LEVI displayed recovery guidance. Reload returned all 100 paragraphs. Whole-process crash and power failure remain untested.
- Chromium exposed a named button to accessibility tools. A basic toolbar scan found no visible button lacking text, title and aria-label simultaneously. This is not screen reader or keyboard certification.
- A muted synthetic canvas stream advanced to 1.08 seconds at 320 pixels wide. A local peer connection reached connected state. No inbound frame count was established in the first check.

## Final installed revision

Both NSIS installs returned code 0. The normal profiles.json hash matched across each install. The installed app.asar matched the corresponding unpacked build by SHA-256 each time. The application version remains 0.3.0. Local unsigned installer SHA-256 is `03F0FF4AFAD33E0BD13EDBA2D4BBC4ADAEAA3C267C4639F97CA2E421F570B8FE`.

- After restart, the pending removal list was empty. The original Beta and Receiver profile and Chromium folders were absent. Alpha and the newly named Beta folder survived. Alpha's local storage marker also survived.
- The expired.badssl.com probe returned ERR_CERT_DATE_INVALID and the revised toolbar displayed “⚠ Load failed”. Certificate verification remained on.
- Generated VP8 WebM, 320 × 180 at 24 fps. At 2.31 seconds the player reported 58 frames and zero dropped. In a second WebRTC probe the receiving muted video advanced to 3.40 seconds with connected peers on the same laptop.
- Desktop Node tests 75 passed, zero skipped. Production build including TypeScript, lint, syntax and whitespace checks passed. The Android debug JVM suite ran again with Gradle --rerun. Seven cases, zero failures or errors.

## Limits of this audit

No physical Android device appeared in adb devices. No emulator or system images were installed in the Android SDK. No phone UI tests were run. Windows reported external power and 100% charge, so battery discharge was not measured. A measured multi-hour soak, full browser crash recovery, assistive technology walkthrough, physical camera and microphone calls, DRM playback, real account sign-in, password autofill, extension picker, permission grant and denial flows, and third-party extension compatibility remain unverified. Notification permission was read as default without granting access. No competitive performance claim or release certification follows from these samples.
