import {
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import type { DocumentComment } from '../documentComments'
import { decodeFragment } from '../headings'
import type { PageSize } from '../readerConfig'
import {
  currentScrollProgress,
  loadReadingPosition,
  saveReadingPosition,
} from '../readingPosition'
import type { Theme } from '../theme'
import type { PageData } from './blocks'
import { captureAnchorFromViewport, getHeadingElement } from './flashHighlight'
import type { TocEntry } from './toc'

/** Whatever moves the text when it changes. */
type Layout = {
  units: PageData[]
  pageSize: PageSize
  pageZoom: number
  typeLeading: number
  comments: DocumentComment[]
  theme: Theme
}

/**
 * Knows which section is being read. Keeps the reader there when the layout
 * changes and between visits.
 */
export function useReadingPlace({
  docKey,
  markdown,
  toc,
  docColRef,
  drawModeRef,
  layout,
}: {
  docKey: string
  markdown: string
  toc: TocEntry[]
  docColRef: RefObject<HTMLElement | null>
  drawModeRef: RefObject<boolean>
  layout: Layout
}) {
  const { units, pageSize, pageZoom, typeLeading, comments, theme } = layout
  const [activeHeadingId, setActiveHeadingId] = useState('')
  const pendingScrollAnchorRef = useRef<string | null>(null)
  const positionReadyRef = useRef(false)

  const hasTopLevelChapters = useMemo(() => toc.some((entry) => entry.level === 1), [toc])
  const activeChapterId = useMemo(() => {
    const activeEntry = toc.find((entry) => entry.id === activeHeadingId)
    if (!activeEntry) {
      if (hasTopLevelChapters) {
        return toc.find((entry) => entry.level === 1)?.id ?? ''
      }
      return toc.find((entry) => entry.level === 2)?.id ?? ''
    }
    if (activeEntry.level === 1) {
      return activeEntry.id
    }
    if (!hasTopLevelChapters && activeEntry.level === 3) {
      return activeEntry.sectionId
    }
    return activeEntry.chapterId
  }, [toc, activeHeadingId, hasTopLevelChapters])
  const activeSectionId = useMemo(() => {
    const activeEntry = toc.find((entry) => entry.id === activeHeadingId)
    if (!activeEntry) {
      return ''
    }
    return activeEntry.level === 3 ? activeEntry.sectionId : activeEntry.id
  }, [toc, activeHeadingId])

  // A new document starts at the top. This and the next one are layout effects
  // so that the scroll below already knows where to go.
  useLayoutEffect(() => {
    setActiveHeadingId('')
    pendingScrollAnchorRef.current = null
  }, [markdown])

  // Restore the last reading position (deep-link hashes win).
  useLayoutEffect(() => {
    positionReadyRef.current = false
    const saved = window.location.hash ? null : loadReadingPosition(docKey)
    if (saved?.anchorId) {
      pendingScrollAnchorRef.current = saved.anchorId
    }
    const timer = window.setTimeout(() => {
      positionReadyRef.current = true
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [docKey])

  // Remember where the reader is, per document.
  useEffect(() => {
    if (!positionReadyRef.current || !activeHeadingId) {
      return
    }
    saveReadingPosition(docKey, {
      anchorId: activeHeadingId,
      progress: currentScrollProgress(),
      updatedAt: Date.now(),
    })
  }, [activeHeadingId, docKey])

  /** Call before a change that reflows the text. */
  const captureScrollAnchor = useCallback(() => {
    const scope = docColRef.current
    const headingIds = toc.map((item) => item.id)
    const anchorId = captureAnchorFromViewport(scope, headingIds)
    if (anchorId) {
      pendingScrollAnchorRef.current = anchorId
    }
  }, [docColRef, toc])

  // After layout reflows from a view-mode or page-size change, restore scroll
  // position by anchoring to the same heading — not a raw scroll offset.
  // Scoped to .doc-col so we never hit duplicate ids in the hidden measure host.
  useLayoutEffect(() => {
    const anchorId = pendingScrollAnchorRef.current
    if (!anchorId) {
      return
    }

    const scope = docColRef.current
    if (!scope) {
      return
    }

    let cancelled = false

    const restore = () => {
      if (cancelled) {
        return
      }

      const target = getHeadingElement(anchorId, scope)
      if (!target) {
        return
      }

      target.scrollIntoView({ behavior: 'auto', block: 'start' })
      setActiveHeadingId(anchorId)
      pendingScrollAnchorRef.current = null
    }

    requestAnimationFrame(() => {
      requestAnimationFrame(restore)
    })

    return () => {
      cancelled = true
    }
  }, [docColRef, units, pageSize, pageZoom, typeLeading, comments, theme])

  // Scroll-spy: activate the heading occupying the reading zone (~35% down).
  useEffect(() => {
    if (toc.length === 0) {
      setActiveHeadingId('')
      return
    }

    const scope = docColRef.current
    const headingIds = toc.map((item) => item.id)

    const onScroll = () => {
      if (drawModeRef.current) {
        return
      }

      const activationLine = Math.max(160, window.innerHeight * 0.35)
      let activeId = ''

      for (const id of headingIds) {
        const element = getHeadingElement(id, scope)
        if (!element) {
          continue
        }

        if (element.getBoundingClientRect().top - activationLine <= 0) {
          activeId = id
        } else {
          break
        }
      }

      const scrollEl = document.scrollingElement ?? document.documentElement
      const atBottom =
        scrollEl.scrollHeight - (window.scrollY + window.innerHeight) < 4
      if (atBottom) {
        activeId = headingIds[headingIds.length - 1]
      }

      if (!activeId) {
        activeId = headingIds[0]
      }

      setActiveHeadingId((current) => (current === activeId ? current : activeId))
    }

    const raf = window.requestAnimationFrame(onScroll)
    window.addEventListener('scroll', onScroll, { passive: true })
    window.addEventListener('resize', onScroll)
    return () => {
      window.cancelAnimationFrame(raf)
      window.removeEventListener('scroll', onScroll)
      window.removeEventListener('resize', onScroll)
    }
  }, [docColRef, drawModeRef, toc, units, pageZoom, comments])

  useEffect(() => {
    const updateFromHash = () => {
      const hash = decodeFragment(window.location.hash.replace('#', ''))
      if (!hash) {
        return
      }
      setActiveHeadingId(hash)
    }

    updateFromHash()
    window.addEventListener('hashchange', updateFromHash)
    return () => window.removeEventListener('hashchange', updateFromHash)
  }, [])

  const navigateToSection = useCallback(
    (id: string) => {
      const scope = docColRef.current
      let target = getHeadingElement(id, scope)

      if (!target) {
        const entry = toc.find((item) => item.id === id)
        if (entry && scope) {
          const headings = Array.from(
            scope.querySelectorAll<HTMLElement>('h1[id], h2[id], h3[id]'),
          )
          target =
            headings.find(
              (heading) => heading.textContent?.trim().toLowerCase() === entry.text.toLowerCase(),
            ) ?? null
        }
      }

      if (target) {
        target.scrollIntoView({ behavior: 'smooth', block: 'start' })
        const resolvedId = target.id || id
        window.history.replaceState(null, '', `#${encodeURIComponent(resolvedId)}`)
        setActiveHeadingId(resolvedId)
      } else {
        window.history.replaceState(null, '', `#${encodeURIComponent(id)}`)
        setActiveHeadingId(id)
      }
    },
    [docColRef, toc],
  )

  return {
    activeId: activeSectionId || activeChapterId,
    capture: captureScrollAnchor,
    navigateToSection,
  }
}
