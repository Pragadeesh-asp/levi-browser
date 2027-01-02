import { join } from 'node:path'
import { updateJson, validProfileId } from './core.mjs'
import { chatSite } from './page/ai-counts.mjs'

export const countFile = folder => join(folder, 'ai-counts.json')
function day(date) {
  return [date.getFullYear(),String(date.getMonth()+1).padStart(2,'0'),String(date.getDate()).padStart(2,'0')].join('-')
}

export function countSource(owner, url, enabled) {
  if (!enabled || !owner?.ctx || owner.ctx.closed || owner.ctx.private || !validProfileId(owner.ctx.profileId)) return null
  const site = chatSite(url)
  return site ? {provider:site[0],spaceId:owner.ctx.profileId} : null
}

export function recordCounts(folder, source, delta, now = new Date()) {
  if (!source || !delta || ![delta.input, delta.output].every(n => Number.isSafeInteger(n) && n>=0 && n<=500000)) return
  const {input,output,turns}=delta
  if (!(turns===1 && input>0 && !output || turns===0 && !input && output>0)) return
  const today=day(now), cutoff=new Date(now)
  cutoff.setDate(cutoff.getDate()-29)
  return updateJson(countFile(folder), [], data=>{
    if (!Array.isArray(data)) throw new Error('Invalid AI count history')
    const rows=data.filter(row=>row.day>=day(cutoff) && row.day<=today)
    let row=rows.find(r=>r.provider===source.provider && r.spaceId===source.spaceId && r.day===today)
    if(!row){
      row={provider:source.provider,spaceId:source.spaceId,day:today,input:0,output:0,turns:0}
      rows.push(row)
    }
    row.input+=input
    row.output+=output
    row.turns+=turns
    return rows
  })
}

export const creditFile = folder => join(folder, 'ai-credits.json')
export function recordCredit(folder, source, reading, now = Date.now()) {
  if (!source || !reading) return
  const {kind,value,total} = reading
  if (!['used','remaining'].includes(kind) || !Number.isFinite(value) || value<0 || value>1e9 ||
      total !== null && (!Number.isFinite(total) || total <= 0 || total < value || total > 1e9)) return
  return updateJson(creditFile(folder), [], rows => {
    if (!Array.isArray(rows)) throw new Error('Invalid AI credit report')
    const others = rows.filter(row => row.seenAt > now-86400000 && row.seenAt <= now &&
      (row.provider !== source.provider || row.spaceId !== source.spaceId))
    return [...others,{provider:source.provider, spaceId:source.spaceId, kind, value, total, seenAt:now}]
  })
}

export function removeCounts(folder, spaceId) {
  return Promise.all([countFile(folder),creditFile(folder)].map(file =>
    updateJson(file, [], rows => Array.isArray(rows) ? rows.filter(row=>row.spaceId!==spaceId) : undefined)))
}

export function installCounts(ipc, owners, folder, enabled) {
  const source = event => event.senderFrame && event.senderFrame===event.sender.mainFrame
    ? countSource(owners.get(event.sender.id),event.senderFrame.url,enabled()) : null
  ipc.on('levi:count-enabled',event=>{ event.returnValue=Boolean(source(event)) })
  const previous = new WeakMap()
  ipc.on('levi:credit',(event,reading)=>{
    const site=source(event)
    if (!site || !reading || event.sender.isDestroyed()) return
    const last = previous.get(event.sender)
    const now=Date.now()
    if (last && last.provider===site.provider && last.kind===reading.kind && last.value===reading.value && last.total===reading.total && now-last.time<60000) return
    const saved = recordCredit(folder,site,reading,now)
    if (!saved) return
    previous.set(event.sender,{provider:site.provider,kind:reading.kind,value:reading.value,total:reading.total,time:now})
    saved.catch(error=>{ previous.delete(event.sender); console.error('[LEVI] AI credits:',error.message) })
  })
  ipc.on('levi:count-delta',(event,delta)=>{
    recordCounts(folder,source(event),delta)?.catch(error=>console.error('[LEVI] AI usage:',error.message))
  })
}
