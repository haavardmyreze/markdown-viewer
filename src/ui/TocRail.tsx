import { useEffect, useMemo, useRef, useState } from 'react'
import { condensedActiveId, condenseSections } from './condenseSections'

export type TocRailSection = {
  id: string
  text: string
  level?: number
}

type TocRailProps = {
  sections: TocRailSection[]
  activeId: string
  hidden?: boolean
  /**
   * Optional page previews keyed by section id. When supplied the expanded
   * rail becomes a visual contents: each entry shows its page, with the
   * label demoted to a caption beside it.
   */
  thumbnails?: Record<string, string>
  onNavigate: (id: string) => void
  onExpandedChange?: (expanded: boolean) => void
}

// Above this the rail stops being a glanceable map and becomes noise.
export const MAX_TICKS = 60

/**
 * Whisper-quiet section map: thin ticks in the left margin, one per section,
 * that bloom into the full contents on hover. Navigation that is always
 * present but never loud.
 */
export function TocRail({
  sections,
  activeId,
  hidden,
  thumbnails,
  onNavigate,
  onExpandedChange,
}: TocRailProps) {
  const railRef = useRef<HTMLElement | null>(null)
  const [expanded, setExpanded] = useState(false)
  const railHidden = hidden || sections.length < 2
  const shown = useMemo(() => condenseSections(sections, MAX_TICKS), [sections])
  const shownActiveId = condensedActiveId(sections, shown, activeId)

  useEffect(() => {
    onExpandedChange?.(expanded && !railHidden)
  }, [expanded, railHidden, onExpandedChange])

  // Open on the part of a long list the reader is in.
  useEffect(() => {
    const rail = railRef.current
    const active = expanded ? rail?.querySelector<HTMLElement>('.toc-rail-item.active') : null
    if (rail && active) {
      rail.scrollTop = active.offsetTop - (rail.clientHeight - active.offsetHeight) / 2
    }
  }, [expanded])

  if (railHidden) {
    return null
  }

  const visual = Boolean(thumbnails)

  return (
    <nav
      ref={railRef}
      className={[
        'toc-rail',
        expanded ? 'toc-rail-expanded' : '',
        visual ? 'toc-rail-visual' : '',
      ]
        .filter(Boolean)
        .join(' ')}
      aria-label="Section overview"
      onMouseEnter={() => setExpanded(true)}
      onMouseLeave={() => setExpanded(false)}
    >
      {shown.map((section) => {
        const thumbnail = thumbnails?.[section.id]

        return (
          <button
            key={section.id}
            type="button"
            className={[
              'toc-rail-item',
              `toc-rail-l${Math.min(section.level ?? 2, 3)}`,
              section.id === shownActiveId ? 'active' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            onClick={() => onNavigate(section.id)}
          >
            <span className="toc-rail-tick" aria-hidden="true" />
            {visual ? (
              thumbnail ? (
                <img className="toc-rail-thumb" src={thumbnail} alt="" loading="lazy" />
              ) : (
                <span className="toc-rail-thumb toc-rail-thumb-pending" aria-hidden="true" />
              )
            ) : null}
            <span className="toc-rail-label">{section.text}</span>
          </button>
        )
      })}
    </nav>
  )
}
