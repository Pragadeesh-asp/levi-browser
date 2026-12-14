/** How well a row answers what was typed: 0 is no match. Every typed word must be found. */
export function score(query: string, title: string, words = '') {
  const q = query.trim().toLowerCase()
  if (!q) return 1
  const name = title.toLowerCase(), all = `${name} ${words.toLowerCase()}`
  if (name === q) return 100
  if (name.startsWith(q)) return 80
  const starts = all.split(/[^\p{L}\p{N}]+/u)
  let total = 0
  for (const part of q.split(/\s+/)) {
    if (name.split(/[^\p{L}\p{N}]+/u).some(word => word.startsWith(part))) total += 60
    else if (starts.some(word => word.startsWith(part))) total += 40
    else if (part.length > 1 && all.includes(part)) total += 20
    else return 0
  }
  return total / q.split(/\s+/).length
}
