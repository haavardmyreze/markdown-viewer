import { describe, expect, it } from 'vitest'
import { buildLookUp, WHOLE_DOCUMENT_CHARS } from './explainTerm'

const request = (term: string, documentText: string) => ({
  term,
  passage: `text with «${term}» in it`,
  fileName: 'notes.md',
  documentText,
})

describe('buildLookUp', () => {
  it('sends a document whole, the same for every term so that it can be cached', () => {
    const text = 'About glitches.\n\nNothing on them here.\n\nThe end.'
    const first = buildLookUp(request('glitch', text))
    const second = buildLookUp(request('blur', text))
    expect(first.system).toContain(text)
    expect(second.system).toBe(first.system)
    expect(first.question).toContain('«glitch»')
    expect(first.question).not.toContain('<excerpts>')
  })

  it('sends a long one as the parts that mention the term', () => {
    const filler = `${'Something else entirely. '.repeat(40)}\n\n`.repeat(100)
    const text = `${filler}A glitch is a sudden fault.\n\n${filler}`
    expect(text.length).toBeGreaterThan(WHOLE_DOCUMENT_CHARS)
    const { system, question } = buildLookUp(request('glitch', text))
    expect(system).not.toContain('Something else')
    expect(question).toContain('A glitch is a sudden fault.')
    expect(question.length).toBeLessThan(25_000)
  })
})
