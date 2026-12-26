import { useEffect, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist/legacy/build/pdf.mjs'
import {
  extractPdfText,
  openPdfDocument,
  pageSections,
  readPageSizes,
  readPdfSections,
  type PdfPageSize,
  type PdfSection,
} from './pdfDocument'

export type PdfPasswordRequest = {
  incorrect: boolean
  submit: (password: string) => void
}

export type PdfDocumentState = {
  pdf: PDFDocumentProxy | null
  sizes: PdfPageSize[]
  sections: PdfSection[]
  /** Text of the pages read so far; complete once it is as long as `sizes`. */
  pageTexts: string[]
  password: PdfPasswordRequest | null
  error: string
}

const EMPTY: PdfDocumentState = {
  pdf: null,
  sizes: [],
  sections: [],
  pageTexts: [],
  password: null,
  error: '',
}

const PASSWORD_INCORRECT = 2

/**
 * Opens a PDF and frees it again. The document is usable as soon as its page
 * sizes are known; the contents list and the text arrive behind it.
 */
export function usePdfDocument(source: ArrayBuffer): PdfDocumentState {
  const [state, setState] = useState<PdfDocumentState>(EMPTY)

  useEffect(() => {
    let cancelled = false
    const update = (patch: Partial<PdfDocumentState>) => {
      if (!cancelled) {
        setState((current) => ({ ...current, ...patch }))
      }
    }

    setState(EMPTY)
    const task = openPdfDocument(source)

    task.onPassword = (submit: (password: string) => void, reason: number) => {
      update({
        password: {
          incorrect: reason === PASSWORD_INCORRECT,
          submit: (password) => {
            update({ password: null })
            submit(password)
          },
        },
      })
    }

    const load = async () => {
      const pdf = await task.promise
      const sizes = await readPageSizes(pdf)
      update({ pdf, sizes, sections: pageSections(pdf.numPages) })

      const sections = await readPdfSections(pdf)
      update({ sections })

      await extractPdfText(
        pdf,
        (pageTexts) => update({ pageTexts }),
        () => cancelled,
      )
    }

    load().catch((error: unknown) => {
      update({ error: error instanceof Error ? error.message : 'Could not load PDF.' })
    })

    return () => {
      cancelled = true
      // Ends the worker and frees every page, font and image it holds.
      void task.destroy()
    }
  }, [source])

  return state
}
