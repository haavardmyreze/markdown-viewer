import { type RefObject, useCallback, useEffect, useState } from 'react'
import type { PageData } from './blocks'
import { applyFindHighlights, type FindHighlights } from './findHighlights'
import { flashHighlightInDocument } from './flashHighlight'

/** Marks every match of the query, and steps through them. */
export function useFindInDocument(
  docColRef: RefObject<HTMLElement | null>,
  open: boolean,
  query: string,
  units: PageData[],
) {
  const [marks, setMarks] = useState<HTMLElement[]>([])
  const [index, setIndex] = useState(0)
  const count = marks.length

  // Persistent find: highlight every match while the panel has a query.
  useEffect(() => {
    if (!open || !query) {
      setMarks([])
      setIndex(0)
      return
    }

    const scope = docColRef.current
    if (!scope) {
      return
    }

    let controller: FindHighlights | null = null
    const timer = window.setTimeout(() => {
      controller = applyFindHighlights(scope, query)
      setMarks(controller.marks)
      setIndex(0)
    }, 220)

    return () => {
      window.clearTimeout(timer)
      controller?.clear()
    }
  }, [docColRef, open, query, units])

  // Track the current match: accent it and bring it into view.
  useEffect(() => {
    marks.forEach((mark, at) => {
      mark.classList.toggle('find-current', at === index)
    })
    marks[index]?.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [index, marks])

  const step = useCallback(
    (direction: 1 | -1) =>
      setIndex((current) => (count === 0 ? 0 : (current + direction + count) % count)),
    [count],
  )

  return { count, index, onStep: step }
}

/** Lights up the words of a search result for a few seconds. */
export function useSearchFlash(docColRef: RefObject<HTMLElement | null>, units: PageData[]) {
  const [flash, setFlash] = useState<{
    query: string
    sectionId: string
    scroll: boolean
  } | null>(null)

  useEffect(() => {
    if (!flash) {
      return
    }

    const scope = docColRef.current
    if (!scope) {
      return
    }

    let cleanup = () => {}
    const startDelay = window.setTimeout(() => {
      cleanup = flashHighlightInDocument(
        scope,
        flash.query,
        flash.sectionId,
        flash.scroll,
      )
    }, 260)

    const timer = window.setTimeout(() => {
      cleanup()
    }, 3860)

    return () => {
      window.clearTimeout(startDelay)
      window.clearTimeout(timer)
      cleanup()
    }
  }, [docColRef, flash, units])

  return setFlash
}
