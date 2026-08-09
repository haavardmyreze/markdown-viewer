import type { CommentAnchor, MarkdownCommentAnchor } from './documentComments'
import {
  buildDomTextIndex,
  domPositionToOffset,
  type DomTextIndex,
} from './markdown/domText'
import {
  getPlainTextProjection,
  sourceOffsetToPlain,
  type PlainTextProjection,
} from './markdown/plainText'
import {
  collapseWhitespace,
  findTextMatch,
  prepareHaystack,
  type PreparedHaystack,
} from './text/textMatch'

export type TocEntryLike = {
  id: string
  text: string
  level: number
}

const CONTEXT_LENGTH = 120

function escapeRegex(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function getNearestHeadingId(node: Node | null, scope: ParentNode) {
  let element =
    node instanceof HTMLElement ? node : node?.parentElement ?? null

  while (element && scope.contains(element)) {
    if (element.matches('h1[id], h2[id], h3[id]')) {
      return element.id
    }

    // Walk backwards through preceding siblings before climbing: the heading
    // for a paragraph is a sibling above it, not an ancestor.
    let sibling = element.previousElementSibling
    while (sibling) {
      if (sibling.matches('h1[id], h2[id], h3[id]')) {
        return sibling.id
      }
      const nested = sibling.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id]')
      if (nested.length > 0) {
        return nested[nested.length - 1].id
      }
      sibling = sibling.previousElementSibling
    }

    element = element.parentElement
  }

  return ''
}

export function getPaperRoot(node: Node | null, scope: ParentNode) {
  let element =
    node instanceof HTMLElement ? node : node?.parentElement ?? null

  while (element && scope.contains(element)) {
    if (element.matches('.paper-scroll, .paper-page, .paper-card')) {
      return element
    }
    element = element.parentElement
  }

  return null
}

function findHeadingLineIndex(markdown: string, entry: TocEntryLike) {
  const pattern = new RegExp(
    `^#{1,3}\\s+${escapeRegex(entry.text.trim())}\\s*$`,
    'm',
  )
  const match = pattern.exec(markdown)
  return match?.index ?? -1
}

export function getSectionMarkdownRange(
  markdown: string,
  toc: TocEntryLike[],
  headingId: string,
) {
  const entryIndex = toc.findIndex((entry) => entry.id === headingId)
  if (entryIndex === -1) {
    return { start: 0, end: markdown.length }
  }

  const entry = toc[entryIndex]
  const start = findHeadingLineIndex(markdown, entry)
  if (start === -1) {
    return { start: 0, end: markdown.length }
  }

  let end = markdown.length
  for (let index = entryIndex + 1; index < toc.length; index += 1) {
    const nextEntry = toc[index]
    if (nextEntry.level > entry.level) {
      continue
    }

    const nextStart = findHeadingLineIndex(markdown, nextEntry)
    if (nextStart !== -1 && nextStart > start) {
      end = nextStart
      break
    }
  }

  return { start, end }
}

function getSectionPlainRange(
  markdown: string,
  projection: PlainTextProjection,
  toc: TocEntryLike[],
  headingId: string,
) {
  if (!headingId) {
    return null
  }

  const source = getSectionMarkdownRange(markdown, toc, headingId)
  if (source.start === 0 && source.end === markdown.length) {
    return null
  }

  return {
    start: sourceOffsetToPlain(projection, source.start),
    end: sourceOffsetToPlain(projection, source.end),
  }
}

/** True when the selection starts in page furniture rather than in the prose. */
function startsInFurniture(node: Node | null) {
  const element = node instanceof HTMLElement ? node : node?.parentElement ?? null
  return Boolean(element?.closest('.page-running-header, .page-number, .measure-host'))
}

function trimToText(text: string, start: number, end: number) {
  let from = start
  let to = end

  while (from < to && /\s/.test(text[from])) {
    from += 1
  }
  while (to > from && /\s/.test(text[to - 1])) {
    to -= 1
  }

  return { from, to }
}

export type SelectionContext = {
  quote: string
  prefix: string
  suffix: string
  /** Where the selection starts in the rendered document, as a 0–1 ratio. */
  ratio: number
}

/**
 * Read a selection out of the rendered document as plain text plus the context
 * around it. The selection may cross inline elements and block boundaries; the
 * result is the text the reader actually sees, with markup already resolved.
 */
export function readSelectionContext(
  selection: Selection,
  scope: HTMLElement,
  index?: DomTextIndex,
): SelectionContext | null {
  if (selection.rangeCount === 0 || selection.isCollapsed) {
    return null
  }

  const range = selection.getRangeAt(0)
  if (!scope.contains(range.commonAncestorContainer)) {
    return null
  }

  if (startsInFurniture(range.startContainer)) {
    return null
  }

  if (!getPaperRoot(range.startContainer, scope)) {
    return null
  }

  const textIndex = index ?? buildDomTextIndex(scope)
  const rawStart = domPositionToOffset(
    textIndex,
    range.startContainer,
    range.startOffset,
    'start',
  )
  const rawEnd = domPositionToOffset(
    textIndex,
    range.endContainer,
    range.endOffset,
    'end',
  )

  if (rawStart === null || rawEnd === null || rawEnd <= rawStart) {
    return null
  }

  const { from, to } = trimToText(textIndex.text, rawStart, rawEnd)
  const quote = collapseWhitespace(textIndex.text.slice(from, to))
  if (!quote) {
    return null
  }

  return {
    quote,
    prefix: collapseWhitespace(
      textIndex.text.slice(Math.max(0, from - CONTEXT_LENGTH), from),
    ),
    suffix: collapseWhitespace(textIndex.text.slice(to, to + CONTEXT_LENGTH)),
    ratio: textIndex.text.length > 0 ? from / textIndex.text.length : 0,
  }
}

// One prepared haystack per projection: re-anchoring a file matches every
// comment against the same text.
const haystackByProjection = new WeakMap<PlainTextProjection, PreparedHaystack>()

function projectionHaystack(projection: PlainTextProjection) {
  let haystack = haystackByProjection.get(projection)
  if (!haystack) {
    haystack = prepareHaystack(projection.text)
    haystackByProjection.set(projection, haystack)
  }
  return haystack
}

/**
 * Locate a quote in the document's plain-text projection. Returns projection
 * offsets — the space every markdown comment anchor is stored in.
 */
export function anchorQuoteInProjection(
  projection: PlainTextProjection,
  context: {
    quote: string
    prefix?: string
    suffix?: string
    ratio?: number
    preferRange?: { start: number; end: number } | null
  },
) {
  return findTextMatch(projectionHaystack(projection), context.quote, {
    prefix: context.prefix,
    suffix: context.suffix,
    hint: context.ratio,
    preferRange: context.preferRange,
  })
}

export function resolveSelectionAnchor(
  markdown: string,
  selection: Selection,
  scope: HTMLElement,
  toc: TocEntryLike[],
): CommentAnchor | null {
  const context = readSelectionContext(selection, scope)
  if (!context) {
    return null
  }

  const range = selection.getRangeAt(0)
  const headingId = getNearestHeadingId(range.startContainer, scope)
  const projection = getPlainTextProjection(markdown)
  const match = anchorQuoteInProjection(projection, {
    ...context,
    preferRange: getSectionPlainRange(markdown, projection, toc, headingId),
  })

  if (!match) {
    return null
  }

  const anchor: MarkdownCommentAnchor = {
    kind: 'markdown',
    space: 'plain',
    start: match.start,
    end: match.end,
    quote: context.quote,
    prefix: context.prefix,
    suffix: context.suffix,
    headingId,
  }

  return anchor
}
