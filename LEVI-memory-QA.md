# LEVI for Windows · Memory and sleeping tabs

## Matched comparison

On a Windows laptop with 7.3 GiB usable RAM, the installed 0.3.0 baseline (e71ad0b) and optimized unpacked Windows build used separate fresh profiles. Each ran the same first 55 public HTTPS addresses through LEVI's address bar, with a short settling period. Both also had one blank tab. The old default was 30 minutes. The new default is Auto.

| At 55 web tabs | Original | Auto | Change |
|---|---:|---:|---:|
| Process private bytes | 3.66 GiB | 1.54 GiB | −58.0% |
| Sum of working sets | 4.80 GiB | 2.06 GiB | −57.2% |
| Processes | 61 | 14 | −47 |
| Sleeping tabs | 0 | 47 | +47 |
| Web tabs still awake | 55 | 8 | −47 |

Windows private bytes measure committed private memory. Summed working sets can double-count shared pages. These are individual snapshots. The savings come principally from unloading background pages. Waking reloads them, so transient site state can reset and an offline reload may fail.

The original run stopped at 55 when Windows reported 1,250,308 KiB free virtual memory, below the harness safety threshold. This was a precaution, not a crash. No 100-tab baseline or baseline endurance percentage is available. The earlier local fixture test used a different workload.

## Public web workload

The optimized build opened 112 addresses in about 204 seconds. Chromium reported complete documents with more than 100 characters and no obvious challenge or error title for 111 distinct URLs across Python, Go, W3C, Linux man pages, PostgreSQL, SQLite and RFC Editor. RFC 7000 returned a 404 and was excluded. Checks ran in batches during loading. At the end 104 web tabs slept, 8 were awake and private memory was 1.61 GiB. Peak sampled private memory during loading was 2.02 GiB. These pages are documentation, with no signed-in apps, video streams or simultaneous 100-renderer test.

The first endurance attempt reached minute 53 with all tabs present, 110 asleep and 0.91 GiB private memory. All 11 wake checks succeeded. From minute 54 the monitoring connection failed following an interruption. The cause of process termination was not established. Later failed polls do not count toward stability time.

## Policy and safeguards

Auto scans every five seconds across browser windows. Under normal conditions it gives the 16 most recently used tabs five idle minutes and older tabs one minute. Below 15% free physical memory (threshold capped at 2 GiB), tabs outside the most recent eight become eligible after 15 seconds. These are minimum ages. Protected pages and active work can delay sleeping.

Visible tabs, edited forms, media, reader view, file selections, non-GET submissions, active downloads in the window and incomplete frame checks can prevent sleep. Real input triggers a flag without sending field contents. This avoids treating prefilled examples on documentation sites as drafts. An edited page may remain awake even after saving until the next full navigation. Background pages that keep state only in JavaScript may lose it on reload.

Existing fixed timers and Never remain in effect. Select **Sleeping tabs → Auto** or use **Sleep tabs automatically** in the command bar. No change to Android or existing user profiles.

## Shortened repeat and rapid switching

A fresh run loaded all 111 previously verified URLs plus one blank tab. Windows had substantially more virtual memory available, so this run is separate from the matched comparison. Private bytes fell from 1.14 GiB at the end of loading to 0.62 GiB at minute 12 with 109 tabs sleeping and two web tabs awake. All three scheduled wakes succeeded. The run was shortened on request. Neither run establishes two-hour stability.

24 additional sleeping pages were selected sequentially. All 24 reached the expected URL with a complete document and over 100 characters within seven seconds each. Median was 882 ms, mean 924 ms, nearest-rank p95 2.19 s and maximum 2.64 s. Timing includes polling, network and browser cache effects. A synthetic draft inserted through Chromium input into a temporary textarea remained intact and awake after switching away and selecting Sleep other tabs. Nothing was submitted.

Typecheck, lint, production build, main process syntax check and all 76 unit tests passed. Tested the unpacked build in release/memoryQA2/win-unpacked. No installer replacement or public release.

