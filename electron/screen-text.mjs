import { spawn } from 'node:child_process'
import { join } from 'node:path'

// The script is constant. Only PNG bytes enter stdin. No file, URL,
// recognized text or chat message is substituted into the command line.
const recognize = String.raw`
$ErrorActionPreference='Stop'
[Console]::OutputEncoding=[Text.UTF8Encoding]::new($false)
Add-Type -AssemblyName System.Runtime.WindowsRuntime
$null=[Windows.Media.Ocr.OcrEngine,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Graphics.Imaging.BitmapDecoder,Windows.Foundation,ContentType=WindowsRuntime]
$null=[Windows.Storage.Streams.InMemoryRandomAccessStream,Windows.Foundation,ContentType=WindowsRuntime]
$method=[System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Length -eq 1 -and $_.GetParameters()[0].ParameterType.Name -like 'IAsyncOperation?1'
} | Select-Object -First 1
function Await-Result($op,[Type]$type) {
  $operation=$method.MakeGenericMethod($type).Invoke($null,@($op))
  $operation.GetAwaiter().GetResult()
}
$ocr=[Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
if(!$ocr){exit 4}
$stream=[Windows.Storage.Streams.InMemoryRandomAccessStream]::new()
$out=[IO.WindowsRuntimeStreamExtensions]::AsStreamForWrite($stream)
[Console]::OpenStandardInput().CopyTo($out)
$out.Flush()
$stream.Seek(0)
$decoder=Await-Result ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
$bitmap=Await-Result ($decoder.GetSoftwareBitmapAsync([Windows.Graphics.Imaging.BitmapPixelFormat]::Bgra8,[Windows.Graphics.Imaging.BitmapAlphaMode]::Premultiplied)) ([Windows.Graphics.Imaging.SoftwareBitmap])
$result=Await-Result ($ocr.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
[Console]::Write(($result.Lines | ForEach-Object { $_.Text }) -join [Environment]::NewLine)
`

export function readPng(png) {
  if (process.platform !== 'win32') throw new Error('Screen text recognition is available on Windows.')
  return new Promise((resolve,reject)=>{
    const child=spawn(join(process.env.SystemRoot, 'System32/WindowsPowerShell/v1.0/powershell.exe'),
      ['-NoProfile','-NonInteractive','-Command',recognize], {windowsHide:true, timeout:45000})
    let text='',problem=''
    child.stdout.setEncoding('utf8').on('data',s=>{text=(text+s).slice(0,20000)})
    child.stderr.setEncoding('utf8').on('data',s=>{problem=(problem+s).slice(0,450)})
    child.on('error',reject)
    child.stdin.on('error',err=>{if(err.code!=='EPIPE')reject(err)})
    child.on('close',(code,signal)=>{
      if(code===0)return resolve(text.trim())
      if(code===4)return reject(new Error('Install text recognition for a Windows language and try again.'))
      if(signal)return reject(new Error('Text recognition timed out. Try again on a smaller window.'))
      console.error('Windows OCR failed',code,problem.slice(0,100))
      reject(new Error('Windows could not read this tab. Check the installed language packs.'))
    })
    child.stdin.end(png)
  })
}

const busy = new WeakSet()
export async function readVisibleTab(ctx, activeTab, id) {
  const tab=activeTab(ctx)
  const wc=tab?.view?.webContents
  if (!ctx.ai?.open || !wc || wc.isDestroyed() || tab.id!==id || tab.sleeping || tab.error || ctx.overlay || !/^https?:/.test(wc.getURL())) {
    throw new Error('Open a visible website in this Space first.')
  }
  if(busy.has(ctx))throw new Error('Reading this tab already.')
  busy.add(ctx)
  const url=wc.getURL()
  let changed=false
  const invalidate=()=>{changed=true}
  wc.on('did-start-navigation', invalidate)
  try {
    // The compositor can briefly lose the surface when a native overlay closes.
    let image
    for(let attempt=0;attempt<3;attempt++){
      if(changed || !ctx.ai?.open || activeTab(ctx)!==tab || wc.isDestroyed())throw new Error('The page changed. Read it again.')
      try {
        image=await wc.capturePage({}, {stayAwake:true})
        if(!image.isEmpty())break
      }catch(error){
        if(!/VizError|capture failed/i.test(error.message))throw error
      }
      await new Promise(resolve=>setTimeout(resolve,160))
    }
    if(!image || image.isEmpty())throw new Error('The page is still loading. Try again.')
    const {width,height}=image.getSize()
    if(Math.max(width,height)>3200)image=image.resize(width>=height?{width:3200}:{height:3200})
    const result=await readPng(image.toPNG({scaleFactor:1}))
    if(changed || !ctx.ai?.open || tab!==activeTab(ctx) || wc.isDestroyed() || wc.getURL()!==url)throw new Error('The page changed. Read it again.')
    if(!result)throw new Error('No readable text found. Try zooming in.')
    return result
  } finally {
    wc.removeListener('did-start-navigation',invalidate)
    busy.delete(ctx)
  }
}
