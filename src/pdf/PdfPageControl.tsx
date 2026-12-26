import { useState } from 'react'

type PdfPageControlProps = {
  page: number
  numPages: number
  onGoToPage: (page: number) => void
}

/** Where you are in the document, and the quickest way to somewhere else. */
export function PdfPageControl({ page, numPages, onGoToPage }: PdfPageControlProps) {
  const [draft, setDraft] = useState<string | null>(null)

  const commit = () => {
    const target = Number.parseInt(draft ?? '', 10)
    setDraft(null)
    if (Number.isFinite(target)) {
      onGoToPage(Math.min(numPages, Math.max(1, target)))
    }
  }

  return (
    <div className="pdf-page-control" role="group" aria-label="Page">
      <button
        type="button"
        aria-label="Previous page"
        disabled={page <= 1}
        onClick={() => onGoToPage(page - 1)}
      >
        ‹
      </button>
      <input
        type="text"
        inputMode="numeric"
        aria-label="Page number"
        style={{ width: `${String(numPages).length + 1}ch` }}
        value={draft ?? String(page)}
        onFocus={(event) => {
          setDraft(String(page))
          event.target.select()
        }}
        onChange={(event) => setDraft(event.target.value)}
        onBlur={() => setDraft(null)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') {
            commit()
            event.currentTarget.blur()
          } else if (event.key === 'Escape') {
            event.currentTarget.blur()
          }
        }}
      />
      <span>/ {numPages}</span>
      <button
        type="button"
        aria-label="Next page"
        disabled={page >= numPages}
        onClick={() => onGoToPage(page + 1)}
      >
        ›
      </button>
    </div>
  )
}
