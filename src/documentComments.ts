import { useCallback, useEffect, useMemo, useState } from 'react'
import { getCommentAnchorSortKey, normalizeCommentAnchor } from './documents/commentAnchorUtils'
import { anchorQuoteInProjection } from './commentAnchors'
import { getPlainTextProjection } from './markdown/plainText'

export type MarkdownCommentAnchor = {
  kind?: 'markdown'
  /**
   * Offsets into the document's plain-text projection (see markdown/plainText).
   * Anchors written before that projection existed used raw markdown offsets and
   * carry no `space`; they are re-anchored the first time the document loads.
   */
  space?: 'plain'
  start: number
  end: number
  /** The passage as it reads on screen, with inline markup already resolved. */
  quote: string
  /** Surrounding text, used to pick the right occurrence of a repeated quote. */
  prefix?: string
  suffix?: string
  headingId: string
}

export type PdfCommentAnchor = {
  kind: 'pdf'
  page: number
  quote: string
  charOffset: number
  charEnd: number
  globalOffset: number
}

export type CsvCommentAnchor = {
  kind: 'csv'
  row: number
  col: number
  quote: string
  globalOffset: number
}

export type CodeCommentAnchor = {
  kind: 'code'
  line: number
  quote: string
  globalOffset: number
}

export type CommentAnchor =
  | MarkdownCommentAnchor
  | PdfCommentAnchor
  | CsvCommentAnchor
  | CodeCommentAnchor

export type DocumentComment = {
  id: string
  anchor: CommentAnchor
  body: string
  createdAt: number
  updatedAt: number
}

/** What a reader's comments are anchored to. */
export type CommentSource =
  | { format: 'markdown'; markdown: string }
  | { format: 'pdf' | 'csv' | 'code' }

const STORAGE_PREFIX = 'mdv-comments:'

function storageKey(docKey: string) {
  return `${STORAGE_PREFIX}${docKey}`
}

function createCommentId() {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) {
    return crypto.randomUUID()
  }

  return `comment-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function normalizeStoredComment(comment: DocumentComment): DocumentComment {
  return {
    ...comment,
    anchor: normalizeCommentAnchor(comment.anchor),
  }
}

export function loadDocumentComments(docKey: string): DocumentComment[] {
  if (!docKey) {
    return []
  }

  try {
    const raw = localStorage.getItem(storageKey(docKey))
    if (!raw) {
      return []
    }

    const parsed = JSON.parse(raw) as DocumentComment[]
    if (!Array.isArray(parsed)) {
      return []
    }

    return parsed
      .filter(
        (comment) =>
          comment &&
          typeof comment.id === 'string' &&
          typeof comment.body === 'string' &&
          comment.anchor &&
          typeof comment.anchor.quote === 'string',
      )
      .map(normalizeStoredComment)
      .sort(
        (left, right) =>
          getCommentAnchorSortKey(left.anchor) - getCommentAnchorSortKey(right.anchor),
      )
  } catch {
    return []
  }
}

const THUMBNAILS_KEY = 'qr-doc-thumbs-v1'

export function saveDocumentComments(docKey: string, comments: DocumentComment[]) {
  if (!docKey) {
    return
  }

  const write = () => localStorage.setItem(storageKey(docKey), JSON.stringify(comments))
  try {
    write()
  } catch {
    try {
      // Storage is most likely full. Card previews can be made again; what
      // someone wrote cannot.
      localStorage.removeItem(THUMBNAILS_KEY)
      write()
    } catch (error) {
      console.error('Comments could not be saved.', error)
    }
  }
}

/**
 * The stored comments as this document should show them. Nothing is ever
 * dropped from storage here: a quote that cannot be found right now (text
 * still loading, passage edited) is a comment to keep, not to delete.
 */
export function commentsForSource(
  source: CommentSource,
  comments: DocumentComment[],
): DocumentComment[] {
  const relevant = comments.filter(
    (comment) => (comment.anchor.kind ?? 'markdown') === source.format,
  )

  return (
    source.format === 'markdown'
      ? reanchorMarkdownComments(source.markdown, relevant)
      : relevant
  ).sort(
    (left, right) =>
      getCommentAnchorSortKey(left.anchor) - getCommentAnchorSortKey(right.anchor),
  )
}

/**
 * Re-locate markdown anchors against the current document. Offsets drift when a
 * document is edited, and anchors saved before the plain-text projection existed
 * point into raw markdown, so every anchor is matched by quote and re-pinned.
 * A comment whose quote has vanished keeps its old anchor rather than being
 * dropped — it simply will not paint until the passage comes back.
 */
function reanchorMarkdownComments(
  markdown: string,
  comments: DocumentComment[],
): DocumentComment[] {
  const markdownComments = comments.filter(
    (comment) => comment.anchor.kind === undefined || comment.anchor.kind === 'markdown',
  )
  if (markdownComments.length === 0) {
    return comments
  }

  const projection = getPlainTextProjection(markdown)

  return comments.map((comment) => {
    const anchor = comment.anchor
    if (anchor.kind !== undefined && anchor.kind !== 'markdown') {
      return comment
    }

    const quote = anchor.quote.trim()
    if (!quote) {
      return comment
    }

    // Legacy offsets index the raw source; new ones index the projection.
    const scale = anchor.space === 'plain' ? projection.text.length : markdown.length
    const match = anchorQuoteInProjection(projection, {
      quote,
      prefix: anchor.prefix,
      suffix: anchor.suffix,
      ratio: scale > 0 ? Math.min(1, Math.max(0, anchor.start / scale)) : undefined,
    })

    if (!match) {
      return comment
    }

    if (
      anchor.space === 'plain' &&
      anchor.start === match.start &&
      anchor.end === match.end
    ) {
      return comment
    }

    return {
      ...comment,
      anchor: { ...anchor, space: 'plain' as const, start: match.start, end: match.end },
    }
  })
}

export function useDocumentComments(docKey: string, source: CommentSource) {
  const [stored, setStored] = useState<DocumentComment[]>(() => loadDocumentComments(docKey))
  const [activeCommentId, setActiveCommentId] = useState('')
  const comments = useMemo(() => commentsForSource(source, stored), [source, stored])

  useEffect(() => {
    setStored(loadDocumentComments(docKey))
    setActiveCommentId('')

    // The same document open in another tab.
    const onStorage = (event: StorageEvent) => {
      if (event.key === storageKey(docKey)) {
        setStored(loadDocumentComments(docKey))
      }
    }
    window.addEventListener('storage', onStorage)
    return () => window.removeEventListener('storage', onStorage)
  }, [docKey])

  // Storage is written only in answer to the user, and always from what is
  // stored now, so opening a document can never change its comments.
  const change = useCallback(
    (apply: (current: DocumentComment[]) => DocumentComment[]) => {
      const next = apply(loadDocumentComments(docKey))
      saveDocumentComments(docKey, next)
      setStored(next)
    },
    [docKey],
  )

  const addComment = useCallback(
    (anchor: CommentAnchor, body: string) => {
      const trimmedBody = body.trim()
      if (!trimmedBody) {
        return null
      }

      const now = Date.now()
      const comment: DocumentComment = {
        id: createCommentId(),
        anchor: normalizeCommentAnchor(anchor),
        body: trimmedBody,
        createdAt: now,
        updatedAt: now,
      }

      change((current) => [...current, comment])
      setActiveCommentId(comment.id)
      return comment
    },
    [change],
  )

  const updateComment = useCallback(
    (id: string, body: string) => {
      const trimmedBody = body.trim()
      if (!trimmedBody) {
        return
      }

      change((current) =>
        current.map((comment) =>
          comment.id === id
            ? { ...comment, body: trimmedBody, updatedAt: Date.now() }
            : comment,
        ),
      )
    },
    [change],
  )

  const deleteComment = useCallback(
    (id: string) => {
      change((current) => current.filter((comment) => comment.id !== id))
      setActiveCommentId((current) => (current === id ? '' : current))
    },
    [change],
  )

  return {
    comments,
    activeCommentId,
    setActiveCommentId,
    addComment,
    updateComment,
    deleteComment,
  }
}
