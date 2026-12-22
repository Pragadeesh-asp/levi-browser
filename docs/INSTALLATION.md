# Installation

## Windows 10/11 x64

Choose one package from the [Windows 0.3.4 release](https://github.com/Pragadeesh-asp/levi-browser/releases/tag/v0.3.4).

- **Installer:** run [LEVI-0.3.4-Windows-x64-Setup.exe](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.3.4/LEVI-0.3.4-Windows-x64-Setup.exe). Choose a per-user installation or install for all users. Updating an all-users installation can require administrator approval. It adds LEVI to the browsers Windows offers under Default apps, but only you can make it the default. It does not replace or modify Chrome, Edge, Firefox, or their profiles.
- **Portable ZIP:** extract [LEVI-0.3.4-win-x64.zip](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.3.4/LEVI-0.3.4-win-x64.zip) to a writable folder and run `LEVI Browser.exe` from the extracted application folder. Keep the other files and folders beside the executable; the ZIP is a portable *folder*, not a one-file portable executable.

LEVI includes Chromium. Windows does not need Chrome, Edge, Firefox, or Microsoft Edge WebView2 Runtime to browse.

The current builds are unsigned. Windows SmartScreen may show a reputation warning because the publisher has no signing certificate and the file has little download history. That warning describes file reputation; it does not mean the installer is missing Chromium or requires WebView2. Only install a build obtained from a source you trust. Keep Defender and SmartScreen enabled. Compare the output of `Get-FileHash -Algorithm SHA256 .\LEVI-0.3.4-Windows-x64-Setup.exe` in PowerShell with [SHA256SUMS.txt](https://github.com/Pragadeesh-asp/levi-browser/releases/download/v0.3.4/SHA256SUMS.txt). For the ZIP, substitute its filename. Do not run a file if the hash differs.

Back up %LOCALAPPDATA%\LEVI Browser Electron while LEVI is closed. The ZIP uses the same Windows profile location as Setup.

To upgrade, close LEVI and run Setup in the same installation folder. Installed builds with automatic updates enabled can also check for updates on the launcher. Portable users should extract to a new folder. Back up your data first.

LEVI stores its data in `%LOCALAPPDATA%\LEVI Browser Electron`. Removing LEVI does not automatically erase that data. To keep or move a portable installation, back up that data folder separately.

## Linux x64

The native Linux CI job is configured to attach AppImage, DEB, and RPM packages to its workflow run. In this checkout, the x64 AppImage was built under Ubuntu WSL at `release/linux/LEVI-0.3.0-linux-x86_64.AppImage`; it has not been launch-tested. The local DEB/RPM build stopped at the DEB step with a network error.

- **AppImage:** on a Linux system, make the downloaded file executable (`chmod +x LEVI-0.3.0-linux-x86_64.AppImage`) and launch it. On some distributions, AppImage execution also requires FUSE 2 (`libfuse2` or the distribution equivalent).
- **Debian package:** once available from a successful CI run, install the downloaded `.deb` with your distribution's package manager, for example `sudo apt install ./<package>.deb`.
- **RPM:** once available from a successful CI run, install the downloaded `.rpm` with `sudo dnf install ./<package>.rpm` where RPM packaging is supported.

Chromium uses system GUI libraries supplied by the Linux distribution, including GTK, NSS, GBM, ALSA, and X11/Wayland integration. Those are operating-system libraries; no separate browser application is required. The AppImage built here has not been launched on Linux.
