import type {
  CodeCommentAnchor,
  CommentAnchor,
  CsvCommentAnchor,
  PdfCommentAnchor,
} from '../documentComments'

export function isPdfCommentAnchor(anchor: CommentAnchor): anchor is PdfCommentAnchor {
  return anchor.kind === 'pdf'
}

export function isCsvCommentAnchor(anchor: CommentAnchor): anchor is CsvCommentAnchor {
  return anchor.kind === 'csv'
}

export function isCodeCommentAnchor(anchor: CommentAnchor): anchor is CodeCommentAnchor {
  return anchor.kind === 'code'
}

export function getCommentAnchorSortKey(anchor: CommentAnchor) {
  if (isPdfCommentAnchor(anchor)) {
    // Page first: a PDF's text offsets are not known until all of it is read.
    return anchor.page * 1e7 + anchor.charOffset
  }

  if (isCsvCommentAnchor(anchor)) {
    return anchor.globalOffset
  }

  if (isCodeCommentAnchor(anchor)) {
    return anchor.globalOffset
  }

  return anchor.start
}

export function normalizeCommentAnchor(anchor: CommentAnchor): CommentAnchor {
  if (anchor.kind === 'pdf' || anchor.kind === 'csv' || anchor.kind === 'code') {
    return anchor
  }

  return {
    kind: 'markdown',
    space: anchor.space,
    start: anchor.start,
    end: anchor.end,
    quote: anchor.quote,
    prefix: anchor.prefix,
    suffix: anchor.suffix,
    headingId: anchor.headingId,
  }
}
