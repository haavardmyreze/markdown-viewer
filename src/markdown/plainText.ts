// A plain-text projection of a markdown document: the text roughly as it reads
// once rendered, plus a map from every projected character back to its offset in
// the markdown source.
//
// Comment anchors live in this projection rather than in raw markdown. That is
// what lets a selection cross inline markup — a sentence containing a **bold**
// word, a `code` span or a [link](url) — and still resolve to one stable range,
// and it lets a selection cross block boundaries without the anchor swallowing
// list bullets or heading hashes.

export type PlainTextProjection = {
  text: string
  /** map[i] = source offset of text[i]; the trailing entry is the source length. */
  map: number[]
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  hellip: '…',
  mdash: '—',
  ndash: '–',
  lsquo: '‘',
  rsquo: '’',
  ldquo: '“',
  rdquo: '”',
}

const ESCAPABLE = /[\\`*_{}[\]()#+\-.!~>|]/
const FENCE = /^\s{0,3}(`{3,}|~{3,})/
const THEMATIC_BREAK = /^\s{0,3}(?:(?:\*\s*){3,}|(?:-\s*){3,}|(?:_\s*){3,})$/
const SETEXT_UNDERLINE = /^\s{0,3}(?:=+|-{2,})\s*$/
const TABLE_DELIMITER = /^\s{0,3}\|?(?:\s*:?-+:?\s*\|)+\s*:?-*:?\s*\|?\s*$/
const BLOCKQUOTE_MARKER = /^\s{0,3}>\s?/
const LIST_MARKER = /^\s{0,8}(?:[-*+]|\d{1,9}[.)])\s+/
const TASK_MARKER = /^\[[ xX]\]\s+/
const ATX_HEADING = /^\s{0,3}#{1,6}\s+/
const ATX_TRAILING = /\s+#+\s*$/

type Line = { start: number; end: number }

function splitLines(source: string): Line[] {
  const lines: Line[] = []
  let start = 0

  for (let index = 0; index < source.length; index += 1) {
    if (source[index] === '\n') {
      lines.push({ start, end: index })
      start = index + 1
    }
  }

  lines.push({ start, end: source.length })
  return lines
}

export function buildPlainTextProjection(markdown: string): PlainTextProjection {
  const chars: string[] = []
  const map: number[] = []

  const emitChar = (value: string, at: number) => {
    chars.push(value)
    map.push(at)
  }

  // Verbatim source range — every character keeps its own source offset.
  const emitSpan = (from: number, to: number) => {
    for (let index = from; index < to; index += 1) {
      emitChar(markdown[index], index)
    }
  }

  // Substituted text (an entity, a break) — pinned to one source offset.
  const emitText = (value: string, at: number) => {
    for (let index = 0; index < value.length; index += 1) {
      emitChar(value[index], at)
    }
  }

  const runLength = (from: number, char: string, to: number) => {
    let index = from
    while (index < to && markdown[index] === char) {
      index += 1
    }
    return index - from
  }

  const findRun = (from: number, char: string, length: number, to: number) => {
    let index = from
    while (index < to) {
      if (markdown[index] === char && runLength(index, char, to) === length) {
        return index
      }
      index += 1
    }
    return -1
  }

  // Index of the `]` closing the `[` at openIndex, or -1.
  const matchBracket = (openIndex: number, to: number) => {
    let depth = 0
    for (let index = openIndex; index < to; index += 1) {
      const char = markdown[index]
      if (char === '\\') {
        index += 1
        continue
      }
      if (char === '[') {
        depth += 1
      } else if (char === ']') {
        depth -= 1
        if (depth === 0) {
          return index
        }
      }
    }
    return -1
  }

  // Index just past a link target — `(...)` inline or `[...]` reference — or -1.
  const skipLinkTarget = (from: number, to: number) => {
    if (markdown[from] === '(') {
      let depth = 0
      for (let index = from; index < to; index += 1) {
        const char = markdown[index]
        if (char === '\\') {
          index += 1
          continue
        }
        if (char === '(') {
          depth += 1
        } else if (char === ')') {
          depth -= 1
          if (depth === 0) {
            return index + 1
          }
        }
      }
      return -1
    }

    if (markdown[from] === '[') {
      const close = matchBracket(from, to)
      return close === -1 ? -1 : close + 1
    }

    return -1
  }

  const scanInline = (from: number, to: number, stripPipes: boolean) => {
    let index = from

    while (index < to) {
      const char = markdown[index]

      if (char === '\\' && index + 1 < to && ESCAPABLE.test(markdown[index + 1])) {
        emitChar(markdown[index + 1], index + 1)
        index += 2
        continue
      }

      if (stripPipes && char === '|') {
        emitChar(' ', index)
        index += 1
        continue
      }

      if (char === '`') {
        const length = runLength(index, '`', to)
        const close = findRun(index + length, '`', length, to)
        if (close !== -1) {
          emitSpan(index + length, close)
          index = close + length
          continue
        }
      }

      // Images render as an <img>, contributing no text of their own.
      if (char === '!' && markdown[index + 1] === '[') {
        const close = matchBracket(index + 1, to)
        if (close !== -1) {
          const next = skipLinkTarget(close + 1, to)
          if (next !== -1) {
            index = next
            continue
          }
        }
      }

      if (char === '[') {
        const close = matchBracket(index, to)
        if (close !== -1) {
          const next = skipLinkTarget(close + 1, to)
          if (next !== -1) {
            scanInline(index + 1, close, stripPipes)
            index = next
            continue
          }
        }
      }

      if (char === '<') {
        const close = markdown.indexOf('>', index + 1)
        if (close !== -1 && close < to) {
          const inner = markdown.slice(index + 1, close)
          if (/^(?:https?:\/\/|mailto:)/i.test(inner)) {
            emitSpan(index + 1, close)
            index = close + 1
            continue
          }
          if (/^\/?[a-zA-Z][a-zA-Z0-9-]*(?:[\s/]|$)/.test(inner)) {
            if (/^br\b|^br\/?$/i.test(inner)) {
              emitChar('\n', index)
            }
            index = close + 1
            continue
          }
        }
      }

      if (char === '&') {
        const semi = markdown.indexOf(';', index + 1)
        if (semi !== -1 && semi < to && semi - index <= 10) {
          const name = markdown.slice(index + 1, semi)
          if (/^#\d+$/.test(name)) {
            emitText(String.fromCodePoint(Number(name.slice(1))), index)
            index = semi + 1
            continue
          }
          if (/^#[xX][0-9a-fA-F]+$/.test(name)) {
            emitText(String.fromCodePoint(parseInt(name.slice(2), 16)), index)
            index = semi + 1
            continue
          }
          const mapped = ENTITIES[name]
          if (mapped) {
            emitText(mapped, index)
            index = semi + 1
            continue
          }
        }
      }

      if (char === '*' || char === '_' || char === '~') {
        const length = runLength(index, char, to)
        const runEnd = index + length
        const before = index > 0 ? markdown[index - 1] : ' '
        const after = runEnd < markdown.length ? markdown[runEnd] : ' '
        const flanking = !/\s/.test(after) || !/\s/.test(before)
        const intraword =
          char === '_' &&
          /[\p{L}\p{N}]/u.test(before) &&
          /[\p{L}\p{N}]/u.test(after)
        const eligible = char === '~' ? length >= 2 : true

        if (eligible && flanking && !intraword) {
          index = runEnd
          continue
        }
      }

      emitChar(char, index)
      index += 1
    }
  }

  let fenceToken = ''

  for (const line of splitLines(markdown)) {
    const raw = markdown.slice(line.start, line.end)

    const fenceMatch = FENCE.exec(raw)
    if (fenceMatch) {
      const token = fenceMatch[1]
      if (!fenceToken) {
        fenceToken = token
        emitChar('\n', line.end)
        continue
      }
      if (token[0] === fenceToken[0] && token.length >= fenceToken.length) {
        fenceToken = ''
        emitChar('\n', line.end)
        continue
      }
    }

    if (fenceToken) {
      emitSpan(line.start, line.end)
      emitChar('\n', line.end)
      continue
    }

    if (
      THEMATIC_BREAK.test(raw) ||
      SETEXT_UNDERLINE.test(raw) ||
      TABLE_DELIMITER.test(raw)
    ) {
      emitChar('\n', line.end)
      continue
    }

    let contentStart = line.start
    let contentEnd = line.end

    // Block markers contribute no rendered text.
    for (;;) {
      const rest = markdown.slice(contentStart, contentEnd)
      const quote = BLOCKQUOTE_MARKER.exec(rest)
      if (!quote) {
        break
      }
      contentStart += quote[0].length
    }

    const afterQuote = markdown.slice(contentStart, contentEnd)
    const heading = ATX_HEADING.exec(afterQuote)
    if (heading) {
      contentStart += heading[0].length
      const trailing = ATX_TRAILING.exec(markdown.slice(contentStart, contentEnd))
      if (trailing) {
        contentEnd -= trailing[0].length
      }
    } else {
      const list = LIST_MARKER.exec(afterQuote)
      if (list) {
        contentStart += list[0].length
        const task = TASK_MARKER.exec(markdown.slice(contentStart, contentEnd))
        if (task) {
          contentStart += task[0].length
        }
      }
    }

    const content = markdown.slice(contentStart, contentEnd)
    const stripPipes = /^\s*\|/.test(content) && content.lastIndexOf('|') > 0

    scanInline(contentStart, contentEnd, stripPipes)
    emitChar('\n', line.end)
  }

  map.push(markdown.length)
  return { text: chars.join(''), map }
}

const projectionCache = new Map<string, PlainTextProjection>()
const PROJECTION_CACHE_LIMIT = 4

/** Cached projection — resolving and painting comments both need it per keystroke-free render. */
export function getPlainTextProjection(markdown: string): PlainTextProjection {
  const cached = projectionCache.get(markdown)
  if (cached) {
    return cached
  }

  const projection = buildPlainTextProjection(markdown)
  projectionCache.set(markdown, projection)

  if (projectionCache.size > PROJECTION_CACHE_LIMIT) {
    const oldest = projectionCache.keys().next()
    if (!oldest.done) {
      projectionCache.delete(oldest.value)
    }
  }

  return projection
}

/** Translate a markdown source offset into the nearest projection offset. */
export function sourceOffsetToPlain(
  projection: PlainTextProjection,
  sourceOffset: number,
) {
  const { map } = projection
  let low = 0
  let high = projection.text.length

  while (low < high) {
    const middle = (low + high) >> 1
    if (map[middle] < sourceOffset) {
      low = middle + 1
    } else {
      high = middle
    }
  }

  return low
}
