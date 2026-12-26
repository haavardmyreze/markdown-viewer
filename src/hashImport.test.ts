import { describe, expect, it } from 'vitest'
import { parseHashImport } from './hashImport'

const hashFor = (payload: unknown) =>
  `#import=${encodeURIComponent(JSON.stringify(payload))}`

describe('parseHashImport', () => {
  it('reads text payloads', () => {
    const file = parseHashImport(
      hashFor({ name: 'note.md', mime: 'text/markdown', text: '# Blåbær' }),
    )
    expect(file?.fileName).toBe('note.md')
    expect(new TextDecoder().decode(file?.data)).toBe('# Blåbær')
  })

  it('reads base64 payloads', () => {
    const file = parseHashImport(
      hashFor({ name: 'report.pdf', mime: 'application/pdf', base64: btoa('%PDF-1.4') }),
    )
    expect(new TextDecoder().decode(file?.data)).toBe('%PDF-1.4')
  })

  it('ignores other fragments and damaged payloads', () => {
    expect(parseHashImport('#a-heading')).toBeNull()
    expect(parseHashImport('#import=%E0%A4%A')).toBeNull()
    expect(parseHashImport(hashFor({ name: 'empty.md' }))).toBeNull()
  })
})
