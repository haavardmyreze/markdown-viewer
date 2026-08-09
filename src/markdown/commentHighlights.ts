// Paints comment highlights into the rendered document instead of injecting
// <mark> into the markdown source. Working in the DOM means a highlight can
// wrap part of a sentence that contains inline markup, and can continue across
// paragraphs, list items and headings — one comment, as many <mark> elements as
// the passage needs, all sharing the same data-comment-id.

import type { DocumentComment, MarkdownCommentAnchor } from '../documentComments'
import { BLOCK_SELECTOR, buildDomTextIndex, segmentsForRange } from './domText'
import { findTextMatch, prepareHaystack } from '../text/textMatch'

export type CommentHighlights = {
  /** Ids that found a home in the rendered document. */
  resolved: Set<string>
  clear: () => void
}

const EMPTY: CommentHighlights = { resolved: new Set(), clear: () => {} }

type Piece = {
  start: number
  end: number
  commentId: string
}

function blockOf(node: Text) {
  return node.parentElement?.closest(BLOCK_SELECTOR) ?? null
}

function isMarkdownAnchor(
  comment: DocumentComment,
): comment is DocumentComment & { anchor: MarkdownCommentAnchor } {
  const kind = comment.anchor.kind
  return kind === undefined || kind === 'markdown'
}

export function applyCommentHighlights(
  scope: HTMLElement,
  comments: DocumentComment[],
  options: { projectionLength?: number; activeCommentId?: string } = {},
): CommentHighlights {
  const targets = comments.filter(isMarkdownAnchor)
  if (targets.length === 0) {
    return EMPTY
  }

  const index = buildDomTextIndex(scope)
  if (!index.text) {
    return EMPTY
  }

  const projectionLength = options.projectionLength ?? 0
  const haystack = prepareHaystack(index.text)
  const pieces = new Map<Text, Piece[]>()

  // Where two comments overlap, the narrower one claims the shared text first:
  // a precise note stays visible instead of being swallowed by a broad one.
  const ordered = [...targets].sort(
    (left, right) =>
      left.anchor.end - left.anchor.start - (right.anchor.end - right.anchor.start),
  )

  for (const comment of ordered) {
    const anchor = comment.anchor
    const quote = anchor.quote?.trim()
    if (!quote) {
      continue
    }

    const match = findTextMatch(haystack, quote, {
      prefix: anchor.prefix,
      suffix: anchor.suffix,
      hint:
        projectionLength > 0
          ? Math.min(1, Math.max(0, anchor.start / projectionLength))
          : undefined,
    })

    if (!match) {
      continue
    }

    const segments = segmentsForRange(index, match.start, match.end)
    if (segments.length === 0) {
      continue
    }

    // Markup leaves formatting whitespace at block edges — the newline between
    // a list item's text and its nested list, say. Inside a run that whitespace
    // sits between words and must stay covered; at the ends of a run it would
    // hang past the text, so trim there only.
    const kept = segments.filter((segment) =>
      (segment.node.nodeValue ?? '').slice(segment.start, segment.end).trim(),
    )

    kept.forEach((segment, position) => {
      const value = segment.node.nodeValue ?? ''
      const block = blockOf(segment.node)
      let { start, end } = segment

      if (position === 0 || blockOf(kept[position - 1].node) !== block) {
        while (start < end && /\s/.test(value[start])) {
          start += 1
        }
      }

      if (position === kept.length - 1 || blockOf(kept[position + 1].node) !== block) {
        while (end > start && /\s/.test(value[end - 1])) {
          end -= 1
        }
      }

      if (end <= start) {
        return
      }

      const list = pieces.get(segment.node) ?? []
      list.push({ start, end, commentId: comment.id })
      pieces.set(segment.node, list)
    })
  }

  const marks: HTMLElement[] = []

  for (const [node, list] of pieces) {
    const value = node.nodeValue ?? ''
    const parent = node.parentNode
    if (!parent) {
      continue
    }

    // Overlapping comments share text: the first one to claim a stretch keeps it.
    list.sort((left, right) => left.start - right.start || right.end - left.end)

    const fragment = document.createDocumentFragment()
    let cursor = 0

    for (const piece of list) {
      const start = Math.max(piece.start, cursor)
      if (start >= piece.end) {
        continue
      }

      if (start > cursor) {
        fragment.appendChild(document.createTextNode(value.slice(cursor, start)))
      }

      const mark = document.createElement('mark')
      mark.className = 'comment-highlight'
      mark.dataset.commentId = piece.commentId
      if (options.activeCommentId && piece.commentId === options.activeCommentId) {
        mark.classList.add('active')
      }
      mark.textContent = value.slice(start, piece.end)
      fragment.appendChild(mark)
      marks.push(mark)
      cursor = piece.end
    }

    if (cursor < value.length) {
      fragment.appendChild(document.createTextNode(value.slice(cursor)))
    }

    parent.replaceChild(fragment, node)
  }

  // A comment can resolve in the text yet lose every stretch to an overlap.
  const painted = new Set(marks.map((mark) => mark.dataset.commentId ?? ''))
  markRunEdges(scope, painted)
  const releaseHover = bindGroupHover(scope)

  return {
    resolved: painted,
    clear: () => {
      releaseHover()
      for (const mark of marks) {
        const parent = mark.parentNode
        if (!parent) {
          continue
        }
        parent.replaceChild(document.createTextNode(mark.textContent ?? ''), mark)
        parent.normalize()
      }
      marks.length = 0
    },
  }
}

/**
 * A comment that crosses inline markup or block boundaries becomes several
 * <mark>s. Tag the ends of each visually continuous run so the styling rounds
 * and pads only the outside, and the run reads as one highlight.
 */
function markRunEdges(scope: HTMLElement, commentIds: Set<string>) {
  for (const commentId of commentIds) {
    const run = Array.from(
      scope.querySelectorAll<HTMLElement>(
        `mark.comment-highlight[data-comment-id="${CSS.escape(commentId)}"]`,
      ),
    )

    let index = 0
    while (index < run.length) {
      const block = run[index].closest(BLOCK_SELECTOR)
      let last = index
      while (last + 1 < run.length && run[last + 1].closest(BLOCK_SELECTOR) === block) {
        last += 1
      }

      for (let position = index; position <= last; position += 1) {
        const edges: string[] = []
        if (position === index) {
          edges.push('start')
        }
        if (position === last) {
          edges.push('end')
        }
        run[position].dataset.commentEdge = edges.join(' ')
      }

      index = last + 1
    }
  }
}

/** Hovering any part of a comment lights up every part of it. */
function bindGroupHover(scope: HTMLElement) {
  let hoveredId = ''

  const setHovered = (commentId: string) => {
    if (commentId === hoveredId) {
      return
    }
    hoveredId = commentId
    scope.querySelectorAll<HTMLElement>('mark.comment-highlight').forEach((mark) => {
      mark.classList.toggle('peer-hover', Boolean(commentId) && mark.dataset.commentId === commentId)
    })
  }

  const onOver = (event: MouseEvent) => {
    const target = (event.target as HTMLElement | null)?.closest<HTMLElement>(
      'mark.comment-highlight[data-comment-id]',
    )
    setHovered(target?.dataset.commentId ?? '')
  }

  const onLeave = () => setHovered('')

  scope.addEventListener('mouseover', onOver)
  scope.addEventListener('mouseleave', onLeave)

  return () => {
    scope.removeEventListener('mouseover', onOver)
    scope.removeEventListener('mouseleave', onLeave)
  }
}
