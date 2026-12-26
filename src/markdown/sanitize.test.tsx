import { renderToStaticMarkup } from 'react-dom/server'
import ReactMarkdown from 'react-markdown'
import { describe, expect, it } from 'vitest'
import { markdownRehypePlugins, markdownRemarkPlugins, markdownUrl } from './sanitize'

const render = (markdown: string) =>
  renderToStaticMarkup(
    <ReactMarkdown
      remarkPlugins={markdownRemarkPlugins}
      rehypePlugins={markdownRehypePlugins}
      urlTransform={markdownUrl}
    >
      {markdown}
    </ReactMarkdown>,
  )

describe('markdown HTML', () => {
  it('drops everything that can run', () => {
    const html = render(
      [
        '<script>steal()</script>',
        '<iframe srcdoc="<script>steal()</script>"></iframe>',
        '<img src="x" onerror="steal()">',
        '<a href="javascript:steal()">a</a>',
        '[b](javascript:steal())',
        '<a href="data:text/html,steal()">c</a>',
      ].join('\n\n'),
    )
    expect(html).not.toMatch(/steal|<script|<iframe|onerror/i)
  })

  it('keeps harmless HTML, tables and embedded pictures', () => {
    const html = render(
      '<details><summary>More</summary>x</details>\n\n<kbd>K</kbd>\n\n|a|\n|-|\n|b|\n\n![p](data:image/png;base64,AAAA)',
    )
    for (const part of ['<details>', '<summary>', '<kbd>', '<table>', 'data:image/png']) {
      expect(html).toContain(part)
    }
  })
})
