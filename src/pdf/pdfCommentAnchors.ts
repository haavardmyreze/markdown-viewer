import type { PdfCommentAnchor } from '../documentComments'

function closestElement(node: Node, selector: string) {
  const element = node instanceof Element ? node : node.parentElement
  return element?.closest<HTMLElement>(selector) ?? null
}

function getOffsetInTextLayer(textLayer: HTMLElement, container: Node, offset: number) {
  const measure = document.createRange()
  measure.selectNodeContents(textLayer)
  measure.setEnd(container, offset)
  return measure.toString().length
}

/**
 * Anchor a selection to the page it starts on. A passage that runs over a page
 * break keeps the part on the first page rather than being refused.
 */
export function resolvePdfSelectionAnchor(
  selection: Selection,
  scope: HTMLElement,
): PdfCommentAnchor | null {
  if (!selection.rangeCount || selection.isCollapsed) {
    return null
  }

  const range = selection.getRangeAt(0).cloneRange()
  if (!scope.contains(range.commonAncestorContainer)) {
    return null
  }

  const textLayer = closestElement(range.startContainer, '.pdf-text-layer')
  const page = Number(textLayer?.closest<HTMLElement>('[data-pdf-page]')?.dataset.pdfPage)
  if (!textLayer || !page) {
    return null
  }

  let quote = selection.toString()
  if (!textLayer.contains(range.endContainer)) {
    range.setEnd(textLayer, textLayer.childNodes.length)
    quote = range.toString()
  }
  quote = quote.replace(/\s+/g, ' ').trim()
  if (!quote) {
    return null
  }

  const charOffset = getOffsetInTextLayer(textLayer, range.startContainer, range.startOffset)
  const charEnd = getOffsetInTextLayer(textLayer, range.endContainer, range.endOffset)

  return {
    kind: 'pdf',
    page,
    quote,
    charOffset,
    charEnd: Math.max(charEnd, charOffset + 1),
    globalOffset: 0,
  }
}
