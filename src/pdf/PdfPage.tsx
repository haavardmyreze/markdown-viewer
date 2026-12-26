import { type CSSProperties, memo, useEffect, useRef, useState } from 'react'
import { RenderingCancelledException, TextLayer } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { DocumentComment } from '../documentComments'
import { resolvePdfDestination, type PdfTarget } from './pdfDocument'
import { rasterRatio, type PdfPageBox } from './pdfLayout'
import {
  applyHighlightsToTextLayer,
  buildPageHighlightRanges,
  readTextLayer,
} from './pdfTextHighlights'

type PdfPageProps = {
  pdf: PDFDocumentProxy
  box: PdfPageBox
  zoom: number
  /** Trails `zoom` so a zoom gesture stretches the page instead of redrawing it. */
  rasterZoom: number
  searchQuery: string
  comments: DocumentComment[]
  activeCommentId: string
  onNavigate: (target: PdfTarget) => void
  /** Fires with the page canvas once rasterized (used for thumbnails). */
  onRendered?: (canvas: HTMLCanvasElement) => void
}

type PageLink = {
  key: string
  style: { left: string; top: string; width: string; height: string }
  url?: string
  dest?: unknown
}

type PdfLinkAnnotation = {
  id: string
  subtype?: string
  rect: number[]
  url?: string
  dest?: unknown
}

/** Give a canvas's memory back now rather than at the next garbage collection. */
function releaseCanvas(canvas: HTMLCanvasElement) {
  canvas.width = 0
  canvas.height = 0
}

/** Pages passed over in a fast scroll are gone before this is up. */
const RENDER_DELAY_MS = 40

const PdfPage = memo(function PdfPage({
  pdf,
  box,
  zoom,
  rasterZoom,
  searchQuery,
  comments,
  activeCommentId,
  onNavigate,
  onRendered,
}: PdfPageProps) {
  const { pageNumber } = box
  const canvasHostRef = useRef<HTMLDivElement | null>(null)
  const textLayerRef = useRef<HTMLDivElement | null>(null)
  const [textReady, setTextReady] = useState(false)
  const [links, setLinks] = useState<PageLink[]>([])
  const [error, setError] = useState('')

  const scale = zoom * box.scale
  const rasterScale = rasterZoom * box.scale

  // Raster. The previous drawing stays up, stretched, until its replacement
  // is finished, so zooming never flashes white.
  useEffect(() => {
    const host = canvasHostRef.current
    if (!host) {
      return
    }

    const canvas = document.createElement('canvas')
    let cancelled = false
    let renderTask: { cancel: () => void; promise: Promise<unknown> } | null = null

    const render = async () => {
      const page = await pdf.getPage(pageNumber)
      if (cancelled) {
        return
      }

      const viewport = page.getViewport({ scale: rasterScale })
      const ratio = rasterRatio(viewport.width, viewport.height, window.devicePixelRatio || 1)
      canvas.className = 'pdf-page-canvas'
      canvas.width = Math.max(1, Math.round(viewport.width * ratio))
      canvas.height = Math.max(1, Math.round(viewport.height * ratio))

      renderTask = page.render({
        canvas,
        viewport,
        transform: [
          canvas.width / viewport.width,
          0,
          0,
          canvas.height / viewport.height,
          0,
          0,
        ],
      })
      await renderTask.promise
      if (cancelled) {
        return
      }

      const previous = [...host.querySelectorAll('canvas')]
      host.replaceChildren(canvas)
      previous.forEach(releaseCanvas)
      setError('')
      onRendered?.(canvas)
    }

    const timer = window.setTimeout(() => {
      render().catch((reason: unknown) => {
        if (!cancelled && !(reason instanceof RenderingCancelledException)) {
          setError(reason instanceof Error ? reason.message : 'Could not render page.')
        }
      })
    }, RENDER_DELAY_MS)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      renderTask?.cancel()
      if (!canvas.isConnected) {
        releaseCanvas(canvas)
      }
    }
  }, [onRendered, pageNumber, pdf, rasterScale])

  // Free the drawing and pdf.js's per-page caches once the page scrolls away.
  useEffect(() => {
    const host = canvasHostRef.current
    return () => {
      host?.querySelectorAll('canvas').forEach(releaseCanvas)
      void pdf.getPage(pageNumber).then(
        (page) => page.cleanup(),
        () => {},
      )
    }
  }, [pageNumber, pdf])

  // Text layer and links. Both are positioned in relative units, so they are
  // built once and follow the zoom through CSS alone.
  useEffect(() => {
    const host = textLayerRef.current
    if (!host) {
      return
    }

    let cancelled = false
    let textLayer: TextLayer | null = null

    const build = async () => {
      const page = await pdf.getPage(pageNumber)
      const viewport = page.getViewport({ scale: 1 })
      const [textContent, annotations] = await Promise.all([
        page.getTextContent(),
        page.getAnnotations({ intent: 'display' }).catch(() => []),
      ])
      if (cancelled) {
        return
      }

      textLayer = new TextLayer({ textContentSource: textContent, container: host, viewport })
      await textLayer.render()
      if (cancelled) {
        return
      }
      setTextReady(true)

      setLinks(
        (annotations as PdfLinkAnnotation[])
          .filter((entry) => entry.subtype === 'Link' && (entry.url || entry.dest))
          .map((entry) => {
            const [x1, y1] = viewport.convertToViewportPoint(entry.rect[0], entry.rect[1])
            const [x2, y2] = viewport.convertToViewportPoint(entry.rect[2], entry.rect[3])
            const percent = (value: number, total: number) => `${(value / total) * 100}%`
            return {
              key: entry.id,
              url: entry.url,
              dest: entry.dest,
              style: {
                left: percent(Math.min(x1, x2), viewport.width),
                top: percent(Math.min(y1, y2), viewport.height),
                width: percent(Math.abs(x2 - x1), viewport.width),
                height: percent(Math.abs(y2 - y1), viewport.height),
              },
            }
          }),
      )
    }

    const timer = window.setTimeout(() => {
      build().catch(() => {
        // The page stays readable without selectable text.
      })
    }, RENDER_DELAY_MS)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
      textLayer?.cancel()
      host.replaceChildren()
      setTextReady(false)
      setLinks([])
    }
  }, [pageNumber, pdf])

  useEffect(() => {
    const host = textLayerRef.current
    if (!host || !textReady) {
      return
    }

    const { text, segments } = readTextLayer(host)
    applyHighlightsToTextLayer(
      host,
      segments,
      buildPageHighlightRanges(pageNumber, text, { searchQuery, comments, activeCommentId }),
    )
  }, [activeCommentId, comments, pageNumber, searchQuery, textReady])

  const openLink = async (dest: unknown) => {
    const target = await resolvePdfDestination(pdf, dest)
    if (target) {
      onNavigate(target)
    }
  }

  return (
    <article
      className="pdf-page"
      id={`pdf-page-${pageNumber}`}
      data-pdf-page={pageNumber}
      aria-label={`Page ${pageNumber}`}
      style={
        {
          top: box.top * zoom,
          left: box.left * zoom,
          width: box.width * zoom,
          height: box.height * zoom,
          // pdf.js positions text with calc() over these.
          '--total-scale-factor': scale,
          '--scale-round-x': '1px',
          '--scale-round-y': '1px',
        } as CSSProperties
      }
    >
      <div className="pdf-page-raster" ref={canvasHostRef} />
      <div className="pdf-text-layer" ref={textLayerRef} data-ready={textReady || undefined} />
      {links.map((link) =>
        link.url ? (
          <a
            key={link.key}
            className="pdf-link"
            style={link.style}
            href={link.url}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={link.url}
          />
        ) : (
          <button
            key={link.key}
            type="button"
            className="pdf-link"
            style={link.style}
            aria-label="Go to linked page"
            onClick={() => void openLink(link.dest)}
          />
        ),
      )}
      {error ? <p className="pdf-page-error">{error}</p> : null}
    </article>
  )
})

export default PdfPage
