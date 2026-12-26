// Headings whose ids match the contents, however the document is cut up.

import type { ReactNode } from 'react'
import type { Components } from 'react-markdown'
import { headingId } from '../headings'
import type { TocEntry } from './toc'

export type UnitRenderInfo = {
  components: Components
  resetIds: () => void
}

function getNodeText(node: ReactNode): string {
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }

  if (Array.isArray(node)) {
    return node.map((item) => getNodeText(item)).join('')
  }

  if (node && typeof node === 'object' && 'props' in node) {
    const withProps = node as { props?: { children?: ReactNode } }
    return getNodeText(withProps.props?.children)
  }

  return ''
}

// Heading text as it will appear when rendered: links/images resolved to
// their text, inline markup stripped.
function headingTextFromLine(line: string): string {
  return line
    .replace(/!\[[^\]]*\]\([^)]*\)/g, '')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/[`*_~]/g, '')
    .trim()
    .toLowerCase()
}

// Ordered heading texts (h1–h3) in a markdown fragment, fence-aware.
function extractHeadingTexts(content: string): string[] {
  const texts: string[] = []
  let fenceToken = ''

  for (const line of content.split('\n')) {
    const fenceMatch = /^\s*(```+|~~~+)/.exec(line)
    if (fenceMatch) {
      const token = fenceMatch[1].slice(0, 3)
      if (!fenceToken) {
        fenceToken = token
      } else if (line.trim().startsWith(fenceToken)) {
        fenceToken = ''
      }
      continue
    }
    if (fenceToken) {
      continue
    }

    const match = /^#{1,3}\s+(.+)$/.exec(line.trim())
    if (match) {
      texts.push(headingTextFromLine(match[1]))
    }
  }

  return texts
}

/**
 * Build heading components for one render unit (a page, card, or the whole
 * document). Ids resolve deterministically from the document TOC: each unit
 * knows how many same-text headings precede it, so duplicate headings keep
 * stable, unique ids across re-renders — no shared mutable counter.
 */
function buildUnitHeadingComponents(
  idsByHeadingText: Map<string, string[]>,
  occurrenceOffsets: Map<string, number>,
): UnitRenderInfo {
  let localCounts = new Map<string, number>()

  const resolveId = (children?: ReactNode) => {
    const text = getNodeText(children).trim()
    const key = text.toLowerCase()
    const local = localCounts.get(key) ?? 0
    localCounts.set(key, local + 1)
    const globalIndex = (occurrenceOffsets.get(key) ?? 0) + local
    return idsByHeadingText.get(key)?.[globalIndex] ?? headingId(text)
  }

  const makeHeading =
    (tagName: 'h1' | 'h2' | 'h3') =>
    ({ children }: { children?: ReactNode }) => {
      const id = resolveId(children)
      return tagName === 'h1' ? (
        <h1 id={id}>{children}</h1>
      ) : tagName === 'h2' ? (
        <h2 id={id}>{children}</h2>
      ) : (
        <h3 id={id}>{children}</h3>
      )
    }

  return {
    components: {
      h1: makeHeading('h1'),
      h2: makeHeading('h2'),
      h3: makeHeading('h3'),
    },
    // Called at the start of every render pass of the owning unit so
    // re-renders (including StrictMode double-renders) resolve the same ids.
    resetIds: () => {
      localCounts = new Map()
    },
  }
}

export function buildUnitRenderInfos(
  toc: TocEntry[],
  unitContents: string[],
): UnitRenderInfo[] {
  const idsByHeadingText = new Map<string, string[]>()
  for (const entry of toc) {
    const key = entry.text.trim().toLowerCase()
    const list = idsByHeadingText.get(key) ?? []
    list.push(entry.id)
    idsByHeadingText.set(key, list)
  }

  const runningCounts = new Map<string, number>()

  return unitContents.map((content) => {
    const offsets = new Map(runningCounts)
    for (const text of extractHeadingTexts(content)) {
      runningCounts.set(text, (runningCounts.get(text) ?? 0) + 1)
    }
    return buildUnitHeadingComponents(idsByHeadingText, offsets)
  })
}
