// Whitespace-tolerant text matching used to line up a quote captured from the
// rendered DOM with the same passage in the markdown source projection (and
// back again). Both sides are normalized before searching so line wrapping,
// collapsed whitespace and stray zero-width characters never break a match.

export type NormalizedText = {
  text: string
  /** map[i] = index in the original string of text[i]. */
  map: number[]
}

const ZERO_WIDTH = /[\u200b-\u200d\ufeff]/

function isSpace(value: string) {
  return /\s/.test(value) || value === '\u00a0'
}

/** Collapse whitespace runs to a single space and trim the ends. */
export function normalizeForMatch(source: string): NormalizedText {
  const chars: string[] = []
  const map: number[] = []
  let pendingSpace = false

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]

    if (ZERO_WIDTH.test(char)) {
      continue
    }

    if (isSpace(char)) {
      if (chars.length > 0) {
        pendingSpace = true
      }
      continue
    }

    if (pendingSpace) {
      chars.push(' ')
      map.push(index)
      pendingSpace = false
    }

    chars.push(char)
    map.push(index)
  }

  return { text: chars.join(''), map }
}

/** Letters and digits only — the last-resort match when punctuation differs. */
function normalizeLoose(source: string): NormalizedText {
  const chars: string[] = []
  const map: number[] = []

  for (let index = 0; index < source.length; index += 1) {
    const char = source[index]
    if (/[\p{L}\p{N}]/u.test(char)) {
      chars.push(char.toLowerCase())
      map.push(index)
    }
  }

  return { text: chars.join(''), map }
}

export function collapseWhitespace(source: string) {
  return normalizeForMatch(source).text
}

export type TextMatchOptions = {
  /** Text immediately before the quote when it was captured. */
  prefix?: string
  /** Text immediately after the quote when it was captured. */
  suffix?: string
  /** Where the quote sat in its document, as a 0–1 ratio. */
  hint?: number
  /** Range (in haystack offsets) the quote is expected to fall inside. */
  preferRange?: { start: number; end: number } | null
}

export type TextMatch = {
  start: number
  end: number
  score: number
}

const MAX_CANDIDATES = 400
const CONTEXT_WINDOW = 120
const CONTEXT_COMPARE = 40

function collectOccurrences(haystack: string, needle: string) {
  const found: number[] = []
  let from = 0

  while (found.length < MAX_CANDIDATES) {
    const index = haystack.indexOf(needle, from)
    if (index === -1) {
      break
    }
    found.push(index)
    from = index + Math.max(1, needle.length)
  }

  return found
}

function scoreCandidate(
  haystack: string,
  start: number,
  end: number,
  options: TextMatchOptions,
  prefix: string,
  suffix: string,
) {
  let score = 0

  if (prefix) {
    const before = normalizeForMatch(
      haystack.slice(Math.max(0, start - CONTEXT_WINDOW), start),
    ).text
    const tail = prefix.slice(-CONTEXT_COMPARE)
    if (before.endsWith(tail)) {
      score += 8
    } else if (before.includes(tail)) {
      score += 4
    } else if (tail.length >= 10 && before.endsWith(tail.slice(-10))) {
      score += 3
    }
  }

  if (suffix) {
    const after = normalizeForMatch(haystack.slice(end, end + CONTEXT_WINDOW)).text
    const head = suffix.slice(0, CONTEXT_COMPARE)
    if (after.startsWith(head)) {
      score += 8
    } else if (after.includes(head)) {
      score += 4
    } else if (head.length >= 10 && after.startsWith(head.slice(0, 10))) {
      score += 3
    }
  }

  const preferRange = options.preferRange
  if (preferRange && start >= preferRange.start && end <= preferRange.end) {
    score += 5
  }

  if (typeof options.hint === 'number' && haystack.length > 0) {
    const ratio = start / haystack.length
    score += Math.max(0, 3 - Math.abs(ratio - options.hint) * 30)
  }

  return score
}

/**
 * A haystack with its normalizations kept alongside it. Matching several quotes
 * against one document — repainting every comment, re-anchoring a whole file —
 * would otherwise re-normalize the entire text once per quote.
 */
export class PreparedHaystack {
  readonly raw: string
  readonly normalized: NormalizedText
  private looseCache: NormalizedText | null = null

  constructor(raw: string) {
    this.raw = raw
    this.normalized = normalizeForMatch(raw)
  }

  /** Built on demand: only quotes that fail the normal match need it. */
  get loose(): NormalizedText {
    this.looseCache ??= normalizeLoose(this.raw)
    return this.looseCache
  }
}

export function prepareHaystack(raw: string) {
  return new PreparedHaystack(raw)
}

/**
 * Find `needle` inside `haystack`, returning offsets into the raw haystack.
 * Ambiguity is resolved with the surrounding context and position hint, so a
 * phrase that repeats across a document still lands on the right occurrence.
 */
export function findTextMatch(
  haystack: string | PreparedHaystack,
  needle: string,
  options: TextMatchOptions = {},
): TextMatch | null {
  const prepared =
    haystack instanceof PreparedHaystack ? haystack : new PreparedHaystack(haystack)
  const raw = prepared.raw
  const normalizedHaystack = prepared.normalized
  const normalizedNeedle = normalizeForMatch(needle)

  if (!normalizedNeedle.text || !normalizedHaystack.text) {
    return null
  }

  let ranges = collectOccurrences(
    normalizedHaystack.text,
    normalizedNeedle.text,
  ).map((index) => ({
    start: normalizedHaystack.map[index],
    end: normalizedHaystack.map[index + normalizedNeedle.text.length - 1] + 1,
  }))

  if (ranges.length === 0) {
    const looseHaystack = prepared.loose
    const looseNeedle = normalizeLoose(needle)
    if (!looseNeedle.text) {
      return null
    }

    ranges = collectOccurrences(looseHaystack.text, looseNeedle.text).map((index) => ({
      start: looseHaystack.map[index],
      end: looseHaystack.map[index + looseNeedle.text.length - 1] + 1,
    }))
  }

  if (ranges.length === 0) {
    return null
  }

  const prefix = options.prefix ? normalizeForMatch(options.prefix).text : ''
  const suffix = options.suffix ? normalizeForMatch(options.suffix).text : ''

  let best: TextMatch | null = null
  for (const range of ranges) {
    const score = scoreCandidate(raw, range.start, range.end, options, prefix, suffix)
    if (!best || score > best.score) {
      best = { start: range.start, end: range.end, score }
    }
  }

  return best
}
