import type { CsvDocumentIndex } from './csvDocument'
import type { CsvViewportState } from './csvViewport'

/** Must match `.csv-table-windowed` in App.css. */
export const CSV_ROW_HEIGHT = 38
export const CSV_ROW_NUMBER_WIDTH = 72
const WINDOWED_FROM_CELLS = 5_000
const GROUP = 40
const SAMPLE_ROWS = 400
const CHAR_WIDTH = 9
const CELL_PADDING = 32
const MIN_COLUMN = 64
const MAX_COLUMN = 420

/**
 * Whether a sheet is too large to put on the page whole. Such a sheet gets
 * rows of one height and columns of a set width, so that any part of it can be
 * drawn without the rest.
 */
export function isWindowedCsv(index: CsvDocumentIndex) {
  return index.rowCount * index.colCount > WINDOWED_FROM_CELLS
}

/** Column widths judged from the header and rows sampled across the sheet. */
export function csvColumnWidths(index: CsvDocumentIndex): number[] {
  const step = Math.max(1, Math.floor(index.rowCount / SAMPLE_ROWS))
  const longest = index.headers.map((header) => header.length)
  for (let row = 0; row < index.rowCount; row += step) {
    index.rows[row].forEach((value, col) => {
      longest[col] = Math.max(longest[col], value.length)
    })
  }
  return longest.map((chars) =>
    Math.round(Math.min(MAX_COLUMN, Math.max(MIN_COLUMN, chars * CHAR_WIDTH + CELL_PADDING))),
  )
}

export type RowRange = { start: number; end: number }

/**
 * Rows to draw: those in view and half a screen around them. In steps of whole
 * groups, so that most movements change nothing.
 */
export function visibleCsvRows(
  viewport: CsvViewportState,
  viewportHeight: number,
  bodyTop: number,
  rowCount: number,
): RowRange {
  const rowAt = (screenY: number) =>
    ((screenY - viewport.panY) / viewport.zoom - bodyTop) / CSV_ROW_HEIGHT
  const start = Math.floor(rowAt(-viewportHeight / 2) / GROUP) * GROUP
  const end = Math.ceil(rowAt(viewportHeight * 1.5) / GROUP) * GROUP

  const from = Math.min(Math.max(0, start), Math.max(0, rowCount - 1))
  return { start: from, end: Math.max(from, Math.min(rowCount, end)) }
}
