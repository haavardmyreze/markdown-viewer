import { describe, expect, it } from 'vitest'
import { buildCsvDocumentIndex } from './csvDocument'
import { CSV_ROW_HEIGHT, csvColumnWidths, isWindowedCsv, visibleCsvRows } from './csvRows'
import { fitSheetInViewport } from '../canvas/panZoom'

describe('large sheets', () => {
  it('reads far more rows than fit in one function call', () => {
    const index = buildCsvDocumentIndex('a,b\n' + '1,2\n'.repeat(200_000))
    expect(index.colCount).toBe(2)
    expect(isWindowedCsv(index)).toBe(true)
    expect(csvColumnWidths(index)).toHaveLength(2)
  })

  it('draws the rows in view and some around them', () => {
    const at = (row: number, zoom = 1) =>
      visibleCsvRows({ panX: 0, panY: -(row * CSV_ROW_HEIGHT + 100) * zoom, zoom }, 900, 100, 100_000)

    for (const [row, zoom] of [[0, 1], [5000, 1], [5000, 0.5], [99_990, 2]]) {
      const { start, end } = at(row, zoom)
      expect(start).toBeLessThanOrEqual(row)
      expect(end).toBeGreaterThanOrEqual(Math.min(100_000, row + 900 / zoom / CSV_ROW_HEIGHT))
      expect(end - start).toBeLessThan(250)
    }
    expect(at(5000)).toEqual(at(5001))
  })

  it('opens at the first row, at a readable size', () => {
    const { zoom, panX, panY } = fitSheetInViewport(1200, 3_800_000, 1440, 900)
    expect(zoom).toBe(1)
    expect(panX).toBeGreaterThan(0)
    expect(panY).toBeGreaterThan(0)
  })
})
