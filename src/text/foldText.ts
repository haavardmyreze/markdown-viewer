// Case-, accent- and whitespace-insensitive text for searching, with a map
// back to the original so a match can be highlighted where it really is.

export type FoldedText = {
  text: string
  /** map[i] = index in the original of text[i]. */
  map: number[]
}

const COMBINING_MARKS = /\p{M}/gu

export function foldText(source: string): FoldedText {
  let text = ''
  const map: number[] = []
  let pendingSpace = false

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (/\s/.test(char)) {
      pendingSpace = text.length > 0
      continue
    }

    const code = source.charCodeAt(index)
    // NFKD also opens up ligatures, which PDFs use freely: "ﬁ" → "fi".
    const folded =
      code < 128
        ? char.toLowerCase()
        : char.normalize('NFKD').replace(COMBINING_MARKS, '').toLowerCase()
    if (!folded) {
      continue
    }

    if (pendingSpace) {
      text += ' '
      map.push(index)
      pendingSpace = false
    }
    text += folded
    for (let position = 0; position < folded.length; position += 1) {
      map.push(index)
    }
  }

  return { text, map }
}

/** Words of a query, in any script. */
export function searchTokens(query: string) {
  return foldText(query)
    .text.split(/[^\p{L}\p{N}_-]+/u)
    .filter((token) => token.length >= 2)
}

/** Ranges in the original text where an already folded needle occurs. */
export function foldedMatches(folded: FoldedText, needle: string) {
  const ranges: { start: number; end: number }[] = []
  if (!needle) {
    return ranges
  }

  let index = folded.text.indexOf(needle)
  while (index !== -1) {
    ranges.push({
      start: folded.map[index],
      end: folded.map[index + needle.length - 1] + 1,
    })
    index = folded.text.indexOf(needle, index + needle.length)
  }
  return ranges
}
