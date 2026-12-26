import { memo, useMemo } from 'react'
import type { DocumentComment } from '../documentComments'
import { isCsvCommentAnchor } from '../documents/commentAnchorUtils'
import type { CsvDocumentIndex } from './csvDocument'
import { CSV_ROW_HEIGHT, CSV_ROW_NUMBER_WIDTH } from './csvRows'
import { cellMatcher } from './csvSearch'
import { shouldWrapCsvCell } from './csvViewConfig'

type CsvTableProps = {
  index: CsvDocumentIndex
  /** Set for sheets drawn a part at a time. */
  columnWidths: number[] | null
  start: number
  end: number
  wrapText: boolean
  query: string
  activeCellId: string
  comments: DocumentComment[]
  activeCommentId: string
}

/** Memoized: moving and zooming the sheet must not touch its cells. */
export const CsvTable = memo(function CsvTable({
  index,
  columnWidths,
  start,
  end,
  wrapText,
  query,
  activeCellId,
  comments,
  activeCommentId,
}: CsvTableProps) {
  const matches = useMemo(() => cellMatcher(query), [query])
  const commentByCell = useMemo(() => {
    const byCell = new Map<string, string>()
    for (const { anchor, id } of comments) {
      if (isCsvCommentAnchor(anchor)) {
        const cellId = `csv-cell-${anchor.row}-${anchor.col}`
        if (id === activeCommentId || !byCell.has(cellId)) {
          byCell.set(cellId, id)
        }
      }
    }
    return byCell
  }, [comments, activeCommentId])

  const wrapped = wrapText && !columnWidths
  const spacer = (rows: number) =>
    rows > 0 ? (
      <tr aria-hidden="true" style={{ height: rows * CSV_ROW_HEIGHT }}>
        <td colSpan={index.colCount + 1} />
      </tr>
    ) : null

  return (
    <table
      className={[
        'csv-table',
        wrapped ? 'csv-table-wrap' : '',
        columnWidths ? 'csv-table-windowed' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      style={
        columnWidths
          ? { width: columnWidths.reduce((sum, width) => sum + width, CSV_ROW_NUMBER_WIDTH) }
          : undefined
      }
      aria-rowcount={index.rowCount}
    >
      {columnWidths ? (
        <colgroup>
          <col style={{ width: CSV_ROW_NUMBER_WIDTH }} />
          {columnWidths.map((width, col) => (
            <col key={col} style={{ width }} />
          ))}
        </colgroup>
      ) : null}
      <thead>
        <tr>
          <th className="csv-row-number-header" scope="col">
            #
          </th>
          {index.headers.map((header, col) => (
            <th key={col} scope="col">
              {header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {spacer(start)}
        {index.rows.slice(start, end).map((row, offset) => {
          const rowIndex = start + offset
          return (
            <tr key={rowIndex} id={`csv-row-${rowIndex}`}>
              <th className="csv-row-number" scope="row">
                {rowIndex + 1}
              </th>
              {row.map((value, colIndex) => {
                const cellId = `csv-cell-${rowIndex}-${colIndex}`
                const commentId = commentByCell.get(cellId)
                const className = [
                  matches(value) ? 'csv-cell-hit' : '',
                  activeCellId === cellId ? 'csv-cell-active' : '',
                  commentId ? 'csv-comment-hit' : '',
                  commentId && commentId === activeCommentId ? 'csv-comment-hit-active' : '',
                  shouldWrapCsvCell(value, wrapped) ? 'csv-cell-wrap' : '',
                ]
                  .filter(Boolean)
                  .join(' ')

                return (
                  <td
                    key={colIndex}
                    id={cellId}
                    data-csv-row={rowIndex}
                    data-csv-col={colIndex}
                    data-comment-id={commentId}
                    className={className || undefined}
                    title={columnWidths && value.length > 40 ? value : undefined}
                  >
                    {value || '\u00a0'}
                  </td>
                )
              })}
            </tr>
          )
        })}
        {spacer(index.rowCount - end)}
      </tbody>
    </table>
  )
})
