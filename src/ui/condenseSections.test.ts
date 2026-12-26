import { describe, expect, it } from 'vitest'
import { condensedActiveId, condenseSections } from './condenseSections'

const sections = Array.from({ length: 100 }, (_, index) => ({
  id: `s${index}`,
  level: index % 10 === 0 ? 1 : 2,
}))

describe('condenseSections', () => {
  it('leaves short lists alone', () => {
    expect(condenseSections(sections.slice(0, 5), 5)).toHaveLength(5)
  })

  it('drops the deepest level first', () => {
    const condensed = condenseSections(sections, 20)
    expect(condensed).toHaveLength(10)
    expect(condensedActiveId(sections, condensed, 's37')).toBe('s30')
  })

  it('samples a flat list', () => {
    const flat = sections.map(({ id }) => ({ id, level: 1 }))
    expect(condenseSections(flat, 20)).toHaveLength(20)
  })
})
