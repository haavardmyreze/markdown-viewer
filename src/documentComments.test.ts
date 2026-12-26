import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  commentsForSource,
  loadDocumentComments,
  saveDocumentComments,
  type DocumentComment,
} from './documentComments'

function comment(id: string, page: number, quote = 'text'): DocumentComment {
  return {
    id,
    body: `note ${id}`,
    createdAt: 1,
    updatedAt: 1,
    anchor: { kind: 'pdf', page, quote, charOffset: 0, charEnd: 4, globalOffset: 0 },
  } as DocumentComment
}

let stored: Map<string, string>
let capacity = Infinity

beforeEach(() => {
  stored = new Map()
  capacity = Infinity
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => stored.get(key) ?? null,
    removeItem: (key: string) => stored.delete(key),
    setItem: (key: string, value: string) => {
      const others = [...stored].filter(([name]) => name !== key)
      if (others.reduce((sum, [, text]) => sum + text.length, value.length) > capacity) {
        throw new Error('QuotaExceededError')
      }
      stored.set(key, value)
    },
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('document comments', () => {
  it('keeps comments whose text cannot be found', () => {
    const comments = [comment('a', 3, 'not loaded yet')]
    expect(commentsForSource({ format: 'pdf' }, comments)).toHaveLength(1)
    const markdown = [
      { ...comments[0], anchor: { quote: 'gone', start: 0, end: 4 } },
    ] as DocumentComment[]
    expect(commentsForSource({ format: 'markdown', markdown: 'other' }, markdown)).toHaveLength(1)
  })

  it('orders PDF comments by page', () => {
    saveDocumentComments('doc', [comment('late', 20), comment('early', 3)])
    expect(loadDocumentComments('doc').map(({ id }) => id)).toEqual(['early', 'late'])
  })

  it('gives up card previews rather than a comment when storage is full', () => {
    stored.set('qr-doc-thumbs-v1', 'x'.repeat(5000))
    capacity = 5100
    saveDocumentComments('doc', [comment('a', 1)])
    expect(loadDocumentComments('doc')).toHaveLength(1)
  })
})
