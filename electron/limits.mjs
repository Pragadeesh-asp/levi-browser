// Reading Claude's limits out of plain page text. LEVI Browser for Windows and Linux uses this file,
// and the Android version gets a copy of it when it is built, so nothing here may need Node.js.
const weekdays = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']
const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec']
/** When a notice says the limit ends, in seconds since 1970, or null when it does not say. */
export function resetTime(raw, from = new Date()) {
  const text = String(raw ?? '').toLowerCase().replace(/\s+/g, ' ')
  const start = text.search(/\b(resets?|until|again|renews?)\b/)
  if (start < 0) return null
  const rest = text.slice(start), span = rest.match(/\bin ((?:\d+ ?(?:days?|d|hours?|hrs?|hr|h|minutes?|mins?|min|m)\b[ ,]*(?:and )?)+)/)
  if (span) {
    let minutes = 0
    for (const [, amount, unit] of span[1].matchAll(/(\d+) ?([a-z]+)/g)) minutes += Number(amount) * (unit[0] === 'd' ? 1440 : unit[0] === 'h' ? 60 : 1)
    return minutes > 0 && minutes < 60 * 24 * 40 ? Math.floor(from.getTime() / 1000) + minutes * 60 : null
  }
  const clock = rest.match(/\b(\d{1,2})(?::(\d{2}))? ?([ap])\.?m\b/) ?? rest.match(/\b(\d{1,2}):(\d{2})\b/)
  const day = rest.match(/\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/), date = rest.match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]* (\d{1,2})\b/)
  if (!clock && !date) return null
  let hour = clock ? Number(clock[1]) : 0
  const minute = Number(clock?.[2] ?? 0), half = clock?.[3]
  if (half && (hour < 1 || hour > 12) || hour > 23 || minute > 59) return null
  if (half) hour = hour % 12 + (half === 'p' ? 12 : 0)
  const at = new Date(from); at.setHours(hour, minute, 0, 0)
  if (date) {
    at.setMonth(months.indexOf(date[1]), Number(date[2]))
    if (at.getTime() < from.getTime() - 86_400_000) at.setFullYear(at.getFullYear() + 1)
  } else if (day) at.setDate(at.getDate() + (weekdays.indexOf(day[1]) - at.getDay() + 7) % 7 + (weekdays.indexOf(day[1]) === at.getDay() && at <= from ? 7 : 0))
  else if (at <= from || /\btomorrow\b/.test(rest)) at.setDate(at.getDate() + 1)
  return Math.floor(at.getTime() / 1000)
}

/** The page's answer comes from a website, so it is read again here. Null when it is no limit. */
export function limitNotice(raw, from = new Date()) {
  if (typeof raw !== 'string') return null
  const message = [...raw].filter(char => char.codePointAt(0) > 31 && char.codePointAt(0) !== 127).join('').replace(/\s+/g, ' ').trim(), lower = message.toLowerCase()
  if (!message || message.length > 200 || !/\blimits?\b/.test(lower) || !/(reached|\bhit\b|out of|resets?\b|exceeded)/.test(lower)) return null
  // "You've used 90% of your limit" is a warning: work goes on.
  if (/(approaching|close to|nearly|almost|near your)/.test(lower)) return null
  const used = lower.match(/(\d{1,3}) ?%/)
  if (used && Number(used[1]) < 100) return null
  return { message, resetAtUnix: resetTime(message, from) }
}

/** The bars of Claude's own usage page: their name, how full they are, and when they start again. */
export function usageMeters(lines, from = new Date()) {
  const rows = (Array.isArray(lines) ? lines : []).filter(item => typeof item === 'string').map(item => item.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(0, 400)
  const meters = []
  let name = '', reset = null
  for (const row of rows) {
    const used = row.match(/^(\d{1,3}) ?% used\b/i)
    if (used) {
      if (name && Number(used[1]) <= 100 && meters.length < 8) meters.push({ name: name.slice(0, 60), used: Number(used[1]), resetAtUnix: reset })
      name = ''; reset = null
    } else if (/^resets?\b/i.test(row)) reset = resetTime(row, from)
    else if (row.length <= 60 && !/[.?!:]$/.test(row) && !/^(learn more|last updated|\d+)\b/i.test(row)) { name = row; reset = null }
  }
  return meters
}
