import { describe, expect, it } from 'vitest'
import {
  buildPdfLayout,
  MAX_CANVAS_PIXELS,
  PAGE_GAP,
  pageIndexAt,
  pageRange,
  rasterRatio,
  referencePageSize,
} from './pdfLayout'

const cover = { width: 295, height: 369 }
const body = { width: 576, height: 720 }
const sizes = [cover, body, body, { width: 1152, height: 720 }]

describe('buildPdfLayout', () => {
  it('takes the common page size as the reference, not page one', () => {
    expect(referencePageSize(sizes)).toEqual(body)
  })

  it('gives every page the same width when matching widths', () => {
    const { pages, width } = buildPdfLayout(sizes, true)
    expect(width).toBeCloseTo(576)
    for (const page of pages) {
      expect(page.width).toBeCloseTo(576)
      expect(page.left).toBeCloseTo(0)
    }
    expect(pages[0].height).toBeCloseTo((369 * 576) / 295)
  })

  it('centers pages of their own size when not matching widths', () => {
    const { pages, width } = buildPdfLayout(sizes, false)
    expect(width).toBe(1152)
    expect(pages[0]).toMatchObject({ width: 295, left: (1152 - 295) / 2 })
    expect(pages[1].top).toBe(369 + PAGE_GAP)
  })

  it('finds the pages in a range', () => {
    const layout = buildPdfLayout(sizes, false)
    expect(pageIndexAt(layout, -10)).toBe(0)
    expect(pageIndexAt(layout, 1e9)).toBe(3)
    expect(pageRange(layout, 0, 100)).toEqual([0, 0])
    expect(pageRange(layout, 200, 800)).toEqual([0, 1])
    // Starting in the gap below the first page.
    expect(pageRange(layout, 369 + PAGE_GAP / 2, 500)).toEqual([1, 1])
  })

  it('handles a document without pages', () => {
    expect(buildPdfLayout([], true)).toEqual({ pages: [], width: 0, height: 0 })
  })
})

describe('rasterRatio', () => {
  it('never asks for a canvas beyond the pixel limit', () => {
    expect(rasterRatio(800, 1000, 2)).toBe(2)
    const ratio = rasterRatio(4000, 5000, 2)
    expect(4000 * 5000 * ratio * ratio).toBeLessThanOrEqual(MAX_CANVAS_PIXELS * 1.0001)
  })
})
