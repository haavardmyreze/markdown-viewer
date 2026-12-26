export function slugify(text: string) {
  return text
    .toLowerCase()
    // Letters of every alphabet: "Østers" and "Ærlig" are headings too.
    .replace(/[^\p{L}\p{M}\p{N}_\s-]/gu, '')
    .trim()
    .replace(/\s+/g, '-')
}

/** Pure function of heading text — must match ids rendered in the document. */
export function headingId(text: string) {
  return slugify(text) || 'section'
}

export type SectionRef = {
  id: string
  text: string
  level: number
}

/** An id from a URL fragment, which anyone may have typed or cut short. */
export function decodeFragment(value: string) {
  try {
    return decodeURIComponent(value)
  } catch {
    return value
  }
}
