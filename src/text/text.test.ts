import { describe, expect, it } from 'vitest'
import { decodeText } from './decodeText'
import { foldedMatches, foldText, searchTokens } from './foldText'

const bytes = (...values: number[]) => new Uint8Array(values).buffer

describe('decodeText', () => {
  it('reads UTF-8, UTF-16 and the Windows code page', () => {
    expect(decodeText(new TextEncoder().encode('blåbær €').buffer)).toBe('blåbær €')
    expect(decodeText(bytes(0xef, 0xbb, 0xbf, 0x61))).toBe('a')
    expect(decodeText(bytes(0xff, 0xfe, 0xe5, 0x00))).toBe('å')
    expect(decodeText(bytes(0x62, 0x6c, 0xe5))).toBe('blå')
  })
})

describe('foldText', () => {
  it('maps matches back to the original text', () => {
    const source = 'Se  De\ufb01nisjon'
    const [range] = foldedMatches(foldText(source), 'definisjon')
    expect(source.slice(range.start, range.end)).toBe('De\ufb01nisjon')
  })

  it('finds words in any script', () => {
    expect(searchTokens('Ærlig øl, 数学 a')).toEqual(['ærlig', 'øl', '数学'])
  })
})
