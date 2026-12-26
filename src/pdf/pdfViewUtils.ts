import type { PdfSection } from './pdfDocument'

/** Last contents entry at or before a position in the document. */
export function findActiveSection(sections: PdfSection[], page: number, y: number) {
  let active: PdfSection | null = null

  for (const section of sections) {
    const reached = section.page < page || (section.page === page && section.y <= y)
    if (!reached) {
      continue
    }
    // Outlines are not always in reading order.
    if (
      !active ||
      section.page > active.page ||
      (section.page === active.page && section.y >= active.y)
    ) {
      active = section
    }
  }

  return (active ?? sections[0])?.id ?? ''
}
