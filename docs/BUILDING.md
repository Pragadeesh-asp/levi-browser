# Build and release

## Requirements

- Node.js 24.x and npm.
- A network connection for the first `npm ci`; npm downloads the locked JavaScript dependencies and the Electron/Chromium binary.
- Windows x64 for the NSIS installer and portable ZIP.
- Linux x64 for AppImage, DEB, and RPM packages. The CI workflow uses an Ubuntu runner.

## Local workflow

```powershell
npm ci
npm run dev:electron
npm test
npm run lint
npm run build
npm run build:win
```

`npm run build:win` writes the NSIS installer and portable ZIP to `release/`. On Linux, run `npm run build:linux`; it first generates the Linux icon sizes and then writes AppImage, DEB, and RPM packages to `release/`.

`electron-builder` packages Electron's Chromium runtime with LEVI. Do not copy only `LEVI Browser.exe` out of the extracted ZIP: it needs the adjacent `resources` folder and bundled runtime files.

## CI

`.github/workflows/ci.yml` runs lint, unit tests, and native packaging on Windows and Ubuntu. The Windows job uploads the installer and ZIP. The Linux job uploads AppImage, DEB, and RPM. Artifacts are attached to the GitHub Actions run; the workflow does not publish a release or sign binaries.

## Updating Electron and Chromium

Electron ships the Chromium revision used by LEVI. Update the Electron dependency deliberately, commit the resulting lockfile, review `npm audit`, then run typecheck, lint, unit tests, the Windows package build, and the native Linux CI build. Keep Electron's renderer sandbox, context isolation, web security, and default certificate validation enabled. Release binaries must be rebuilt whenever Electron is updated. Automatic in-app updates are not implemented.

Dependabot checks npm dependencies and GitHub Actions monthly. Review and merge updates only after the full CI matrix passes.
