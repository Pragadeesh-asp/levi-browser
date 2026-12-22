param([ValidateSet('windows033','electron-next','electron-final', 'windows034')]$Build, [switch]$Smoke, [switch]$Restore)
$ErrorActionPreference='Stop'
if(!$Build -or ($Smoke -and $Restore)){throw 'Specify a build and at most one test mode'}
if([Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port -contains 19377){
 throw 'Test debugging port 19377 is already in use'
}
$exe=(Resolve-Path "release/$Build/win-unpacked/LEVI Browser.exe").Path
if(Get-Process 'LEVI Browser' -ErrorAction SilentlyContinue|Where-Object Path -eq $exe){throw 'Close the test build first'}
$dir=New-Item -ItemType Directory ("release/bench-"+$Build+"-"+(Get-Date -Format 'HHmmss'))
$dir.FullName
$env:LEVI_BENCH_DIR=$dir.FullName
$env:LEVI_BENCH_BUILD=$Build
$env:LEVI_DATA_DIR=Join-Path $env:TEMP ("levi-benchmark-"+[guid]::NewGuid())
if($Restore){
 $profileDir=New-Item -ItemType Directory -Path "$env:LEVI_DATA_DIR/profiles/alpha" -Force
 ConvertTo-Json -InputObject @(Get-Content scripts/desktop-bench/sites.txt) | Set-Content "$profileDir/last-session.json" -Encoding utf8NoBOM
}
Add-Type -AssemblyName System.Windows.Forms
$p=Start-Process -FilePath $exe -WindowStyle Hidden -ArgumentList '--remote-debugging-port=19377','--remote-debugging-address=127.0.0.1' -PassThru
Start-Sleep 3
if($p.HasExited){throw "Test process stopped"}
$scriptPath=if($Restore){"scripts/desktop-bench/restore.cjs"}elseif($Smoke){"scripts/desktop-bench/smoke.cjs"}else{"scripts/desktop-bench/check.cjs"}
$job=Start-Process node.exe -ArgumentList $scriptPath -WindowStyle Hidden -RedirectStandardError "$dir/err.txt" -RedirectStandardOutput "$dir/out.txt" -PassThru
$times=@{}
while(!$job.HasExited){
 $procs=@(Get-Process 'LEVI Browser' -ErrorAction SilentlyContinue|Where-Object Path -eq $exe)
 foreach($proc in $procs){try{$times[$proc.Id]=$proc.TotalProcessorTime.TotalSeconds}catch{}}
 $b=[Windows.Forms.SystemInformation]::PowerStatus
 [pscustomobject]@{stamp=[DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds();cpu=($times.Values|Measure-Object -Sum).Sum;cores=[Environment]::ProcessorCount;battery=$b.BatteryLifePercent;power=$b.PowerLineStatus.ToString();n=$procs.Count}|ConvertTo-Json -Compress|Add-Content "$dir/cpu.jsonl" -Encoding utf8
 Start-Sleep -Milliseconds 1000
}
Get-Content "$dir/err.txt"
if(!$p.WaitForExit(4500)){$p.CloseMainWindow()}
exit $job.ExitCode
