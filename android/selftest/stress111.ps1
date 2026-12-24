# Run from the repository on a dedicated test emulator with the debug APK installed.
param([Parameter(Mandatory)][string]$Serial)
$ErrorActionPreference = 'Stop'
if ($Serial -notmatch '^emulator-[0-9]+$') { throw 'Choose an Android test emulator.' }
$package = 'com.levi.browser.debug'
$repo = Resolve-Path (Join-Path $PSScriptRoot '../..')
$sites = Get-Content (Join-Path $repo 'scripts/desktop-bench/sites.txt')
if ($sites.Count -ne 111) { throw 'Expected 111 test sites.' }
$output = Join-Path $repo ('android/build/trial-' + (Get-Date -Format 'yyyyMMdd-HHmmss') + '.txt')
adb -s $Serial shell am force-stop $package
$sites | adb -s $Serial shell -T run-as $package tee files/stress111 | Out-Null
if ($LASTEXITCODE) { throw 'Install the LEVI debug APK on the test emulator first.' }
adb -s $Serial shell run-as $package rm -f files/results111
adb -s $Serial shell am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n "$package/com.levi.browser.MainActivity"
if ($LASTEXITCODE) { throw 'Could not start LEVI.' }
$deadline = (Get-Date).AddMinutes(40)
do {
    Start-Sleep -Seconds 10
    $lines = @(adb -s $Serial shell run-as $package cat files/results111 2>$null)
    if ($lines.Count -gt 1) {
        $lines | Set-Content -Encoding ascii $output
        Write-Host $lines[-1]
        if ($lines[-1] -match '^done ') {
            if ($lines.Count -ne 125 -or $lines[-1] -notmatch ' 111$') { throw "Tab count mismatch. See $output" }
            if ($lines -match ' false ') { throw "Some pages failed verification. See $output" }
            Write-Host "All checks passed. See $output"
            return
        }
    }
    if (!(adb -s $Serial shell pidof $package)) { throw "LEVI stopped. See $output" }
} while ((Get-Date) -lt $deadline)
throw "Trial timeout. See $output"
