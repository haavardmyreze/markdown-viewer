const WORD = /[\p{L}\p{M}\p{N}_]+(?:['’\u00ad-][\p{L}\p{M}\p{N}_]+)*/gu

/** Start and end of the word around an index, or null between words. */
export function wordBounds(text: string, index: number): [number, number] | null {
  for (const match of text.matchAll(WORD)) {
    const end = match.index + match[0].length
    if (match.index <= index && index <= end) {
      return [match.index, end]
    }
  }
  return null
}

export function rangeContainsPoint(range: Range, x: number, y: number) {
  return [...range.getClientRects()].some(
    (rect) => x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom,
  )
}

type CaretDocument = Document & {
  caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null
  caretRangeFromPoint?: (x: number, y: number) => Range | null
}

/** The word drawn at a point. */
export function wordRangeAtPoint(x: number, y: number): Range | null {
  const page = document as CaretDocument
  const position = page.caretPositionFromPoint?.(x, y)
  const caret = position ? null : page.caretRangeFromPoint?.(x, y)
  const node = position?.offsetNode ?? caret?.startContainer
  const offset = position?.offset ?? caret?.startOffset ?? 0
  if (!(node instanceof Text)) {
    return null
  }

  const bounds = wordBounds(node.data, offset)
  if (!bounds) {
    return null
  }
  const range = document.createRange()
  range.setStart(node, bounds[0])
  range.setEnd(node, bounds[1])
  // The nearest text can be far from an empty spot on the page.
  return rangeContainsPoint(range, x, y) ? range : null
}
