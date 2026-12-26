import { useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { PageSize } from '../readerConfig'
import { computeBlockMeta, type PageData, splitMarkdownBlocks } from './blocks'
import { packBlocksIntoPages, pageContentHeightPx } from './paginate'

const WIDOW_LINES = 4

/** Cuts the document into pages of the chosen paper size. */
export function usePagination(
  markdown: string,
  pageSize: PageSize,
  typeLeading: number,
  enabled: boolean,
) {
  const measureHostRef = useRef<HTMLDivElement | null>(null)
  const [measureTick, setMeasureTick] = useState(0)
  const [pages, setPages] = useState<PageData[]>([{ content: markdown, header: '' }])
  const blocks = useMemo(() => splitMarkdownBlocks(markdown), [markdown])
  const meta = useMemo(() => computeBlockMeta(blocks), [blocks])

  // Layout-aware pagination: measure real element heights off-screen, then
  // pack blocks into pages (pure algorithm in markdown/paginate.ts).
  useLayoutEffect(() => {
    if (!enabled) {
      return
    }

    const host = measureHostRef.current
    const pageEl = host?.querySelector<HTMLElement>('.measure-page')
    if (!pageEl) {
      return
    }

    const children = Array.from(pageEl.children) as HTMLElement[]
    if (children.length === 0) {
      setPages([{ content: markdown, header: meta[0]?.header ?? '' }])
      return
    }

    // Images load after first measure; re-measure when they settle so page
    // breaks account for real image heights.
    const pendingImages = Array.from(
      pageEl.querySelectorAll<HTMLImageElement>('img'),
    ).filter((img) => !img.complete)
    const onImageSettled = () => setMeasureTick((tick) => tick + 1)
    for (const img of pendingImages) {
      img.addEventListener('load', onImageSettled, { once: true })
      img.addEventListener('error', onImageSettled, { once: true })
    }

    const sampleLine = pageEl.querySelector<HTMLElement>('p, li, h2, h3')
    const lineHeightPx = sampleLine
      ? parseFloat(getComputedStyle(sampleLine).lineHeight) || 25
      : 25

    const nextPages = packBlocksIntoPages({
      blocks,
      meta,
      measurements: children.map((element) => ({
        top: element.offsetTop,
        height: element.offsetHeight,
      })),
      contentHeightPx: pageContentHeightPx(pageSize),
      widowThresholdPx: lineHeightPx * WIDOW_LINES,
    })

    setPages(
      nextPages.length > 0
        ? nextPages
        : [{ content: markdown, header: meta[0]?.header ?? '' }],
    )

    return () => {
      for (const img of pendingImages) {
        img.removeEventListener('load', onImageSettled)
        img.removeEventListener('error', onImageSettled)
      }
    }
  }, [blocks, meta, markdown, enabled, pageSize, measureTick, typeLeading])

  return { pages, measureHostRef }
}
