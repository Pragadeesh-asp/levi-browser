// Where pages, the side panel and the link preview go inside a Space window. Pages are native
// views drawn above LEVI's own surface, so everything LEVI draws around them needs its own room.
export const railWidth = 56
/** Width of the tab list when tabs run down the side. */
export const tabColumn = 228
const headHeight = 46
const gap = 10
const ring = 3

export function clampRatio(value) { return Math.max(0.2, Math.min(0.8, Number.isFinite(value) ? value : 0.5)) }

/** The side panel's page width: wide enough to use, and never squeezing the page itself away. */
export function clampPanel(value, windowWidth) {
  const most = Math.max(280, Math.min(720, windowWidth - railWidth - 380))
  return Math.round(Math.max(280, Math.min(most, Number.isFinite(value) ? value : 380)))
}

const box = (x, y, width, height) => ({ x: Math.round(x), y: Math.round(y), width: Math.max(1, Math.round(width)), height: Math.max(1, Math.round(height)) })
const inset = (rect, by) => box(rect.x + by, rect.y + by, rect.width - by * 2, rect.height - by * 2)

/**
 * width/height: the window. top: where pages start. edge: the frame around a page.
 * tabs: width of the tab list down the side, or 0. panel: the side panel's page width, or null. ratio: the left page's share in split view, or null.
 * "slots" hold a page with its ring; "pages" are the native views inside them.
 */
export function pageLayout({ width, height, top, edge, tabs = 0, panel = null, ratio = null }) {
  const side = panel === null ? null : clampPanel(panel, width - tabs)
  const left = tabs + (side === null ? 0 : railWidth + side + gap)
  const area = box(left, top, width - left, height - top)
  const result = { tabs, area, panel: null, slots: [area], pages: [box(left + edge, top, width - left - edge * 2, height - top - edge)], divider: null }
  if (side !== null) result.panel = {
    width: railWidth + side, page: box(tabs + railWidth, top + headHeight, side - ring, height - top - headHeight - Math.max(edge, ring)),
    grip: box(tabs + railWidth + side, top, gap, height - top),
  }
  if (ratio !== null) {
    const share = Math.round((area.width - gap) * clampRatio(ratio))
    result.slots = [box(area.x, top, share, area.height), box(area.x + share + gap, top, area.width - share - gap, area.height)]
    result.pages = result.slots.map(slot => inset(slot, ring))
    result.divider = box(area.x + share, top, gap, area.height)
  }
  return result
}

/** The link preview: a card over the pages, with a title bar above its page. */
export function peekLayout(area) {
  const width = Math.min(1040, area.width - 32), height = area.height - 36
  const frame = box(area.x + (area.width - width) / 2, area.y + 18, width, height)
  return { frame, page: box(frame.x + ring, frame.y + headHeight + 2, frame.width - ring * 2, frame.height - headHeight - 2 - ring) }
}

/** The split ratio for a divider dragged to a window position. */
export function ratioAt(x, area) { return clampRatio((x - area.x - gap / 2) / Math.max(1, area.width - gap)) }
