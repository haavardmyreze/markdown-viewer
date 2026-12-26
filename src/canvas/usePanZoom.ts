// Pan and zoom for a sheet inside a viewport: wheel, middle button, ctrl and
// wheel at the pointer, and the zoom controls.

import {
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { attachDocumentZoomWheel, isZoomWheelEvent } from '../readerConfig'
import { clampPan, type PanZoomState, zoomAtPoint, type ZoomBehavior } from './panZoom'

const MIDDLE_BUTTON = 1

export function usePanZoom(
  behavior: ZoomBehavior,
  /** While drawing, the ink layer handles the pointer and the wheel. */
  drawModeRef: RefObject<boolean>,
) {
  const rootRef = useRef<HTMLDivElement | null>(null)
  const viewportRef = useRef<HTMLDivElement | null>(null)
  const sheetRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<{ x: number; y: number; panX: number; panY: number } | null>(null)
  const [isPanning, setIsPanning] = useState(false)
  const [viewport, setViewport] = useState<PanZoomState>({ panX: 0, panY: 0, zoom: 1 })

  /** Changes the view, keeping part of the sheet in sight. */
  const move = useCallback((change: (current: PanZoomState) => PanZoomState) => {
    setViewport((current) => {
      const next = change(current)
      const sheet = sheetRef.current
      const element = viewportRef.current
      if (!sheet || !element) {
        return next
      }
      return {
        ...next,
        ...clampPan(
          next.panX,
          next.panY,
          next.zoom,
          sheet.offsetWidth,
          sheet.offsetHeight,
          element.clientWidth,
          element.clientHeight,
        ),
      }
    })
  }, [])

  const panBy = useCallback(
    (deltaX: number, deltaY: number) =>
      move((current) => ({
        ...current,
        panX: current.panX + deltaX,
        panY: current.panY + deltaY,
      })),
    [move],
  )

  /** Zooms so that what is under the point stays there. */
  const zoomAt = useCallback(
    (nextZoom: (zoom: number) => number, clientX?: number, clientY?: number) => {
      const rect = viewportRef.current?.getBoundingClientRect()
      if (!rect) {
        return
      }
      move((current) =>
        zoomAtPoint(
          current.panX,
          current.panY,
          current.zoom,
          nextZoom(current.zoom),
          clientX ?? rect.left + rect.width / 2,
          clientY ?? rect.top + rect.height / 2,
          rect,
        ),
      )
    },
    [move],
  )

  const zoomWithWheel = useCallback(
    (event: WheelEvent) =>
      zoomAt((zoom) => behavior.wheel(zoom, event.deltaY), event.clientX, event.clientY),
    [behavior, zoomAt],
  )

  const stepZoom = useCallback(
    (direction: 'in' | 'out') => zoomAt((zoom) => behavior.step(zoom, direction)),
    [behavior, zoomAt],
  )

  const fit = useCallback(() => {
    if (sheetRef.current && viewportRef.current) {
      setViewport(behavior.fit(sheetRef.current, viewportRef.current))
    }
  }, [behavior])

  const resetZoom = useCallback(() => {
    const sheet = sheetRef.current
    const element = viewportRef.current
    if (!sheet || !element) {
      return
    }
    setViewport({
      zoom: 1,
      panX: Math.max(behavior.margin, (element.clientWidth - sheet.offsetWidth) / 2),
      panY: Math.max(behavior.margin, (element.clientHeight - sheet.offsetHeight) / 2),
    })
  }, [behavior])

  useEffect(() => {
    const root = rootRef.current
    if (!root) {
      return
    }
    return attachDocumentZoomWheel(root, (_direction, event) => zoomWithWheel(event), {
      shouldHandle: () => !drawModeRef.current,
    })
  }, [drawModeRef, zoomWithWheel])

  useEffect(() => {
    const element = viewportRef.current
    if (!element) {
      return
    }
    const onWheel = (event: WheelEvent) => {
      if (!isZoomWheelEvent(event)) {
        event.preventDefault()
        panBy(-event.deltaX, -event.deltaY)
      }
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [panBy])

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (drawModeRef.current || event.button !== MIDDLE_BUTTON) {
      return
    }
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragRef.current = {
      x: event.clientX,
      y: event.clientY,
      panX: viewport.panX,
      panY: viewport.panY,
    }
    setIsPanning(true)
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (drag) {
      move((current) => ({
        ...current,
        panX: drag.panX + (event.clientX - drag.x),
        panY: drag.panY + (event.clientY - drag.y),
      }))
    }
  }

  const endPan = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!dragRef.current) {
      return
    }
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
    dragRef.current = null
    setIsPanning(false)
  }

  /** The same moves for the ink layer, which covers the viewport while drawing. */
  const inkNavigation = useMemo(
    () => ({
      panBy,
      handleWheel: (event: WheelEvent) => {
        event.preventDefault()
        if (isZoomWheelEvent(event)) {
          zoomWithWheel(event)
        } else {
          panBy(-event.deltaX, -event.deltaY)
        }
      },
    }),
    [panBy, zoomWithWheel],
  )

  return {
    rootRef,
    viewportRef,
    sheetRef,
    viewport,
    move,
    stepZoom,
    fit,
    resetZoom,
    inkNavigation,
    viewportProps: {
      ref: viewportRef,
      className: isPanning ? 'csv-viewport csv-viewport-panning' : 'csv-viewport',
      onPointerDown,
      onPointerMove,
      onPointerUp: endPan,
      onPointerCancel: endPan,
    },
    sheetProps: {
      ref: sheetRef,
      className: 'csv-sheet-layer',
      style: {
        transform: `translate(${viewport.panX}px, ${viewport.panY}px) scale(${viewport.zoom})`,
      } as CSSProperties,
    },
  }
}
