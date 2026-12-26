import { describe, expect, it } from 'vitest'
import { detectFormat } from './detectFormat'

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer

describe('detectFormat', () => {
  it('goes by the file name first', () => {
    expect(detectFormat('report.pdf', bytes(''), 'application/octet-stream')).toBe('pdf')
    expect(detectFormat('app.py', bytes('%PDF-'))).toBe('code')
    expect(detectFormat('notes.md', bytes(''), 'text/html')).toBe('markdown')
  })

  it('uses the content type when the name says nothing', () => {
    expect(detectFormat('download', bytes(''), 'application/pdf')).toBe('pdf')
    expect(detectFormat('export', bytes('{}'), 'application/json; charset=utf-8')).toBe('code')
  })

  it('looks at the bytes when neither helps', () => {
    expect(detectFormat('download', bytes('%PDF-1.7'), 'application/octet-stream')).toBe('pdf')
    expect(detectFormat('x', bytes('PK....word/document.xml...'))).toBe('docx')
    expect(detectFormat('x', bytes('PK....xl/workbook.xml...'), 'application/zip')).toBe('excel')
  })

  it('falls back to Markdown', () => {
    expect(detectFormat('README', bytes('# Hello'), 'text/plain')).toBe('markdown')
    expect(detectFormat('README', new ArrayBuffer(0))).toBe('markdown')
  })
})
