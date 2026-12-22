# LEVI Windows 0.3.4 • Electron repeat test

The comparison uses three packaged Windows runs on the same laptop. The middle column is the previous optimized 0.3.3 stress run. The last column is the exact 0.3.4 build packaged for installation. The previously installed 0.3.0 copy was not a benchmark baseline.

## Findings

- Idle CPU dropped from 8.01% to 0.13%. LEVI stops decorative animations behind an active website and in unfocused windows. While idle, the test observed no running animations on the chooser or toolbar. Battery runtime remains unmeasured because the laptop stayed plugged in.
- Loading through the settled sample took 13.06 seconds less. Median initial time held steady. The slowest initial check was 109 ms longer.
- Average wake time fell 20%. The slowest two revisits, SQLite and W3C, accounted for most of the improvement. Median wake increased by 41.5 ms. Network variation and 250 ms polling limit precision. The new code avoids a duplicate wake layout and preserves unchanged sleeping tab elements.
- After rapid tab switching, working set dropped 337 MiB and private memory dropped 48 MiB. Automatic sleeping in large Spaces now checks excess background tabs after five seconds of inactivity on the next scheduled sweep. Explicit caps, manual timers and active work safeguards still apply.
- Peak private commitment rose by 178 MiB and idle working set rose 69 MiB. The GPU process alone accounted for around 1008 MiB private during an idle spot check. Hardware acceleration remains enabled. These results do not establish a memory leak or its absence.
- Average CPU during the revisit burst rose 2.8 percentage points. Total sampled processor time for that shorter burst fell from 28.83 to 23.98 CPU seconds.

## Measurement method

Fresh isolated profiles, same 111 unique live documentation URLs across seven hosts, same order, 12 revisits and a one-minute idle interval. Checks require the exact URL, a complete document, HTTP 2xx, at least 500 characters of visible text and no common error title. The browser may sleep tabs throughout. This measures many open tabs, not 111 concurrently active pages. No video or heavy web applications in this workload.

Settled means after five seconds of rest, idle means after another minute, and end means immediately after the revisit burst. CPU rows cover the preceding load, idle or revisit interval. One-second Windows process polling can miss short processes or their final CPU time. CPU percentages are normalized across eight logical processors. Private memory is committed memory. Working sets can include shared pages more than once. Highest samples may miss transient peaks. Each column represents one run, so small differences can reflect network or system activity.

| Measurement | Original 0.3.3 | First optimization | 0.3.4 |
|---|---:|---:|---:|
| load verified | 111/111 | 111/111 | 111/111 |
| load median (ms) | 1073 | 1057 | 1057 |
| load mean (ms) | 1354.5 | 1432 | 1340.2 |
| load p90 (ms) | 2130 | 2381 | 1826 |
| load maximum (ms) | 6360 | 6338 | 6447 |
| revisit verified | 12/12 | 12/12 | 12/12 |
| revisit median (ms) | 780 | 628.5 | 670 |
| revisit mean (ms) | 901.1 | 973.3 | 778.2 |
| revisit p90 (ms) | 1251 | 2149 | 1201 |
| revisit maximum (ms) | 2703 | 4050 | 2183 |
| Elapsed through settled sample (s) | 209.664 | 217.152 | 204.093 |
| settled CPU (%) | 22.26 | 21.1 | 20.75 |
| settled CPU seconds | 363.66 | 360.83 | 331.73 |
| idle CPU (%) | 8.8 | 8.01 | 0.13 |
| idle CPU seconds | 42.92 | 38.27 | 0.64 |
| end CPU (%) | 37.03 | 29.08 | 31.88 |
| end CPU seconds | 34.08 | 28.83 | 23.98 |
| Highest sampled private (MiB) | 2224 | 2110 | 2288 |
| settled private (MiB) | 1876 | 1669 | 1980 |
| idle private (MiB) | 1431 | 1308 | 1309 |
| end private (MiB) | 1767 | 1812 | 1764 |
| Highest sampled working set (MiB) | 2991 | 2818 | 2755 |
| settled working set (MiB) | 2223 | 1877 | 1976 |
| idle working set (MiB) | 1829 | 1538 | 1607 |
| end working set (MiB) | 2628 | 2755 | 2418 |
| settled sleeping tabs | 103 | 104 | 105 |
| idle sleeping tabs | 103 | 105 | 105 |
| end sleeping tabs | 97 | 98 | 101 |
| Idle processes | 14 | 12 | 12 |

## Individual revisits (milliseconds)

| Page | Original | First optimization | 0.3.4 |
|---|---:|---:|---:|
| 1 · www.rfc-editor.org | 416 | 318 | 340 |
| 9 · www.sqlite.org | 2703 | 4050 | 2183 |
| 17 · pkg.go.dev | 1084 | 702 | 940 |
| 25 · man7.org | 784 | 565 | 676 |
| 33 · man7.org | 782 | 629 | 602 |
| 41 · www.rfc-editor.org | 398 | 289 | 330 |
| 49 · man7.org | 778 | 628 | 733 |
| 57 · www.rfc-editor.org | 383 | 316 | 332 |
| 65 · www.rfc-editor.org | 414 | 331 | 305 |
| 73 · docs.python.org | 1100 | 1043 | 1032 |
| 81 · man7.org | 720 | 660 | 664 |
| 89 · www.w3.org | 1251 | 2149 | 1201 |

## Saved session and checks

A separate cold restore seeded 111 addresses in order. The test verified all 111 records, 110 initially sleeping tabs and the selected tab and ordering in the actual tab strip at positions 1, 56 and 111. All three selected pages returned HTTP 200 with completed content.

| Saved session | Original | First optimization | 0.3.4 |
|---|---:|---:|---:|
| Command returned | 1228 ms | 68 ms | 69 ms |
| All tab elements present | 1606 ms | 299 ms | 290 ms |
| First page completed | 3394 ms | 2280 ms | 1245 ms |
| Page 56 completed | 3188 ms | 2940 ms | 3601 ms |
| Page 111 completed | 3566 ms | 3454 ms | 3476 ms |

Typecheck, lint, production build, packaged launch, 77 unit tests and nine Space tools sections passed. The first Tools smoke run under packaging load failed before the browser window was available. The harness now waits for the actual controls and passed on rerun. The live benchmark timing logic was unchanged.

To reproduce, use PowerShell 7 at the project root and run `pwsh -NoProfile -File scripts/desktop-bench/run.ps1 windows034`. Use -Restore or -Smoke for separate focused checks. Input is scripts/desktop-bench/sites.txt. The comparison uses release/bench-windows033-194427, release/bench-electron-next-195011 and release/bench-windows034-200458. The separate restore and UI runs are release/bench-windows034-200951 and release/bench-windows034-201127.

## Local installation

The unsigned Windows x64 setup upgraded 0.3.0 to 0.3.4 in place. Setup returned zero. The installed program, app.asar and ICO matched the tested files by SHA-256. The running version displayed the LEVI icon on the Windows taskbar. Existing Windows shortcuts still report the prior shell ID and target the correct executable.

The browser was closed normally. A separate local pre-upgrade backup was checked against the browser and shared data trees. All files matched again immediately after setup. After launching, the profile list and per-Space documents remained unchanged and the expected storage partitions were present. No live sign-ins or password values were inspected.

Installer SHA-256 is FEA5B2BA21CA5BE1C5B28E888B79EB55CBD7E68A6164AB567FB4A94080A49523.
