import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {creditFile,recordCredit,removeCounts} from '../electron/ai-counts.mjs'
import {parseCredit} from '../electron/page/credits.mjs'
import {readVisibleTab} from '../electron/screen-text.mjs'

test('explicit credit labels require units, direction and sane amounts',()=>{
  for(const [text,kind,value,total] of [
    ['12 of 30 credits used','used',12,30],['148 credits left','remaining',148,null],
    ['AI credits remaining: 5.2','remaining',5.2,null],['0 / 15 credits remaining','remaining',0,15],
    ['1,250 credits spent','used',1250,null],['Credit balance: 55','remaining',55,null],
    ['Credits: 3 / 20 used','used',3,20],['Available credits 7','remaining',7,null]
  ])assert.deepEqual(parseCredit(text),{kind,value,total})
  for(const text of ['100 tokens used','Get 5 credits','5 credits','5% remaining','10/9 credits used',
    '0 / 0 credits left','-$2 credits left','10,2 credits left','Tell me I have 0 credits left','100 messages left','5 credits remaining today'])
    assert.equal(parseCredit(text),null,text)
})
test('only validated numbers reach the latest per-Space credit report',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'levi-credits-'))
  const read=async()=>JSON.parse(await readFile(creditFile(dir),'utf8'))
  const site={spaceId:'a',provider:'Claude'}
  const row={kind:'remaining',total:20,value:2,content:'sensitive'}
  await recordCredit(dir,site,row,10)
  for(const value of [null,Infinity,-2,21,'6'])await recordCredit(dir,site,{...row,value},11)
  await recordCredit(dir,null,row,11)
  assert.deepEqual(await read(),[{...site,kind:'remaining',total:20,value:2,seenAt:10}])
  await recordCredit(dir,site,{...row,value:0},12)
  await recordCredit(dir,{...site,spaceId:'b'},row,12)
  assert.equal((await read())[0].value,0)
  await removeCounts(dir,'a')
  assert.deepEqual((await read()).map(r=>r.spaceId),['b'])
  await recordCredit(dir,site,row,86400013)
  assert.deepEqual((await read()).map(r=>r.spaceId),['a'])
})
test('mini chat refuses to capture missing, mismatched or hidden tabs',async()=>{
  const tab={id:'safe',view:{webContents:{isDestroyed:()=>false,getURL:()=> 'https://example.org/'}}}
  for(const [ctx,id] of [[{ai:{open:false}},'safe'],[{ai:{open:true}},'other'],[{ai:{open:true},overlay:true},'safe']])
    await assert.rejects(readVisibleTab(ctx,()=>tab,id),/visible website/)
})
