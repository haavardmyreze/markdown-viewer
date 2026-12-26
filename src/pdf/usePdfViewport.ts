import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { loadReadingPosition, saveReadingPosition, currentScrollProgress } from '../readingPosition'
import { stepPageZoom } from '../readerConfig'
import { pageNumberFromSectionId, type PdfPageSize, type PdfTarget } from './pdfDocument'
import {
  buildPdfLayout,
  clampPdfZoom,
  computeFitZoom,
  pageIndexAt,
  pageRange,
  PDF_ZOOM_MAX,
  referencePageSize,
  type PdfFitMode,
} from './pdfLayout'

/** A spot in the document and where on screen it should be. */
type ScrollAnchor = {
  page: number
  fx: number | null
  fy: number
  x: number
  y: number
}

type ZoomState = {
  /** 0 until the page sizes are known. */
  zoom: number
  fit: PdfFitMode | null
}

const RASTER_SETTLE_MS = 160
const SAVE_DELAY_MS = 400
// Room kept clear for the contents rail when fitting to the window.
const FIT_MARGIN_X = 48
const FIT_MARGIN_Y = 24

/**
 * Scroll and zoom for the PDF reader: which pages are near the viewport, the
 * zoom level and its fit modes, and keeping the reader's place through both.
 */
export function usePdfViewport(
  stackRef: RefObject<HTMLElement | null>,
  docKey: string,
  sizes: PdfPageSize[],
  options: { matchWidths: boolean; railOpen: boolean },
) {
  const { matchWidths, railOpen } = options
  const layout = useMemo(() => buildPdfLayout(sizes, matchWidths), [matchWidths, sizes])
  const [{ zoom, fit }, setZoomState] = useState<ZoomState>({ zoom: 0, fit: 'auto' })
  const [rasterZoom, setRasterZoom] = useState(0)
  const [range, setRange] = useState<[number, number]>([0, 0])
  const [current, setCurrent] = useState<PdfTarget>({ page: 1, y: 0 })

  const zoomRef = useRef(zoom)
  const layoutRef = useRef(layout)
  const pendingAnchorRef = useRef<ScrollAnchor | null>(null)
  const saveTimerRef = useRef(0)

  /** Where a page's top edge lands when navigated to, below the top bar. */
  const topInset = useCallback(() => {
    const stack = stackRef.current
    return stack ? Number.parseFloat(getComputedStyle(stack).scrollMarginTop) || 0 : 0
  }, [stackRef])

  const locate = useCallback(
    (x: number, y: number): ScrollAnchor | null => {
      const stack = stackRef.current
      const { pages } = layoutRef.current
      if (!stack || pages.length === 0 || zoomRef.current === 0) {
        return null
      }

      const rect = stack.getBoundingClientRect()
      const offsetY = (y - rect.top) / zoomRef.current
      const box = pages[pageIndexAt(layoutRef.current, offsetY)]
      return {
        page: box.pageNumber,
        fx: ((x - rect.left) / zoomRef.current - box.left) / box.width,
        fy: (offsetY - box.top) / box.height,
        x,
        y,
      }
    },
    [stackRef],
  )

  const fitZoom = useCallback(
    (mode: PdfFitMode) => {
      const stage = stackRef.current?.closest<HTMLElement>('.doc-stage')
      const canvas = stackRef.current?.closest<HTMLElement>('.reader-canvas')
      if (!stage || !canvas || sizes.length === 0) {
        return null
      }

      // Measured from the window rather than the column, which grows with the
      // pages once they are zoomed past it.
      const canvasStyle = getComputedStyle(canvas)
      const windowWidth = document.documentElement.clientWidth
      const width =
        windowWidth -
        Number.parseFloat(canvasStyle.paddingLeft) -
        Number.parseFloat(canvasStyle.paddingRight) -
        Number.parseFloat(getComputedStyle(stage).paddingRight) -
        (windowWidth > 620 ? FIT_MARGIN_X : 0)
      const height = window.innerHeight - topInset() - FIT_MARGIN_Y

      // With mixed sizes shown as they are, fit the page being read.
      const place = locate(windowWidth / 2, window.innerHeight * 0.35)
      const box = place && mode !== 'auto' ? layoutRef.current.pages[place.page - 1] : null
      return computeFitZoom(box ?? referencePageSize(sizes), { width, height }, mode)
    },
    [locate, sizes, stackRef, topInset],
  )

  /** Change zoom, holding one point of the document still on screen. */
  const changeZoom = useCallback(
    (
      next: number | ((zoom: number) => number),
      nextFit: PdfFitMode | null = null,
      point?: { x: number; y: number },
    ) => {
      const from = zoomRef.current
      if (from === 0) {
        return
      }

      const target = clampPdfZoom(typeof next === 'function' ? next(from) : next)
      if (Math.abs(target - from) > 0.0005) {
        // Several wheel events can land before a paint; the first one's anchor
        // is the only one measured against what is on screen.
        pendingAnchorRef.current ??= locate(
          point?.x ?? document.documentElement.clientWidth / 2,
          point?.y ?? window.innerHeight * 0.35,
        )
        setZoomState({ zoom: target, fit: nextFit })
      } else {
        setZoomState({ zoom: from, fit: nextFit })
      }
    },
    [locate],
  )

  const applyFit = useCallback(
    (mode: PdfFitMode) => {
      const next = fitZoom(mode)
      if (next !== null) {
        changeZoom(next, mode)
      }
    },
    [changeZoom, fitZoom],
  )

  const stepZoom = useCallback(
    (direction: 'in' | 'out') => {
      changeZoom((from) => {
        const next = stepPageZoom(from, direction, PDF_ZOOM_MAX)
        // The shared steps stop at 50%, which a large sheet can already be under.
        return direction === 'out' ? Math.min(from, next) : Math.max(from, next)
      })
    },
    [changeZoom],
  )

  const wheelZoom = useCallback(
    (event: WheelEvent) => {
      // Proportional, so a trackpad pinch glides instead of jumping a step per
      // event; capped, so one mouse-wheel notch stays a modest change.
      const delta = Math.max(-50, Math.min(50, event.deltaY))
      changeZoom((from) => from * Math.exp(-delta * 0.005), null, {
        x: event.clientX,
        y: event.clientY,
      })
    },
    [changeZoom],
  )

  const goTo = useCallback(
    (target: PdfTarget) => {
      const stack = stackRef.current
      const box = layoutRef.current.pages[target.page - 1]
      if (!stack || !box) {
        return
      }

      const delta =
        stack.getBoundingClientRect().top +
        (box.top + target.y * box.height) * zoomRef.current -
        topInset()
      window.scrollBy({
        top: delta,
        // Gliding past hundreds of pages would only draw pages nobody reads.
        behavior: Math.abs(delta) > window.innerHeight * 3 ? 'instant' : 'smooth',
      })
    },
    [stackRef, topInset],
  )

  const savePosition = useCallback(() => {
    window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = 0
    const place = locate(0, topInset())
    if (place) {
      saveReadingPosition(docKey, {
        anchorId: `pdf-page-${place.page}`,
        offset: Math.min(1, Math.max(0, place.fy)),
        progress: currentScrollProgress(),
        updatedAt: Date.now(),
      })
    }
  }, [docKey, locate, topInset])

  const measure = useCallback(() => {
    const stack = stackRef.current
    const { pages } = layoutRef.current
    if (!stack || pages.length === 0 || zoomRef.current === 0) {
      return
    }

    const top = stack.getBoundingClientRect().top
    const overscan = window.innerHeight
    const next = pageRange(
      layoutRef.current,
      (-top - overscan) / zoomRef.current,
      (window.innerHeight - top + overscan) / zoomRef.current,
    )
    setRange((previous) =>
      previous[0] === next[0] && previous[1] === next[1] ? previous : next,
    )

    const place = locate(0, window.innerHeight * 0.35)
    if (place) {
      // Coarse on purpose: it only has to tell contents entries apart.
      const y = Math.round(Math.min(1, Math.max(0, place.fy)) * 20) / 20
      setCurrent((previous) =>
        previous.page === place.page && previous.y === y ? previous : { page: place.page, y },
      )
    }
  }, [locate, stackRef])

  // First layout: pick a zoom and return to where the reader left off.
  useLayoutEffect(() => {
    if (sizes.length === 0 || zoomRef.current !== 0) {
      return
    }

    const saved = loadReadingPosition(docKey)
    if (saved) {
      pendingAnchorRef.current = {
        page: Math.min(sizes.length, pageNumberFromSectionId(saved.anchorId) ?? 1),
        fx: null,
        fy: saved.offset ?? 0,
        x: 0,
        y: topInset(),
      }
    }
    const first = fitZoom('auto') ?? 1
    setZoomState({ zoom: first, fit: 'auto' })
    setRasterZoom(first)
  }, [docKey, fitZoom, sizes, topInset])

  // Sizes on screen just changed: put the anchored spot back where it was.
  useLayoutEffect(() => {
    if (zoom === 0) {
      layoutRef.current = layout
      return
    }

    const relaidOut = layoutRef.current !== layout && zoomRef.current !== 0
    const anchor =
      pendingAnchorRef.current ??
      (relaidOut ? locate(document.documentElement.clientWidth / 2, topInset()) : null)

    layoutRef.current = layout
    zoomRef.current = zoom
    pendingAnchorRef.current = null

    const stack = stackRef.current
    const box = anchor ? layout.pages[anchor.page - 1] : null
    if (stack && box && anchor) {
      const rect = stack.getBoundingClientRect()
      window.scrollBy({
        left:
          anchor.fx === null ? 0 : rect.left + (box.left + anchor.fx * box.width) * zoom - anchor.x,
        top: rect.top + (box.top + anchor.fy * box.height) * zoom - anchor.y,
        behavior: 'instant',
      })
    }
    measure()
  }, [layout, locate, measure, stackRef, topInset, zoom])

  useEffect(() => {
    if (zoom === rasterZoom) {
      return
    }
    const timer = window.setTimeout(() => setRasterZoom(zoom), RASTER_SETTLE_MS)
    return () => window.clearTimeout(timer)
  }, [rasterZoom, zoom])

  useEffect(() => {
    if (sizes.length === 0) {
      return
    }

    let frame = 0
    const onScroll = () => {
      if (frame === 0) {
        frame = window.requestAnimationFrame(() => {
          frame = 0
          measure()
        })
      }
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = window.setTimeout(savePosition, SAVE_DELAY_MS)
    }
    const flush = () => {
      if (saveTimerRef.current !== 0) {
        savePosition()
      }
    }

    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('pagehide', flush)
    return () => {
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('pagehide', flush)
      window.cancelAnimationFrame(frame)
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = 0
    }
  }, [measure, savePosition, sizes.length])

  // A fitted page keeps fitting when the room for it changes.
  useEffect(() => {
    const refit = () => {
      if (fit) {
        applyFit(fit)
      }
      measure()
    }

    refit()
    window.addEventListener('resize', refit)
    return () => window.removeEventListener('resize', refit)
  }, [applyFit, fit, measure, railOpen])

  return {
    layout,
    zoom,
    rasterZoom,
    fit,
    range,
    current,
    changeZoom,
    applyFit,
    stepZoom,
    wheelZoom,
    goTo,
  }
}
