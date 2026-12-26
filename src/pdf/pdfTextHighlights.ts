import type { DocumentComment } from '../documentComments'
import { isPdfCommentAnchor } from '../documents/commentAnchorUtils'
import { foldedMatches, foldText, searchTokens } from '../text/foldText'
import { findTextMatch } from '../text/textMatch'

export type TextHighlightRange = {
  start: number
  end: number
  className: string
  commentId?: string
}

type TextLayerSegment = {
  span: HTMLElement
  start: number
  end: number
}

/** The layer's text, with line ends as newlines, and where each run sits in it. */
export function readTextLayer(textLayer: HTMLElement) {
  const segments: TextLayerSegment[] = []
  let text = ''

  for (const child of textLayer.children) {
    if (child.tagName === 'BR') {
      text += '\n'
      continue
    }

    const value = child.textContent ?? ''
    if (value) {
      segments.push({ span: child as HTMLElement, start: text.length, end: text.length + value.length })
      text += value
    }
  }

  return { text, segments }
}

export function findQueryRanges(text: string, query: string) {
  const folded = foldText(text)
  const phrase = foldedMatches(folded, foldText(query).text)
  return phrase.length > 0
    ? phrase
    : searchTokens(query).flatMap((token) => foldedMatches(folded, token))
}

export function buildPageHighlightRanges(
  pageNumber: number,
  layerText: string,
  options: {
    searchQuery: string
    comments: DocumentComment[]
    activeCommentId: string
  },
) {
  const ranges: TextHighlightRange[] = findQueryRanges(layerText, options.searchQuery).map(
    (range) => ({ ...range, className: 'pdf-search-hit' }),
  )

  for (const { id, anchor } of options.comments) {
    if (!isPdfCommentAnchor(anchor) || anchor.page !== pageNumber) {
      continue
    }

    const match = findTextMatch(layerText, anchor.quote, {
      hint: layerText ? Math.min(1, anchor.charOffset / layerText.length) : undefined,
    })
    if (match) {
      ranges.push({
        start: match.start,
        end: match.end,
        className:
          id === options.activeCommentId
            ? 'pdf-comment-hit pdf-comment-hit-active'
            : 'pdf-comment-hit',
        commentId: id,
      })
    }
  }

  return ranges
}

/** Paint ranges by wrapping exactly the matched characters of each run. */
export function applyHighlightsToTextLayer(
  textLayer: HTMLElement,
  segments: TextLayerSegment[],
  ranges: TextHighlightRange[],
) {
  const ownerDocument = textLayer.ownerDocument

  for (const { span, start, end } of segments) {
    const hits = ranges.filter((range) => range.end > start && range.start < end)
    if (hits.length === 0 && !span.firstElementChild) {
      continue
    }

    const text = span.textContent ?? ''
    if (hits.length === 0) {
      span.textContent = text
      continue
    }

    const cuts = [0, text.length]
    for (const hit of hits) {
      cuts.push(Math.max(0, hit.start - start), Math.min(text.length, hit.end - start))
    }
    const edges = [...new Set(cuts)].sort((left, right) => left - right)

    const pieces: Node[] = []
    for (let index = 0; index + 1 < edges.length; index += 1) {
      const from = edges[index]
      const to = edges[index + 1]
      const covering = hits.filter((hit) => hit.start - start <= from && hit.end - start >= to)
      const value = text.slice(from, to)
      if (covering.length === 0) {
        pieces.push(ownerDocument.createTextNode(value))
        continue
      }

      const mark = ownerDocument.createElement('span')
      mark.className = [...new Set(covering.map((hit) => hit.className))].join(' ')
      const commentId = covering.find((hit) => hit.commentId)?.commentId
      if (commentId) {
        mark.dataset.commentId = commentId
      }
      mark.textContent = value
      pieces.push(mark)
    }
    span.replaceChildren(...pieces)
  }
}
