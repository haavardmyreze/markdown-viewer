import { describe, expect, it } from 'vitest'
import { buildPlainTextProjection, sourceOffsetToPlain } from './plainText'

function project(markdown: string) {
  return buildPlainTextProjection(markdown)
}

/** Source text covered by a plain-text range, markers and all. */
function sourceSlice(markdown: string, plain: string, quote: string) {
  const projection = buildPlainTextProjection(markdown)
  const start = projection.text.indexOf(quote)
  expect(start, `"${quote}" not found in ${JSON.stringify(plain)}`).toBeGreaterThanOrEqual(0)
  const end = start + quote.length
  return markdown.slice(projection.map[start], projection.map[end - 1] + 1)
}

describe('buildPlainTextProjection', () => {
  it('maps every projected character back to the source', () => {
    const markdown = '# Title\n\nSome **bold** text.\n'
    const projection = project(markdown)

    expect(projection.map).toHaveLength(projection.text.length + 1)
    for (let index = 1; index < projection.text.length; index += 1) {
      expect(projection.map[index]).toBeGreaterThanOrEqual(projection.map[index - 1])
    }
  })

  it('resolves inline emphasis so a sentence reads as one run of text', () => {
    const markdown = 'This is a *sentence* with a **bold** word in it.'
    expect(project(markdown).text.trim()).toBe(
      'This is a sentence with a bold word in it.',
    )
  })

  it('anchors a span that crosses inline markup back onto the marked-up source', () => {
    const markdown = 'This is a sentence with a **bold** word in it.'
    const plain = project(markdown).text

    expect(sourceSlice(markdown, plain, 'sentence with a bold word')).toBe(
      'sentence with a **bold** word',
    )
  })

  it('keeps link text and drops link targets and images', () => {
    const markdown = 'See the [docs](https://example.com/a) and ![a chart](chart.png) now.'
    expect(project(markdown).text.trim()).toBe('See the docs and  now.')
  })

  it('unwraps inline code but keeps its contents', () => {
    const markdown = 'Run `npm test` first.'
    const plain = project(markdown).text

    expect(plain.trim()).toBe('Run npm test first.')
    expect(sourceSlice(markdown, plain, 'Run npm test first.')).toBe(
      'Run `npm test` first.',
    )
  })

  it('strips heading, list and blockquote markers', () => {
    const markdown = ['## A heading', '', '- one', '- two', '', '> quoted'].join('\n')
    expect(project(markdown).text.split('\n').filter(Boolean)).toEqual([
      'A heading',
      'one',
      'two',
      'quoted',
    ])
  })

  it('keeps fenced code verbatim and drops the fences', () => {
    const markdown = ['```js', 'const x = **1**', '```'].join('\n')
    expect(project(markdown).text.split('\n').filter(Boolean)).toEqual([
      'const x = **1**',
    ])
  })

  it('reads table cells without the pipes or the delimiter row', () => {
    const markdown = ['| Name | Value |', '| --- | --- |', '| foo | bar |'].join('\n')
    const cells = project(markdown)
      .text.split('\n')
      .map((line) => line.trim())
      .filter(Boolean)

    expect(cells).toEqual(['Name   Value', 'foo   bar'])
  })

  it('leaves intraword underscores and standalone asterisks alone', () => {
    const markdown = 'Call snake_case_name when 2 * 3 is needed.'
    expect(project(markdown).text.trim()).toBe(
      'Call snake_case_name when 2 * 3 is needed.',
    )
  })

  it('honours backslash escapes', () => {
    const markdown = 'A literal \\*star\\* stays.'
    expect(project(markdown).text.trim()).toBe('A literal *star* stays.')
  })

  it('decodes entities and strips raw html tags', () => {
    const markdown = 'Tom &amp; Jerry <span class="x">inside</span> out.'
    expect(project(markdown).text.trim()).toBe('Tom & Jerry inside out.')
  })

  it('spans block boundaries in one continuous projection', () => {
    const markdown = 'First paragraph.\n\nSecond paragraph.'
    const plain = project(markdown).text

    expect(plain).toContain('First paragraph.')
    expect(plain.indexOf('Second paragraph.')).toBeGreaterThan(
      plain.indexOf('First paragraph.'),
    )
  })
})

describe('sourceOffsetToPlain', () => {
  it('finds the projected position of a source offset', () => {
    const markdown = '# Title\n\nSome **bold** text.\n'
    const projection = buildPlainTextProjection(markdown)
    const sourceOffset = markdown.indexOf('**bold**')

    const plainOffset = sourceOffsetToPlain(projection, sourceOffset)
    expect(projection.text.slice(plainOffset, plainOffset + 4)).toBe('bold')
  })
})
