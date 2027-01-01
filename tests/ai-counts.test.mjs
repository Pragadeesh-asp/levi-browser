import {test} from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {countFile,countSource,recordCounts,removeCounts} from '../electron/ai-counts.mjs'
import {estimate, chatSite} from '../electron/page/ai-counts.mjs'

const page='https://chatgpt.com/c/secret'
const owner={ctx:{profileId:'alpha',private:false}}
const src=countSource(owner,page,true)
test('only approved AI sites in regular enabled Spaces get a count source',()=>{
  const names=['Claude','ChatGPT','Gemini','Copilot','Perplexity','Grok','DeepSeek','Mistral']
  const hosts=['claude.ai','chatgpt.com','gemini.google.com','copilot.microsoft.com','www.perplexity.ai','grok.com','chat.deepseek.com','chat.mistral.ai']
  assert.deepEqual(hosts.map(h=>chatSite('https://'+h)[0]),names)
  assert.equal(chatSite('https://copilot.com/')[0], 'Copilot')
  assert.equal(chatSite('https://www.perplexity.ai/')[0], chatSite('https://perplexity.ai/')[0])
  assert.equal(chatSite('https://copilot.com.invalid/'), undefined)
  for(const url of ['http://chatgpt.com','https://chatgpt.com.example.com','https://user@chatgpt.com','https://chatgpt.com:8080','file:///private'])
    assert.equal(countSource(owner,url,true),null)
  assert.equal(countSource({ctx:{...owner.ctx,private:true}},page,true),null)
  assert.equal(countSource(owner,page,false),null)
  assert.equal(countSource(null,page,true),null)
  assert.equal(estimate('  '),0)
  assert.ok(estimate('வணக்கம்')>0)
})
test('concurrent updates keep only daily aggregates, expire and clear by Space',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'levi-counts-'))
  const read=async()=>JSON.parse(await readFile(countFile(dir),'utf8'))
  const turn={input:8,output:0,turns:1,text:'never store this'}
  const date=new Date(2026,11,31)
  await recordCounts(dir,src,turn,new Date(2026,11,1))
  await Promise.all([recordCounts(dir,src,turn,date), ...[1,2,3].map(output=>recordCounts(dir,src,{input:0,output,turns:0},date))])
  await recordCounts(dir,src,{...turn,input:-1},date)
  await recordCounts(dir,src,{...turn,input:Infinity},date)
  assert.deepEqual(await read(),[{provider:'ChatGPT',spaceId:'alpha',day:'2026-12-31',input:8,output:6,turns:1}])
  await recordCounts(dir,{...src,spaceId:'beta'},turn,date)
  await removeCounts(dir,'alpha')
  assert.deepEqual((await read()).map(r=>r.spaceId),['beta'])
})
