import { useEffect, useMemo, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PdfSection } from './pdfDocument'

// CSS width of a rail thumbnail; rendered at 2x so it stays crisp on HiDPI.
export const TOC_THUMB_WIDTH = 58
const RENDER_SCALE = 2

async function renderPageThumbnail(pdf: PDFDocumentProxy, pageNumber: number) {
  const page = await pdf.getPage(pageNumber)
  const baseViewport = page.getViewport({ scale: 1 })
  const viewport = page.getViewport({
    scale: (TOC_THUMB_WIDTH * RENDER_SCALE) / baseViewport.width,
  })

  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.floor(viewport.width))
  canvas.height = Math.max(1, Math.floor(viewport.height))
  const context = canvas.getContext('2d')
  if (!context) {
    return ''
  }

  // Pages with no background of their own should read as paper, not as
  // whatever the rail's backdrop happens to be.
  context.fillStyle = '#ffffff'
  context.fillRect(0, 0, canvas.width, canvas.height)

  await page.render({ canvas, viewport }).promise
  const dataUrl = canvas.toDataURL('image/jpeg', 0.7)
  canvas.width = 0
  canvas.height = 0
  // Refused, harmlessly, while the same page is being drawn in the reader.
  page.cleanup()
  return dataUrl
}

/**
 * Page previews for the TOC rail, keyed by section id. Rendering is deferred
 * until `enabled` (the rail is opened) and runs one page at a time so the
 * thumbnails fill in without competing with the pages being read.
 */
export function usePdfSectionThumbnails(
  pdf: PDFDocumentProxy | null,
  sections: PdfSection[],
  enabled: boolean,
) {
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({})
  // Rasterized pages survive the rail closing and reopening; only a new
  // document invalidates them.
  const renderedPages = useRef(new Map<number, string>())

  const targets = useMemo(
    () =>
      sections.map((section) => ({
        id: section.id,
        pageNumber: section.page,
      })),
    [sections],
  )

  useEffect(() => {
    renderedPages.current = new Map()
    setThumbnails({})
  }, [pdf])

  useEffect(() => {
    if (!pdf || !enabled) {
      return
    }

    let cancelled = false

    const renderAll = async () => {
      for (const target of targets) {
        if (cancelled) {
          return
        }

        try {
          const cached = renderedPages.current.get(target.pageNumber)
          const dataUrl = cached ?? (await renderPageThumbnail(pdf, target.pageNumber))
          if (cancelled || !dataUrl) {
            continue
          }
          renderedPages.current.set(target.pageNumber, dataUrl)
          setThumbnails((current) =>
            current[target.id] === dataUrl ? current : { ...current, [target.id]: dataUrl },
          )
        } catch {
          // A page that will not rasterize just keeps its page number.
        }
      }
    }

    void renderAll()

    return () => {
      cancelled = true
    }
  }, [enabled, pdf, targets])

  return thumbnails
}
