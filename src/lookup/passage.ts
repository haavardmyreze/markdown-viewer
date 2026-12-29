const WANTED_CHARS = 400
const SIDE_CHARS = 700

function blockOf(node: Node, blocks: Map<Element, Element>): Element | null {
  const parent = node.parentElement
  if (!parent) {
    return null
  }
  const known = blocks.get(parent)
  if (known) {
    return known
  }
  let at = parent
  while (at.parentElement && getComputedStyle(at).display === 'inline') {
    at = at.parentElement
  }
  blocks.set(parent, at)
  return at
}

/** The text around a range, with the range itself marked «like this». */
export function passageAround(range: Range, scope: Element): string {
  let root = range.commonAncestorContainer as Node
  while (root !== scope && (root.textContent ?? '').length < WANTED_CHARS && root.parentNode) {
    root = root.parentNode
  }

  const blocks = new Map<Element, Element>()
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  let before = ''
  let inside = ''
  let after = ''
  let lastBlock: Element | null = null

  for (let node = root instanceof Text ? root : walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text
    const starts = range.comparePoint(text, 0)
    const ends = range.comparePoint(text, text.length)
    const from = starts < 0 ? (ends < 0 ? text.length : range.startOffset) : 0
    const to = ends > 0 ? (starts > 0 ? 0 : range.endOffset) : text.length

    // Lines and cells are elements of their own, with no space between them.
    const block = blockOf(text, blocks)
    const gap = lastBlock && block !== lastBlock ? ' ' : ''
    lastBlock = block

    if (starts > 0) {
      after += gap + text.data
    } else if (ends < 0) {
      before += gap + text.data
    } else {
      before += (inside ? '' : gap) + text.data.slice(0, from)
      inside += (inside ? gap : '') + text.data.slice(from, to)
      after += text.data.slice(to)
    }
    if (after.length > SIDE_CHARS) {
      break
    }
  }

  const tidy = (text: string) => text.replace(/\s+/g, ' ')
  return `${tidy(before).slice(-SIDE_CHARS)}«${tidy(inside).trim()}»${tidy(after).slice(0, SIDE_CHARS)}`.trim()
}
