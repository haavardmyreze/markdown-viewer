import { describe, expect, it, vi } from 'vitest'
import { joinTextItems, pageNumberFromSectionId } from './pdfDocument'
import { searchPdfPages } from './pdfSearch'

// pdfjs.ts works out where its files are from the page's address.
vi.hoisted(() => vi.stubGlobal('window', { location: { origin: 'http://localhost' } }))

describe('searchPdfPages', () => {
  const pages = ['Intro', 'The pigeonhole principle', 'A principle. Later, a pigeonhole.', 'Pigeonhole  Principle']

  it('returns pages with the phrase, in reading order', () => {
    expect(searchPdfPages(pages, 'pigeonhole principle').map(({ page }) => page)).toEqual([2, 4])
  })

  it('falls back to all words only when the phrase is nowhere', () => {
    expect(searchPdfPages(pages, 'later principle').map(({ page }) => page)).toEqual([3])
    expect(searchPdfPages(pages, 'later intro')).toEqual([])
  })

  it('sees through ligatures and accents', () => {
    expect(searchPdfPages(['de\ufb01nition of a caf\u00e9'], 'definition of a cafe')).toHaveLength(1)
  })
})

describe('joinTextItems', () => {
  it('does not split words at kerning', () => {
    expect(
      joinTextItems([{ str: 'Pi' }, { str: 'geon', hasEOL: true }, { str: 'hole' }]),
    ).toBe('Pigeon hole')
  })
})

describe('pageNumberFromSectionId', () => {
  it('knows page ids and nothing else', () => {
    expect(pageNumberFromSectionId('pdf-page-12')).toBe(12)
    expect(pageNumberFromSectionId('chapter-one')).toBeNull()
  })
})
