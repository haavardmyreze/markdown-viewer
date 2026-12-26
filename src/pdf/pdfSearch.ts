import { foldText, searchTokens, type FoldedText } from '../text/foldText'

export type PdfSearchResult = {
  id: string
  page: number
  text: string
  snippet: string
}

// Page texts are append-only while a document loads, so folding each once is
// enough no matter how many keystrokes follow.
const foldedPages = new Map<string, FoldedText>()
const FOLDED_LIMIT = 4000

function foldedPage(text: string) {
  let folded = foldedPages.get(text)
  if (!folded) {
    if (foldedPages.size >= FOLDED_LIMIT) {
      foldedPages.clear()
    }
    folded = foldText(text)
    foldedPages.set(text, folded)
  }
  return folded
}

export function clearPdfSearchCache() {
  foldedPages.clear()
}

function buildSnippet(text: string, at: number) {
  const start = Math.max(0, at - 48)
  const end = Math.min(text.length, at + 92)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
}

/**
 * Pages containing the query, in reading order. Only when the phrase appears
 * nowhere does it fall back to pages containing all of its words.
 */
export function searchPdfPages(pageTexts: string[], query: string): PdfSearchResult[] {
  const phrase = foldText(query).text
  if (!phrase) {
    return []
  }

  const collect = (locate: (folded: FoldedText) => number) => {
    const results: PdfSearchResult[] = []
    pageTexts.forEach((text, index) => {
      const folded = foldedPage(text)
      const at = locate(folded)
      if (at >= 0) {
        results.push({
          id: `pdf-page-${index + 1}`,
          page: index + 1,
          text: `Page ${index + 1}`,
          snippet: buildSnippet(text, folded.map[at]),
        })
      }
    })
    return results
  }

  const exact = collect((folded) => folded.text.indexOf(phrase))
  if (exact.length > 0) {
    return exact
  }

  const tokens = searchTokens(query)
  if (tokens.length < 2) {
    return []
  }
  return collect((folded) =>
    tokens.every((token) => folded.text.includes(token)) ? folded.text.indexOf(tokens[0]) : -1,
  )
}
