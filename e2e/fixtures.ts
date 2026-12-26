// Documents for the browser tests, made on the spot.

import { test as base, expect, type Locator, type Page } from '@playwright/test'
import JSZip from 'jszip'
import * as XLSX from 'xlsx'

type File = { name: string; mimeType: string; buffer: Buffer }

export const file = (name: string, content: string | Buffer, mimeType = ''): File => ({
  name,
  mimeType,
  buffer: Buffer.from(content as string),
})

/** A PDF with one line of text on each page, and pages of the given sizes. */
export function pdf(name: string, pages: { width: number; height: number; text: string }[]) {
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${4 + i * 2} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  pages.forEach(({ width, height, text }, index) => {
    const content = `BT /F1 20 Tf 40 ${height - 80} Td (${text}) Tj ET`
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Contents ${5 + index * 2} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
      `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    )
  })

  let body = '%PDF-1.4\n'
  const offsets = objects.map((object, index) => {
    const offset = body.length
    body += `${index + 1} 0 obj\n${object}\nendobj\n`
    return offset
  })
  const table = offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('')
  const xref = body.length
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${table}`
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`
  return file(name, body, 'application/pdf')
}

export function xlsx(name: string, rows: unknown[][]) {
  const book = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Sheet1')
  return file(name, XLSX.write(book, { type: 'buffer', bookType: 'xlsx' }))
}

export async function docx(name: string, paragraphs: string[]) {
  const zip = new JSZip()
  zip.file(
    '[Content_Types].xml',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
  )
  zip.file(
    '_rels/.rels',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
  )
  zip.file(
    'word/document.xml',
    `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>${paragraphs.map((text) => `<w:p><w:r><w:t>${text}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`,
  )
  return file(name, await zip.generateAsync({ type: 'nodebuffer' }))
}

/** A plain picture, drawn by the browser. */
export async function png(page: Page, name: string, width: number, height: number) {
  const base64 = await page.evaluate(
    ([w, h]) => {
      const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h })
      canvas.getContext('2d')!.fillRect(0, 0, w / 2, h / 2)
      return canvas.toDataURL('image/png').split(',')[1]
    },
    [width, height],
  )
  return file(name, Buffer.from(base64, 'base64'), 'image/png')
}

/** The app at its library page. Any uncaught error fails the test. */
export const test = base.extend<{ app: Page; open: (document: File) => Promise<void> }>({
  app: async ({ page }, provide) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (route) => route.abort())
    await page.goto('/')
    await provide(page)
    expect(errors).toEqual([])
  },
  open: async ({ app }, provide) => {
    await provide((document) => app.locator('input[type=file]').setInputFiles(document))
  },
})

/**
 * Presses a button in the top bar, which hides while scrolling down. A plain
 * click() would scroll the page to bring it back.
 */
export const press = (button: Locator) => button.dispatchEvent('click')

export async function home(page: Page) {
  await press(page.locator('.home-link'))
  await expect(page.getByRole('button', { name: 'Import' })).toBeVisible()
}

export async function box(locator: Locator) {
  const bounds = await locator.boundingBox()
  if (!bounds) {
    throw new Error('Not on the page')
  }
  return bounds
}

/** Pan and zoom of the sheet a spreadsheet or picture sits on. */
export async function sheetTransform(page: Page) {
  const transform = await page.locator('.csv-sheet-layer').evaluate((el) => el.style.transform)
  const [panX, panY, zoom] = transform.match(/-?[\d.]+(e-?\d+)?/g)!.map(Number)
  return { panX, panY, zoom }
}

export { expect }
