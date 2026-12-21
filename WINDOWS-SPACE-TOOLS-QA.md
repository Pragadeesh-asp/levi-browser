# Windows Space tools · local 0.3.0 preview

## Using the preview

Choose Skins on the launcher to expand all six themes. Use the coloured Space button under Sites and their Spaces to choose a destination. Arrow keys, Home, End, Enter and Escape work with the picker.

Open a regular Space and choose **Tools → This Space** on the browsing toolbar. Click the mascot on the launcher for tips.

Use the bookmark star or Ctrl+D and choose This Space only or All Spaces. All Spaces makes independent copies for existing Spaces. Future Spaces can pull bookmarks or saved logins through **Tools → Import from another Space**. Existing URLs and matching site/username pairs are preserved. Private windows do not offer cross-Space actions.

Locked Spaces require Windows Hello for import. Password imports also verify the source master password or Windows Hello and ask for destination approval. The Electron smoke test in scripts/test-space-import.mjs exercises encrypted temporary stores with simulated master-password responses, including cancellation, an incorrect password, duplicates and preservation of existing logins. Windows Hello was not tested interactively.

The packaged bookmark preview was tested with four existing Spaces and one new Space. All four received the shared entry, only the active Space received the local entry, and the fifth imported two bookmarks and skipped both on repeat. Tiles measured 63 × 51 pixels in the test window.

| Tool | Behaviour and limitations |
|---|---|
| Space Lock | Windows Hello prompt on reopening a closed Space. Close all of its windows first. This is an application access check. It does not encrypt profile files or protect them from someone with OS access. No separate LEVI PIN. |
| LEVI Pulse & Privacy | Samples visible dashboard every three seconds. Tab memory is estimated with shared processes apportioned. CPU covers LEVI processes. Battery depends on device support. Recent blocked requests include trackers. Site permissions are listed. No separate verified ad count. |
| Active tab limit | Soft target of 4, 8 or 16 with Auto sleep. Eligible older tabs can sleep after 15 seconds. Protected tabs and manual timers take precedence. No hard byte cap. |
| Focus Mode | Blocks new top-level visits to selected domains and subdomains in this regular Space window for 25 minutes. Existing content, private windows and other Spaces remain available. |
| Space Snapshots | Ten local snapshots, up to 500 web tabs each, including groups, pinned state and bookmarks. Restore adds tabs and merges bookmarks. Export and import handle unencrypted links and bookmarks, without group restoration on import. Keep files private. No credentials, cookies, forms or complete profile backup. |
| Space Transfer | Copies selected bookmark URLs, tab URLs and site rules into a closed Space. Tab copies arrive in a snapshot. Existing destination rules win. Permission grants can be copied. Sources are retained. |
| Tab Islands | Groups loose tabs by site on demand. Existing opener grouping remains available. |
| LEVI Connect | Generates QR codes locally for HTTP(S) links. URLs may include private parameters. No phone sync or Android changes. |
| Extension Compatibility Centre | Manifest warnings for popup, worker, legacy, network and API dependencies before approval. Use an unpacked directory or a locally installed Chrome ID/version folder. No direct Chrome Web Store installation or guarantee of API compatibility. |

## Verification

Production build, lint, typecheck and 77 tests passed. Electron 45.8.2. The existing dependency check schedule for npm is now daily in the local workflow. Installer SHA-512 matched the generated latest.yml. The updater now reports unavailable manifests, checks every six hours when enabled and retries errors after 30 minutes. Published updates require a higher version and a valid release manifest. The manifest checksum alone does not authenticate a publisher.

An isolated development run used 18 tabs and 120 selection cycles with a reload every 15 cycles. The first to last samples span 235 seconds. All samples retained 18 tabs. One tab showed ERR_CONNECTION_CLOSED for example.com throughout the recorded samples. Mean estimated Space memory was 680 MiB, range 549–856 MiB. The sampling included mixed awake and sleeping tabs. This is a short stress run, not extended endurance evidence.

After forced termination of the isolated development process, the packaged executable found and restored 18 of 18 tabs on request. The packaged run also verified theme expansion, Space selection, a Focus Mode block and subsequent successful example.org load, live Pulse numbers, QR canvas generation and restoration of a two-tab snapshot copied to Beta. No personal profile was used.

No end-to-end Windows Hello approval, physical phone scan, released-version upgrade, complete backup file round trip, real third-party extension compatibility matrix, extended endurance run, or fresh installer installation was verified. Existing download pause and resume controls remain, with new history search. No benchmark demonstrates a startup speedup. The preview is unsigned and has not been published.
