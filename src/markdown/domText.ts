// A flat text view of the rendered document, with every character traceable
// back to the text node that produced it. Comment anchoring reads selections
// through this index and paints highlights back through it, which is what lets
// one comment span several elements (a sentence with a bold word inside it) or
// several blocks (a paragraph and the list under it).

export type DomTextSpan = {
  node: Text
  start: number
  end: number
}

export type DomTextIndex = {
  text: string
  spans: DomTextSpan[]
  byNode: Map<Text, DomTextSpan>
}

// Nearest ancestor of this kind decides where one run of prose ends and the
// next begins; inline elements (em, strong, code, a) deliberately are not here.
export const BLOCK_SELECTOR =
  'p,li,h1,h2,h3,h4,h5,h6,blockquote,pre,td,th,tr,dt,dd,figcaption,div,section,article,header,footer,details,summary,table'

// Chrome-only furniture and off-screen measuring copies must not shift offsets.
const SKIP_SELECTOR =
  '.measure-host,.page-running-header,.page-number,.comment-rail-fixed,script,style'

export function buildDomTextIndex(scope: HTMLElement): DomTextIndex {
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = (node as Text).parentElement
      if (!parent || parent.closest(SKIP_SELECTOR)) {
        return NodeFilter.FILTER_REJECT
      }
      return NodeFilter.FILTER_ACCEPT
    },
  })

  const spans: DomTextSpan[] = []
  const byNode = new Map<Text, DomTextSpan>()
  const parts: string[] = []
  let length = 0
  let previousBlock: Element | null = null
  let first = true

  while (walker.nextNode()) {
    const node = walker.currentNode as Text
    const value = node.nodeValue ?? ''
    if (!value) {
      continue
    }

    const block = node.parentElement?.closest(BLOCK_SELECTOR) ?? null
    if (!first && block !== previousBlock) {
      parts.push('\n')
      length += 1
    }
    previousBlock = block
    first = false

    const span: DomTextSpan = { node, start: length, end: length + value.length }
    parts.push(value)
    length += value.length
    spans.push(span)
    byNode.set(node, span)
  }

  return { text: parts.join(''), spans, byNode }
}

function firstSpanIn(index: DomTextIndex, node: Node): DomTextSpan | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return index.byNode.get(node as Text) ?? null
  }

  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  while (walker.nextNode()) {
    const span = index.byNode.get(walker.currentNode as Text)
    if (span) {
      return span
    }
  }

  return null
}

function lastSpanIn(index: DomTextIndex, node: Node): DomTextSpan | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return index.byNode.get(node as Text) ?? null
  }

  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT)
  let found: DomTextSpan | null = null
  while (walker.nextNode()) {
    const span = index.byNode.get(walker.currentNode as Text)
    if (span) {
      found = span
    }
  }

  return found
}

/**
 * Text offset for a DOM position. Selection boundaries often land on an element
 * plus a child index rather than inside a text node, so both forms resolve.
 */
export function domPositionToOffset(
  index: DomTextIndex,
  container: Node,
  offset: number,
  side: 'start' | 'end',
): number | null {
  if (container.nodeType === Node.TEXT_NODE) {
    const span = index.byNode.get(container as Text)
    if (span) {
      return span.start + Math.min(offset, span.end - span.start)
    }
    return null
  }

  const children = Array.from(container.childNodes)
  const pivot = Math.min(offset, children.length)

  const lookForward = () => {
    for (let position = pivot; position < children.length; position += 1) {
      const span = firstSpanIn(index, children[position])
      if (span) {
        return span.start
      }
    }
    return null
  }

  const lookBackward = () => {
    for (let position = pivot - 1; position >= 0; position -= 1) {
      const span = lastSpanIn(index, children[position])
      if (span) {
        return span.end
      }
    }
    return null
  }

  return side === 'start'
    ? lookForward() ?? lookBackward()
    : lookBackward() ?? lookForward()
}

export type DomTextSegment = {
  node: Text
  start: number
  end: number
}

/** Per-text-node slices covering [start, end) — one comment, many elements. */
export function segmentsForRange(
  index: DomTextIndex,
  start: number,
  end: number,
): DomTextSegment[] {
  const segments: DomTextSegment[] = []

  for (const span of index.spans) {
    if (span.end <= start) {
      continue
    }
    if (span.start >= end) {
      break
    }

    const localStart = Math.max(0, start - span.start)
    const localEnd = Math.min(span.end - span.start, end - span.start)
    if (localEnd > localStart) {
      segments.push({ node: span.node, start: localStart, end: localEnd })
    }
  }

  return segments
}
