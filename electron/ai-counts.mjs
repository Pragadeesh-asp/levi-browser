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

export function removeCounts(folder, spaceId) {
  return updateJson(countFile(folder), [], rows => Array.isArray(rows) ? rows.filter(row=>row.spaceId!==spaceId) : undefined)
}

export function installCounts(ipc, owners, folder, enabled) {
  const source = event => event.senderFrame && event.senderFrame===event.sender.mainFrame
    ? countSource(owners.get(event.sender.id),event.senderFrame.url,enabled()) : null
  ipc.on('levi:count-enabled',event=>{ event.returnValue=Boolean(source(event)) })
  ipc.on('levi:count-delta',(event,delta)=>{
    recordCounts(folder,source(event),delta)?.catch(error=>console.error('[LEVI] AI usage:',error.message))
  })
}
