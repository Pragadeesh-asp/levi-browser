// Prompts that wait, and Claude's limits. LEVI puts a waiting prompt into the box on claude.ai and
// stops there: sending it is always the person's own click. It works with this browser alone; with
// LEVI Command Center on the same computer, both show the same list.
import { clipboard, Notification } from 'electron'
import { removeCounts } from './ai-counts.mjs'
import { spawn } from 'node:child_process'
import { stat } from 'node:fs/promises'
import { join } from 'node:path'
import { writeJsonAtomic } from './core.mjs'
import { noticeText, promptBox, usageLines } from './page/claude.mjs'
import { browserCard, browserName, changePrompts, commandCenter, edits, limitNotice, limitOver, nextPrompt, promptsName, readLimits, readPrompts, usageMeters, writeLimits } from './queue.mjs'

const claude = 'https://claude.ai', newChat = `${claude}/new`, usagePage = `${claude}/settings/usage`
const every = 30_000, world = 998
const alive = wc => Boolean(wc && !wc.isDestroyed())
const wait = time => new Promise(done => setTimeout(done, time))
const seconds = () => Math.floor(Date.now() / 1000)
function onClaude(url) { try { const at = new URL(url); return at.protocol === 'https:' && at.hostname === 'claude.ai' ? at : null } catch { return null } }

const noticeProbe = `(${noticeText})()`, usageProbe = `(${usageLines})()`
const readBox = `(() => { const box = (${promptBox})(); return box ? { text: (box.value ?? box.innerText).slice(0, 30000) } : null })()`
const focusBox = `(() => { const box = (${promptBox})(); if (!box) return false; box.focus(); const at = document.activeElement; return at === box || box.contains(at) })()`
const tight = text => String(text ?? '').replace(/[\s​﻿]+/g, '')

/** host: { folder, share, version, executable, contexts, allPages, regularWindows, openProfile, createTab, activeTab, navigateTab, sendEvent, broadcast, profiles, settings, saveSettings } */
export function createPrompts(host) {
  const { folder } = host
  let prompts = [], problem = '', limits = { signals: [], usage: [] }, center = null, stamp = 0, filling = new Set()
  const ended = new Map()
  const name = id => host.profiles().find(profile => profile.id === id)?.name ?? null
  const ask = (wc, code) => alive(wc) ? wc.executeJavaScriptInIsolatedWorld(world, [{ code }]).catch(() => null) : Promise.resolve(null)

  /* ---------- What the windows show ---------- */
  const state = () => ({
    prompts, problem, limits: limits.signals, usage: limits.usage, spaces: host.profiles().map(({ id, name: title, accent }) => ({ id, name: title, accent })),
    auto: host.settings().promptsAuto, watch: host.settings().watchLimits, countAI: host.settings().countAI, center: center ? { version: center.version } : null,
  })
  const tell = () => { const now = state(); for (const ctx of host.contexts) if (ctx.profileId && !ctx.private) host.sendEvent(ctx, 'browser:prompts', now) }
  async function look() {
    try { prompts = await readPrompts(folder); problem = '' } catch (error) { prompts = []; problem = error.message }
  }
  async function change(edit) {
    prompts = await changePrompts(folder, edit); problem = ''
    stamp = await written(); tell()
  }
  async function changeSpace(sourceId, targetId = null) {
    prompts = await readPrompts(folder)
    await change(rows => rows.flatMap(row => {
      if (row.spaceId !== sourceId) return [row]
      return targetId ? [{ ...row, spaceId: targetId, changedAtUnix: seconds() }] : []
    }))
    limits = await readLimits(folder)
    const migrate = rows => {
      const moved = rows.filter(row => row.spaceId === sourceId).map(row => ({ ...row, ...(targetId ? { spaceId: targetId, spaceName: name(targetId) ?? targetId } : {}) }))
      const kept = rows.filter(row => row.spaceId !== sourceId)
      if (!targetId) return kept
      for (const row of moved) {
        const at = kept.findIndex(item => item.spaceId === targetId)
        if (at < 0) kept.push(row)
        else if (row.seenAtUnix > kept[at].seenAtUnix) kept[at] = row
      }
      return kept
    }
    limits.signals = migrate(limits.signals); limits.usage = migrate(limits.usage)
    await writeLimits(folder, limits)
    await removeCounts(folder, sourceId)
    tell()
  }
  const written = () => stat(join(folder, promptsName)).then(info => info.mtimeMs, () => 0)
  /** Command Center may have changed the list. */
  async function follow() {
    const now = await written()
    if (now === stamp) return
    stamp = now; await look(); tell()
  }
  async function introduce() {
    if (host.share) await writeJsonAtomic(join(folder, browserName), browserCard({ version: host.version, executable: host.executable, profiles: host.profiles() }))
    center = await commandCenter(folder)
  }

  /* ---------- Putting a prompt into the box ---------- */
  const notice = (ctx, text) => host.sendEvent(ctx, 'browser:notice', text)
  const pageOf = tab => tab.view?.webContents
  async function openPrompt(spaceId, id) {
    await look()
    if (problem) throw new Error(problem)
    const prompt = id ? prompts.find(row => row.id === id) : nextPrompt(prompts, spaceId)
    if (!prompt) throw new Error(id ? 'That prompt is no longer in the list.' : 'No prompt is waiting for this Space.')
    if (filling.has(prompt.id)) return
    filling.add(prompt.id)
    try {
      await host.openProfile(spaceId)
      const ctx = host.regularWindows.get(spaceId), front = host.activeTab(ctx)
      let tab = front && !front.currentUrl && !front.loading && !front.page ? front : null
      if (tab) await host.navigateTab(ctx, tab, newChat)
      else { const tabId = await host.createTab(ctx, newChat); tab = ctx.tabs.find(item => item.id === tabId) }
      await change(edits.state(prompt.id, 'opened'))
      void fill(ctx, tab, prompt).catch(error => console.error('[LEVI] prompt:', error?.message)).finally(() => filling.delete(prompt.id))
    } catch (error) { filling.delete(prompt.id); throw error }
  }
  const open = (ctx, tab) => !ctx.closed && tab && ctx.tabs.includes(tab) && alive(pageOf(tab))
  const back = (ctx, prompt, text) => { if (text && !ctx.closed) notice(ctx, text); return change(edits.state(prompt.id, 'waiting')) }
  async function fill(ctx, tab, prompt) {
    const end = Date.now() + 600_000, told = Date.now() + 15_000
    let said = false
    for (;;) {
      if (!open(ctx, tab)) return await back(ctx, prompt)
      if (Date.now() > end) return await back(ctx, prompt, 'The prompt is back in the list: no box to write in was found on claude.ai.')
      const box = !tab.loading && onClaude(pageOf(tab).getURL()) ? await ask(pageOf(tab), readBox) : null
      if (box) {
        if (tight(box.text)) return await back(ctx, prompt, 'Claude’s box already has text in it, so LEVI left it alone. The prompt is back in the list.')
        break
      }
      if (!said && Date.now() > told) { said = true; notice(ctx, 'Sign in to Claude in this tab. LEVI fills in the prompt afterwards.') }
      await wait(700)
    }
    // The page finishes drawing its box a moment after it appears.
    await wait(400)
    const wc = pageOf(tab)
    if (!open(ctx, tab) || !await ask(wc, focusBox)) return await back(ctx, prompt, 'LEVI could not reach Claude’s box. The prompt is back in the list.')
    if (ctx.activeTabId === tab.id && ctx.win.isFocused()) wc.focus()
    await wc.insertText(prompt.text)
    await wait(300)
    if (!tight((await ask(wc, readBox))?.text).includes(tight(prompt.text).slice(0, 2000))) {
      clipboard.writeText(prompt.text)
      notice(ctx, 'LEVI could not fill in the prompt. It is copied: click into Claude’s box and press Ctrl+V.')
    } else notice(ctx, 'The prompt is filled in. Read it, then press Send yourself.')
    await untilSent(ctx, tab, prompt)
  }
  /** Sent means: the box is empty and the new chat has its own address. */
  async function untilSent(ctx, tab, prompt) {
    let empty = 0
    for (;;) {
      await wait(1500)
      const row = prompts.find(item => item.id === prompt.id)
      if (row?.state !== 'opened') return
      if (!open(ctx, tab)) return await back(ctx, prompt)
      const at = onClaude(pageOf(tab).getURL()), box = at ? await ask(pageOf(tab), readBox) : null
      if (at && /^\/(chat|project)\b/.test(at.pathname) && (!box || !tight(box.text))) return await change(edits.state(prompt.id, 'sent'))
      empty = box && !tight(box.text) || !at ? empty + 1 : 0
      if (empty > 12) return await back(ctx, prompt, 'The prompt was not sent. It is back in the list.')
    }
  }

  /* ---------- Limits ---------- */
  async function saveLimits() { await writeLimits(folder, limits); tell() }
  const without = (rows, spaceId) => rows.filter(row => row.spaceId !== spaceId)
  async function watchPages() {
    let changed = false
    if (host.settings().watchLimits) for (const ctx of [...host.contexts]) {
      if (!ctx.profileId || ctx.private || ctx.closed) continue
      const spaceId = ctx.profileId, base = { spaceId, spaceName: name(spaceId) ?? spaceId, seenAtUnix: seconds() }
      for (const tab of host.allPages(ctx)) {
        const wc = pageOf(tab), at = !tab.sleeping && !tab.loading && alive(wc) ? onClaude(wc.getURL()) : null
        if (!at) continue
        if (/\busage\b/.test(at.pathname + at.hash)) {
          const meters = usageMeters(await ask(wc, usageProbe))
          if (meters.length) { limits.usage = [...without(limits.usage, spaceId), { ...base, meters }]; changed = true }
          const full = meters.find(meter => meter.used >= 100 && meter.resetAtUnix)
          if (full && !limits.signals.some(row => row.spaceId === spaceId)) limits.signals = [...limits.signals, { ...base, message: `${full.name}: limit reached`, resetAtUnix: full.resetAtUnix }]
          continue
        }
        const found = limitNotice(await ask(wc, noticeProbe))
        if (!found) continue
        const known = limits.signals.find(row => row.spaceId === spaceId), old = ended.get(spaceId)
        // A page left open keeps its old notice after the limit is over.
        if (old?.message === found.message && Date.now() - old.at < 12 * 3_600_000) continue
        if (known?.message === found.message) continue
        limits.signals = [...without(limits.signals, spaceId), { ...base, ...found }]; changed = true
        if (!known) {
          const waiting = prompts.filter(row => row.state === 'waiting' && (!row.spaceId || row.spaceId === spaceId)).length
          notice(ctx, `Claude’s limit is reached in ${base.spaceName}.${found.resetAtUnix ? ` It ends at ${new Date(found.resetAtUnix * 1000).toLocaleString([], { weekday: 'short', hour: 'numeric', minute: '2-digit' })}.` : ''}${waiting ? ` ${waiting} ${waiting === 1 ? 'prompt waits' : 'prompts wait'}.` : ''}`)
        }
      }
    }
    for (const signal of limits.signals.filter(row => limitOver(row))) { changed = true; await endLimit(signal, true) }
    if (changed) await saveLimits()
  }
  async function endLimit(signal, told) {
    const { spaceId } = signal
    limits.signals = without(limits.signals, spaceId); limits.usage = without(limits.usage, spaceId)
    ended.set(spaceId, { message: signal.message, at: Date.now() })
    if (!told || !name(spaceId)) return
    const next = nextPrompt(prompts, spaceId)
    const openNext = () => void openPrompt(spaceId).catch(error => { const ctx = host.regularWindows.get(spaceId); if (ctx) notice(ctx, error.message) })
    if (Notification.isSupported()) {
      const note = new Notification({ title: `Claude is ready again in ${name(spaceId)}`, body: next ? 'Click to open your next prompt. You press Send.' : 'The limit is over.' })
      note.on('click', () => next ? openNext() : void host.openProfile(spaceId))
      note.show()
    }
    if (next && host.settings().promptsAuto) openNext()
  }

  async function command(ctx, args) {
    const spaceId = ctx.profileId
    if (ctx.private) throw new Error('A private window has no list of prompts.')
    switch (args.action) {
      case 'state': await follow(); center = await commandCenter(folder); break
      case 'add': await change(edits.add(args.text, args.spaceId)); break
      case 'edit': await change(edits.edit(args.id, args.text, args.spaceId)); break
      case 'remove': await change(edits.remove(args.id)); break
      case 'move': await change(edits.move(args.id, args.step === -1 ? -1 : 1)); break
      case 'done': case 'again': await change(edits.state(args.id, args.action === 'done' ? 'sent' : 'waiting')); break
      case 'clear-sent': await change(rows => rows.filter(row => row.state !== 'sent')); break
      case 'copy': { const row = prompts.find(item => item.id === args.id); if (row) clipboard.writeText(row.text); break }
      case 'open': {
        const row = prompts.find(item => item.id === args.id)
        await openPrompt(row?.spaceId && name(row.spaceId) ? row.spaceId : spaceId, args.id); break
      }
      case 'next': await openPrompt(spaceId); break
      case 'check': await host.createTab(ctx, usagePage); setTimeout(() => void run(), 4000); break
      case 'limit-over': { const signal = limits.signals.find(row => row.spaceId === args.spaceId); if (signal) { await endLimit(signal, false); await saveLimits() } break }
      case 'count': {
        if (typeof args.value !== 'boolean') throw new Error('Unknown setting.')
        host.settings().countAI = args.value
        await host.saveSettings(); tell(); break
      }
      case 'clear-counts': await removeCounts(folder, spaceId); notice(ctx, 'Cleared AI estimates and credits for this Space.'); break
      case 'auto': case 'watch': {
        if (typeof args.value !== 'boolean') throw new Error('Unknown setting.')
        host.settings()[args.action === 'auto' ? 'promptsAuto' : 'watchLimits'] = args.value
        await host.saveSettings(); tell(); break
      }
      case 'center': {
        center = await commandCenter(folder)
        if (!center) throw new Error('LEVI Command Center is not on this computer.')
        spawn(center.executable, [], { detached: true, stdio: 'ignore' }).on('error', () => notice(ctx, 'LEVI Command Center did not start.')).unref(); break
      }
      default: throw new Error('Unknown action.')
    }
    return state()
  }

  let busy = false
  async function run() {
    if (busy) return
    busy = true
    try { await watchPages() } catch (error) { console.error('[LEVI] limits:', error?.message) } finally { busy = false }
  }
  return {
    command, openPrompt, run,
    spacesChanged: () => introduce().then(tell).catch(error => console.error('[LEVI] shared folder:', error?.message)),
    changeSpace,
    async start() {
      limits = await readLimits(folder)
      await introduce().catch(error => console.error('[LEVI] shared folder:', error?.message))
      await look()
      // Filled in but not sent when LEVI closed: the page has forgotten it, so it waits again.
      if (prompts.some(row => row.state === 'opened')) await change(rows => { for (const row of rows) if (row.state === 'opened') row.state = 'waiting'; return rows }).catch(error => console.error('[LEVI] prompts:', error?.message))
      stamp = await written()
      setInterval(() => void run(), every); setInterval(() => void follow().catch(() => undefined), 3000)
      setTimeout(() => void run(), 5000)
    },
  }
}
