// The arithmetic behind a sheet that is panned and zoomed inside a viewport.

import { clampPageZoom, stepPageZoom } from '../readerConfig'
import { clampCanvasZoom, nextCanvasWheelZoom, stepCanvasZoom } from './canvasZoom'

export type PanZoomState = {
  panX: number
  panY: number
  zoom: number
}

export function getOffsetWithinAncestor(element: HTMLElement, ancestor: HTMLElement) {
  let x = 0
  let y = 0
  let current: HTMLElement | null = element

  while (current && current !== ancestor) {
    x += current.offsetLeft
    y += current.offsetTop
    current = current.offsetParent as HTMLElement | null
    if (current && !ancestor.contains(current)) {
      break
    }
  }

  return { x, y }
}

export function zoomAtPoint(
  panX: number,
  panY: number,
  zoom: number,
  nextZoom: number,
  clientX: number,
  clientY: number,
  viewportRect: DOMRect,
) {
  const pointX = clientX - viewportRect.left
  const pointY = clientY - viewportRect.top
  const scale = nextZoom / zoom

  return {
    panX: pointX - scale * (pointX - panX),
    panY: pointY - scale * (pointY - panY),
    zoom: nextZoom,
  }
}

/** Centers a point given in the sheet's own, unscaled pixels. */
export function centerPanOnPoint(x: number, y: number, viewport: HTMLElement, zoom: number) {
  return {
    panX: viewport.clientWidth / 2 - x * zoom,
    panY: viewport.clientHeight / 2 - y * zoom,
  }
}

export function centerPanOnElement(
  element: HTMLElement,
  sheet: HTMLElement,
  viewport: HTMLElement,
  zoom: number,
) {
  const offset = getOffsetWithinAncestor(element, sheet)
  const viewportWidth = viewport.clientWidth
  const viewportHeight = viewport.clientHeight

  return {
    panX: viewportWidth / 2 - (offset.x + element.offsetWidth / 2) * zoom,
    panY: viewportHeight / 2 - (offset.y + element.offsetHeight / 2) * zoom,
  }
}

const SMALLEST_FIT = 0.7

export function fitSheetInViewport(
  sheetWidth: number,
  sheetHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  padding = 40,
): PanZoomState {
  if (sheetWidth <= 0 || sheetHeight <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return { panX: 0, panY: 0, zoom: 1 }
  }

  const scaleX = (viewportWidth - padding * 2) / sheetWidth
  const scaleY = (viewportHeight - padding * 2) / sheetHeight
  const whole = Math.min(scaleX, scaleY, 1)
  // Fitting a long sheet whole would make it unreadable. Its width matters
  // more, and what does not fit starts from the first row and column.
  const zoom = clampPageZoom(
    whole >= SMALLEST_FIT ? whole : Math.max(SMALLEST_FIT, Math.min(scaleX, 1)),
  )

  return {
    zoom,
    panX: Math.max(padding, (viewportWidth - sheetWidth * zoom) / 2),
    panY: Math.max(padding, (viewportHeight - sheetHeight * zoom) / 2),
  }
}

export function fitCanvasSheetInViewport(
  sheetWidth: number,
  sheetHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  padding = 40,
  maxZoom = Number.POSITIVE_INFINITY,
): PanZoomState {
  if (sheetWidth <= 0 || sheetHeight <= 0 || viewportWidth <= 0 || viewportHeight <= 0) {
    return { panX: 0, panY: 0, zoom: 1 }
  }

  const scaleX = (viewportWidth - padding * 2) / sheetWidth
  const scaleY = (viewportHeight - padding * 2) / sheetHeight
  const zoom = clampCanvasZoom(Math.min(scaleX, scaleY, maxZoom))

  return {
    zoom,
    panX: (viewportWidth - sheetWidth * zoom) / 2,
    panY: (viewportHeight - sheetHeight * zoom) / 2,
  }
}

/** How a kind of sheet zooms. */
export type ZoomBehavior = {
  step: (zoom: number, direction: 'in' | 'out') => number
  wheel: (zoom: number, deltaY: number) => number
  fit: (sheet: HTMLElement, viewport: HTMLElement) => PanZoomState
  /** Least space above and to the left of the sheet at 100%. */
  margin: number
}

/** In the steps pages use, never too small to read. */
export const PAGE_ZOOM: ZoomBehavior = {
  step: stepPageZoom,
  wheel: (zoom, deltaY) => clampPageZoom(zoom + (deltaY > 0 ? -0.08 : 0.08)),
  fit: (sheet, viewport) =>
    fitSheetInViewport(
      sheet.offsetWidth,
      sheet.offsetHeight,
      viewport.clientWidth,
      viewport.clientHeight,
    ),
  margin: 40,
}

/** Smooth and far-reaching, for pictures. */
export const CANVAS_ZOOM: ZoomBehavior = {
  step: stepCanvasZoom,
  wheel: nextCanvasWheelZoom,
  fit: (sheet, viewport) =>
    fitCanvasSheetInViewport(
      sheet.offsetWidth,
      sheet.offsetHeight,
      viewport.clientWidth,
      viewport.clientHeight,
      40,
      1,
    ),
  margin: Number.NEGATIVE_INFINITY,
}

/**
 * Keep the panned sheet from leaving the viewport entirely. At least `margin`
 * pixels of the sheet stay visible on every edge, so the document can never be
 * flung completely off-screen.
 */
export function clampPan(
  panX: number,
  panY: number,
  zoom: number,
  sheetWidth: number,
  sheetHeight: number,
  viewportWidth: number,
  viewportHeight: number,
  margin = 96,
): { panX: number; panY: number } {
  return {
    panX: clampAxis(panX, sheetWidth * zoom, viewportWidth, margin),
    panY: clampAxis(panY, sheetHeight * zoom, viewportHeight, margin),
  }
}

function clampAxis(pan: number, scaledSize: number, viewportSize: number, margin: number) {
  // Cap the margin so a sheet smaller than the margin still stays reachable.
  const keep = Math.min(margin, scaledSize, viewportSize)
  const min = keep - scaledSize
  const max = viewportSize - keep
  if (min > max) {
    // Sheet fits within the viewport: pin it so it can't drift out.
    return Math.min(Math.max(pan, max), min)
  }
  return Math.min(Math.max(pan, min), max)
}
