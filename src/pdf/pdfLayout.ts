// Page geometry for the PDF reader. Everything is computed from page sizes, so
// the scroll height is right before a single page has been drawn and only the
// pages near the viewport ever need to exist.

import type { PdfPageSize } from './pdfDocument'

/** Space between pages, in PDF points: it zooms with the pages so ink drawn
 *  over the document stays put at every zoom level. */
export const PAGE_GAP = 14

export type PdfPageBox = {
  pageNumber: number
  top: number
  left: number
  width: number
  height: number
  /** Extra scale that brings this page to the shared width (1 = actual size). */
  scale: number
}

/** Unzoomed geometry; multiply by the zoom for CSS pixels. */
export type PdfLayout = {
  pages: PdfPageBox[]
  width: number
  height: number
}

/**
 * The size most pages share. Covers, fold-outs and stray scans are often a
 * different size from the body, so page 1 says little about the document.
 */
export function referencePageSize(sizes: PdfPageSize[]): PdfPageSize {
  const counts = new Map<string, { size: PdfPageSize; count: number }>()
  let best: { size: PdfPageSize; count: number } | null = null

  for (const size of sizes) {
    const key = `${Math.round(size.width)}x${Math.round(size.height)}`
    const entry = counts.get(key) ?? { size, count: 0 }
    entry.count += 1
    counts.set(key, entry)
    if (!best || entry.count > best.count) {
      best = entry
    }
  }

  return best?.size ?? { width: 612, height: 792 }
}

export function buildPdfLayout(sizes: PdfPageSize[], matchWidths: boolean): PdfLayout {
  const reference = referencePageSize(sizes)
  const scales = sizes.map((size) => (matchWidths ? reference.width / size.width : 1))
  const width = sizes.reduce(
    (widest, size, index) => Math.max(widest, size.width * scales[index]),
    0,
  )

  let top = 0
  const pages = sizes.map((size, index) => {
    const box: PdfPageBox = {
      pageNumber: index + 1,
      top,
      left: (width - size.width * scales[index]) / 2,
      width: size.width * scales[index],
      height: size.height * scales[index],
      scale: scales[index],
    }
    top += box.height + PAGE_GAP
    return box
  })

  return { pages, width, height: Math.max(0, top - PAGE_GAP) }
}

/** Index of the page at (or just above) an unzoomed vertical offset. */
export function pageIndexAt(layout: PdfLayout, offset: number) {
  let low = 0
  let high = layout.pages.length - 1

  while (low < high) {
    const middle = (low + high + 1) >> 1
    if (layout.pages[middle].top <= offset) {
      low = middle
    } else {
      high = middle - 1
    }
  }

  return Math.max(0, low)
}

/** First and last page index touching an unzoomed vertical range. */
export function pageRange(layout: PdfLayout, from: number, to: number): [number, number] {
  let first = pageIndexAt(layout, from)
  const box = layout.pages[first]
  if (box && box.top + box.height < from && first < layout.pages.length - 1) {
    first += 1
  }
  return [first, Math.max(first, pageIndexAt(layout, to))]
}

// Browsers silently fail past their canvas limit (iOS Safari: 16.7M pixels).
export const MAX_CANVAS_PIXELS = 16_000_000

/** Device pixels per CSS pixel for a page, reduced when it would be too big. */
export function rasterRatio(cssWidth: number, cssHeight: number, devicePixelRatio: number) {
  const pixels = cssWidth * cssHeight * devicePixelRatio * devicePixelRatio
  return pixels > MAX_CANVAS_PIXELS
    ? devicePixelRatio * Math.sqrt(MAX_CANVAS_PIXELS / pixels)
    : devicePixelRatio
}

export type PdfFitMode = 'auto' | 'width' | 'height'

export const PDF_ZOOM_MIN = 0.1
export const PDF_ZOOM_MAX = 4

// Past this a line of text gets too long to read comfortably, so a wide window
// gets margins instead of a poster-sized page.
const AUTO_ZOOM_MAX = 1.67

export function clampPdfZoom(zoom: number) {
  return Math.min(PDF_ZOOM_MAX, Math.max(PDF_ZOOM_MIN, zoom))
}

export function computeFitZoom(
  page: PdfPageSize,
  available: PdfPageSize,
  mode: PdfFitMode,
) {
  const byWidth = Math.max(120, available.width) / page.width
  const byHeight = Math.max(120, available.height) / page.height

  if (mode === 'height') {
    return clampPdfZoom(byHeight)
  }
  if (mode === 'width') {
    return clampPdfZoom(byWidth)
  }

  // Slides read best whole; portrait pages read best at a comfortable width.
  const cap = page.width > page.height ? Math.max(byHeight, 0.5) : AUTO_ZOOM_MAX
  return clampPdfZoom(Math.min(byWidth, cap))
}
