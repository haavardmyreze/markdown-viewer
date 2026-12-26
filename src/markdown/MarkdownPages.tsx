// The document itself, as one sheet, cards, or pages.

import { memo, type RefObject, useMemo } from 'react'
import ReactMarkdown from 'react-markdown'
import type { DocumentViewMode } from '../readerConfig'
import type { PageData } from './blocks'
import { markdownCodeComponents } from './CodeBlocks'
import { buildUnitRenderInfos, type UnitRenderInfo } from './headingUnits'
import { markdownRehypePlugins, markdownRemarkPlugins, markdownUrl } from './sanitize'
import type { TocEntry } from './toc'

const MarkdownUnit = memo(function MarkdownUnit({
  content,
  unit,
}: {
  content: string
  unit: UnitRenderInfo
}) {
  // Deterministic per-pass id resolution (safe under StrictMode re-renders).
  unit.resetIds()
  return (
    <ReactMarkdown
      components={{ ...markdownCodeComponents, ...unit.components }}
      rehypePlugins={markdownRehypePlugins}
      remarkPlugins={markdownRemarkPlugins}
      urlTransform={markdownUrl}
    >
      {content}
    </ReactMarkdown>
  )
})

export function MarkdownPages({
  viewMode,
  units,
  toc,
}: {
  viewMode: DocumentViewMode
  /** One per page or card, or one for the whole document. */
  units: PageData[]
  toc: TocEntry[]
}) {
  const infos = useMemo(
    () =>
      buildUnitRenderInfos(
        toc,
        units.map((unit) => unit.content),
      ),
    [toc, units],
  )

  if (viewMode === 'paged') {
    return (
      <section className="page-stack">
        {units.map((page, index) => (
          <article className="paper-page" key={index}>
            <div className="page-running-header">{page.header}</div>
            <div className="page-body">
              <MarkdownUnit content={page.content} unit={infos[index]} />
            </div>
            <div className="page-number">{index + 1}</div>
          </article>
        ))}
      </section>
    )
  }

  if (viewMode === 'cards') {
    return (
      <section className="card-stack">
        {units.map((card, index) => (
          <article className="paper-scroll paper-card" key={index}>
            <MarkdownUnit content={card.content} unit={infos[index]} />
          </article>
        ))}
      </section>
    )
  }

  return (
    <article className="paper-scroll">
      <MarkdownUnit content={units[0].content} unit={infos[0]} />
    </article>
  )
}

/** The whole document on one hidden page, where usePagination measures it. */
export function MeasureHost({
  markdown,
  hostRef,
}: {
  markdown: string
  hostRef: RefObject<HTMLDivElement | null>
}) {
  return (
    <div className="measure-host" ref={hostRef} aria-hidden="true">
      <div className="paper-page measure-page">
        <ReactMarkdown
          components={markdownCodeComponents}
          rehypePlugins={markdownRehypePlugins}
          remarkPlugins={markdownRemarkPlugins}
          urlTransform={markdownUrl}
        >
          {markdown}
        </ReactMarkdown>
      </div>
    </div>
  )
}
