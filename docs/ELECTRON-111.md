# LEVI Windows Electron performance check · 22 December 2026

The Windows baseline was the existing windows033 unpacked 0.3.3 build. The optimized run used electron-next, then electron-final added lazy saved-session creation, the Windows shell identity fix and Pulse cards. Those later changes were exercised in separate packaged session and Tools checks. The complete live stress run was on electron-next. No WebView2 or Android changes.

## 111 real pages

One sequential run per build, fresh isolated data directories on the same laptop, online AC power at 100%, eight logical CPUs. The workload in scripts/desktop-bench/sites.txt uses 111 public documentation URLs across Python, Linux man pages, Go, PostgreSQL, RFC Editor, SQLite and W3C. Each address went through the address bar. The check looked for the exact URL, a completed DOM, HTTP 2xx, at least 500 visible text characters and no common error title. There was a 750 ms initial wait and 250 ms polling. This is a documentation workload with automatic sleeping. It does not measure 111 simultaneously active renderers or heavy video applications.

| Observation | Before | Optimized |
|---|---:|---:|
| Successful initial loads | 111/111 | 111/111 |
| Successful revisits | 12/12 | 12/12 |
| Elapsed through settled sample | 209.66 s | 217.15 s |
| Median initial check | 1073 ms | 1057 ms |
| Mean initial check | 1355 ms | 1432 ms |
| Highest sampled private memory | 2224 MiB | 2110 MiB |
| Highest sampled working set | 2991 MiB | 2818 MiB |
| Settled private memory | 1876 MiB | 1669 MiB |
| Settled working set | 2223 MiB | 1877 MiB |
| Idle private memory | 1431 MiB | 1308 MiB |
| Idle working set | 1829 MiB | 1538 MiB |
| Idle processes / sleeping tabs | 14 / 103 | 12 / 105 |
| Estimated CPU during load | 22.26% | 21.10% |
| Estimated CPU while idle | 8.80% | 8.01% |
| Estimated CPU during revisits | 37.03% | 29.08% |
| Median wake | 780 ms | 628.5 ms |
| Mean wake | 901 ms | 973 ms |
| 90th percentile wake | 1251 ms | 2149 ms |
| Slowest wake | 2703 ms | 4050 ms |
| Post-revisit private memory | 1767 MiB | 1812 MiB |
| Post-revisit working set | 2628 MiB | 2755 MiB |

After 5 s settling and another 60 s idle, private memory was 8.6% lower and working set 15.9% lower. The lower idle CPU is encouraging, though 8% is still substantial. Total elapsed time through settling increased 3.6%. Ten of twelve revisits were quicker. SQLite about went from 2703 to 4050 ms and W3C Selectors from 1251 to 2149 ms. Network and machine load vary, so these results cannot isolate why. Memory immediately after the burst rose 45 MiB private. The sleeping policy gives recently active pages at least 15 seconds before discarding under the new target.

Memory sums Windows process counters by build path. Private bytes are committed memory. Working sets can double count shared pages. Samples are periodic and can miss peaks. CPU uses accumulated sampled per-process CPU seconds divided by elapsed wall time and core count within each phase. One-second sampling can miss short processes and final CPU time at process exit. Idle samples begin after settling. No battery discharge, wattage or runtime was measured.

## Restoring a saved workspace

The separate restore test seeded all 111 addresses into the isolated Alpha session, verified the entire ordered list and 110 sleeping tabs, then checked HTTP 200 and completed page content on tabs 1, 56 and 111. Timings include automation. The strip check observes DOM presence, not pixel paint.

| Metric | Before | Final |
|---|---:|---:|
| Restore command returned | 1228 ms | 68 ms |
| All 111 tab elements present | 1606 ms | 299 ms |
| First page complete from restore | 3394 ms | 2280 ms |
| DevTools targets after first page | 114 | 4 |
| Tab 56 complete after selection | 3188 ms | 2940 ms |
| Tab 111 complete after selection | 3566 ms | 3454 ms |

Sleeping tabs now release native views. Restored tabs create secured views on demand. Tab updates are batched over 16 ms and unchanged sleeping tab controls reused. In automatic mode, a Space with 24+ tabs targets six live tabs on AC. Battery mode targets four. Explicit limits take priority. Existing protection checks remain. Usage polling changes from 3 seconds to 5 on AC and 15 on battery. Battery mode was not exercised on this plugged-in machine.

## Windows and interface

Verified the actual taskbar with both versions running. The old instance still showed Electron even with correct window icons. The final packaged window displayed the lime L in its own group. The Windows app ID now matches the packaged shell identity, with a dedicated ICO and separate development identity. The old product GUID is pinned for NSIS upgrades. The installed app, user pins and profiles were left alone. No in-place upgrade test.

Tools now highlights Space tools first. The packaged smoke check opened all nine sections, verified a single selected panel and checked direct Import access. No lock, transfer or data-changing action was executed. Typecheck, lint, production build and 77 unit tests passed.

## Reproduce

Use PowerShell 7 at the project root. Supply an unpacked Windows build in release/windows033 or release/electron-final. Run pwsh -NoProfile -File scripts/desktop-bench/run.ps1 electron-final for live navigation. Add -Restore or -Smoke for the shorter independent checks. Close prior copies of the test executable first. Each run uses an isolated temporary profile, loopback debugging on port 19377 and a fresh release/bench-* result directory. Keep that port free. These are local development builds and have not been published.
