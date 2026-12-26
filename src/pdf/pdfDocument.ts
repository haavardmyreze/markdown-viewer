import './pdfjs'
import {
  getDocument,
  type PDFDocumentLoadingTask,
  type PDFDocumentProxy,
} from 'pdfjs-dist/legacy/build/pdf.mjs'
import { headingId } from '../headings'
import type { SectionRef } from '../headings'
import { PDF_ASSET_BASE } from './pdfjs'

export type PdfPageSize = {
  width: number
  height: number
}

/** A contents entry with the place in the document it points at. */
export type PdfSection = SectionRef & {
  page: number
  /** 0–1 distance from the top of the page. */
  y: number
}

export type PdfTarget = {
  page: number
  y: number
}

type OutlineItem = {
  title: string
  dest?: unknown
  items?: OutlineItem[]
}

const SIZE_BATCH = 64

export function openPdfDocument(source: ArrayBuffer): PDFDocumentLoadingTask {
  return getDocument({
    // pdf.js transfers the buffer to its worker, which would detach the copy
    // the app still holds for recents and reopening.
    data: source.slice(0),
    cMapUrl: `${PDF_ASSET_BASE}cmaps/`,
    cMapPacked: true,
    standardFontDataUrl: `${PDF_ASSET_BASE}standard_fonts/`,
    wasmUrl: `${PDF_ASSET_BASE}wasm/`,
    iccUrl: `${PDF_ASSET_BASE}iccs/`,
  })
}

/** Every page's own size, in PDF points and with page rotation applied. */
export async function readPageSizes(pdf: PDFDocumentProxy): Promise<PdfPageSize[]> {
  const sizes: PdfPageSize[] = []

  for (let first = 1; first <= pdf.numPages; first += SIZE_BATCH) {
    const count = Math.min(SIZE_BATCH, pdf.numPages - first + 1)
    const batch = await Promise.all(
      Array.from({ length: count }, async (_, offset) => {
        try {
          const page = await pdf.getPage(first + offset)
          const { width, height } = page.getViewport({ scale: 1 })
          return width > 0 && height > 0 ? { width, height } : null
        } catch {
          // One damaged page must not stop the rest of the document opening.
          return null
        }
      }),
    )
    for (const size of batch) {
      sizes.push(size ?? sizes[sizes.length - 1] ?? { width: 612, height: 792 })
    }
  }

  return sizes
}

/** Where a PDF destination lands, or null when it does not resolve. */
export async function resolvePdfDestination(
  pdf: PDFDocumentProxy,
  dest: unknown,
): Promise<PdfTarget | null> {
  try {
    const explicit = typeof dest === 'string' ? await pdf.getDestination(dest) : dest
    if (!Array.isArray(explicit) || explicit[0] === null || explicit[0] === undefined) {
      return null
    }

    const pageIndex =
      typeof explicit[0] === 'number' ? explicit[0] : await pdf.getPageIndex(explicit[0])
    if (pageIndex < 0 || pageIndex >= pdf.numPages) {
      return null
    }

    const kind = (explicit[1] as { name?: string } | undefined)?.name
    const top =
      kind === 'XYZ' ? explicit[3] : kind === 'FitH' || kind === 'FitBH' ? explicit[2] : null

    let y = 0
    if (typeof top === 'number') {
      const viewport = (await pdf.getPage(pageIndex + 1)).getViewport({ scale: 1 })
      const [, viewportY] = viewport.convertToViewportPoint(0, top)
      y = Math.min(1, Math.max(0, viewportY / viewport.height))
    }

    return { page: pageIndex + 1, y }
  } catch {
    return null
  }
}

type ResolvedOutlineItem = {
  title: string
  target: PdfTarget | null
  children: ResolvedOutlineItem[]
}

function resolveOutline(
  items: OutlineItem[],
  resolve: (dest: unknown) => Promise<PdfTarget | null>,
): Promise<ResolvedOutlineItem[]> {
  return Promise.all(
    items.map(async (item) => {
      const [target, children] = await Promise.all([
        item.dest ? resolve(item.dest) : null,
        resolveOutline(item.items ?? [], resolve),
      ])
      return { title: item.title?.trim() ?? '', target, children }
    }),
  )
}

function firstTarget(item: ResolvedOutlineItem): PdfTarget | null {
  if (item.target) {
    return item.target
  }
  for (const child of item.children) {
    const target = firstTarget(child)
    if (target) {
      return target
    }
  }
  return null
}

/** Outline tree → flat contents list, each entry keeping its own target. */
export async function flattenPdfOutline(
  items: OutlineItem[],
  resolve: (dest: unknown) => Promise<PdfTarget | null>,
): Promise<PdfSection[]> {
  const sections: PdfSection[] = []

  const visit = (nodes: ResolvedOutlineItem[], level: number) => {
    for (const node of nodes) {
      // A grouping entry often has no destination of its own; it opens where
      // its first child does. One that leads nowhere is left out.
      const target = firstTarget(node)
      if (!target) {
        continue
      }

      const text = node.title || `Section ${sections.length + 1}`
      sections.push({
        id: `pdf-outline-${headingId(text)}-${sections.length}@p${target.page}`,
        text,
        level,
        ...target,
      })
      visit(node.children, Math.min(level + 1, 3))
    }
  }

  visit(await resolveOutline(items, resolve), 1)
  return sections
}

export function pageSections(numPages: number): PdfSection[] {
  return Array.from({ length: numPages }, (_, index) => ({
    id: `pdf-page-${index + 1}`,
    text: `Page ${index + 1}`,
    level: 1,
    page: index + 1,
    y: 0,
  }))
}

export async function readPdfSections(pdf: PDFDocumentProxy): Promise<PdfSection[]> {
  try {
    const outline = await pdf.getOutline()
    if (outline?.length) {
      const sections = await flattenPdfOutline(outline as OutlineItem[], (dest) =>
        resolvePdfDestination(pdf, dest),
      )
      if (sections.length > 0) {
        return sections
      }
    }
  } catch {
    // An unreadable outline falls back to a plain page list.
  }

  return pageSections(pdf.numPages)
}

export function pageNumberFromSectionId(sectionId: string) {
  const match = /(?:@p|^pdf-page-)(\d+)$/.exec(sectionId)
  return match ? Number(match[1]) : null
}

type TextItemLike = { str?: string; hasEOL?: boolean }

/**
 * pdf.js splits words into runs wherever kerning changes, and emits the real
 * spaces as items of their own — so runs join directly and only line ends
 * need a separator.
 */
export function joinTextItems(items: TextItemLike[]) {
  let text = ''
  for (const item of items) {
    text += item.str ?? ''
    if (item.hasEOL) {
      text += '\n'
    }
  }
  return text.replace(/\s+/g, ' ').trim()
}

/**
 * Extract every page's text in the background, reporting in batches so search
 * works on what is ready without a re-render per page.
 */
export async function extractPdfText(
  pdf: PDFDocumentProxy,
  onProgress: (pageTexts: string[]) => void,
  isCancelled: () => boolean,
) {
  const pageTexts: string[] = []
  let lastReport = performance.now()

  for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
    if (isCancelled()) {
      return
    }

    try {
      const page = await pdf.getPage(pageNumber)
      const content = await page.getTextContent()
      pageTexts.push(joinTextItems(content.items as TextItemLike[]))
    } catch {
      pageTexts.push('')
    }

    if (performance.now() - lastReport > 500) {
      if (isCancelled()) {
        return
      }
      onProgress([...pageTexts])
      lastReport = performance.now()
      // Let input and painting in between batches.
      await new Promise((resolve) => window.setTimeout(resolve, 0))
    }
  }

  if (!isCancelled()) {
    onProgress(pageTexts)
  }
}
