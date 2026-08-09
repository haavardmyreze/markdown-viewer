import { describe, expect, it } from 'vitest'
import { collapseWhitespace, findTextMatch, normalizeForMatch } from './textMatch'

describe('normalizeForMatch', () => {
  it('collapses whitespace runs and trims the ends', () => {
    expect(collapseWhitespace('  a\n  b \t c  ')).toBe('a b c')
  })

  it('maps normalized characters back to their original offsets', () => {
    const source = '  hello\n   world  '
    const normalized = normalizeForMatch(source)

    expect(normalized.text).toBe('hello world')
    expect(source[normalized.map[0]]).toBe('h')
    expect(source.slice(normalized.map[6], normalized.map[6] + 5)).toBe('world')
  })
})

describe('findTextMatch', () => {
  it('matches across a line break in the haystack', () => {
    const haystack = 'The quick brown\nfox jumps over the lazy dog.'
    const match = findTextMatch(haystack, 'quick brown fox jumps')

    expect(match).not.toBeNull()
    expect(haystack.slice(match!.start, match!.end)).toBe('quick brown\nfox jumps')
  })

  it('picks the occurrence the prefix points at', () => {
    const haystack = 'alpha target omega. beta target omega. gamma target omega.'
    const match = findTextMatch(haystack, 'target', { prefix: 'beta' })

    expect(match).not.toBeNull()
    expect(match!.start).toBe(haystack.indexOf('beta target') + 'beta '.length)
  })

  it('picks the occurrence the suffix points at', () => {
    const haystack = 'target one. target two. target three.'
    const match = findTextMatch(haystack, 'target', { suffix: 'three.' })

    expect(match).not.toBeNull()
    expect(match!.start).toBe(haystack.lastIndexOf('target'))
  })

  it('falls back to the position hint when there is no context', () => {
    const haystack = `${'filler '.repeat(50)}target${' filler'.repeat(50)}target`
    const match = findTextMatch(haystack, 'target', { hint: 1 })

    expect(match!.start).toBe(haystack.lastIndexOf('target'))
  })

  it('prefers a candidate inside the expected range', () => {
    const haystack = 'target early. some middle text. target late.'
    const late = haystack.lastIndexOf('target')
    const match = findTextMatch(haystack, 'target', {
      preferRange: { start: late - 5, end: haystack.length },
    })

    expect(match!.start).toBe(late)
  })

  it('recovers when punctuation differs between the two sides', () => {
    const haystack = 'The report — final draft — is ready.'
    const match = findTextMatch(haystack, 'report - final draft - is')

    expect(match).not.toBeNull()
    expect(haystack.slice(match!.start, match!.end)).toContain('final draft')
  })

  it('returns null when the quote is absent', () => {
    expect(findTextMatch('nothing to see here', 'a completely different phrase')).toBeNull()
  })

  it('returns null for an empty needle', () => {
    expect(findTextMatch('some text', '   ')).toBeNull()
  })
})
