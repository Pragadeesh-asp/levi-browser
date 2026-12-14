// Windows Hello (PIN, fingerprint or face), through Windows' own consent window. Electron only
// offers this on macOS, so the fixed script below runs in the PowerShell that ships with Windows.
import { spawn } from 'node:child_process'
import { join } from 'node:path'

const script = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$kind = 'Windows.Security.Credentials.UI'
[void][Windows.Security.Credentials.UI.UserConsentVerifier, Windows.Security.Credentials.UI, ContentType = WindowsRuntime]
$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation\`1' } | Select-Object -First 1
function Wait-Answer($work, $type) { $task = $asTask.MakeGenericMethod($type).Invoke($null, @($work)); $task }
$ready = Wait-Answer ([Windows.Security.Credentials.UI.UserConsentVerifier]::CheckAvailabilityAsync()) ([Windows.Security.Credentials.UI.UserConsentVerifierAvailability])
if ($env:LEVI_HELLO -eq 'check') { [Console]::Out.Write("$($ready.Result)"); exit }
if ("$($ready.Result)" -ne 'Available') { [Console]::Out.Write("$($ready.Result)"); exit }
$front = Add-Type -PassThru -Name Front -Namespace Levi -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr w); [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();'
$task = Wait-Answer ([Windows.Security.Credentials.UI.UserConsentVerifier]::RequestVerificationAsync($env:LEVI_HELLO)) ([Windows.Security.Credentials.UI.UserConsentVerificationResult])
for ($i = 0; $i -lt 40 -and -not $task.IsCompleted; $i++) {
  $w = $front::FindWindow('Credential Dialog Xaml Host', $null)
  if ($w -ne [IntPtr]::Zero) { if ($front::GetForegroundWindow() -eq $w) { [Console]::Error.Write('front'); break }; [void]$front::SetForegroundWindow($w) }
  Start-Sleep -Milliseconds 100
}
[Console]::Out.Write("$($task.Result)")
`
const shell = join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe')

function run(message, limit) {
  if (process.platform !== 'win32') return Promise.resolve('DeviceNotPresent')
  return new Promise(done => {
    const child = spawn(shell, ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], {
      windowsHide: true, timeout: limit, env: { ...process.env, LEVI_HELLO: message }, stdio: ['ignore', 'pipe', 'pipe'],
    })
    let out = '', problem = ''
    child.stdout.on('data', data => { out += data }); child.stderr.on('data', data => { problem += data })
    child.on('error', () => done('Failed'))
    child.on('close', () => { if (process.env.LEVI_HELLO_TRACE) console.error(problem.slice(0, 1500)); done(out.trim() || 'Failed') })
  })
}

let known = null
/** Is Windows Hello set up on this computer? */
export function helloReady() { return known ??= run('check', 20_000).then(answer => { if (answer !== 'Available') known = null; return answer === 'Available' }) }
/** True only when Windows says the person proved who they are. */
export async function helloAsk(message) { return (await run(message, 120_000)) === 'Verified' }
