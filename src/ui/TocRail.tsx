import { useEffect, useState } from 'react'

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
const MAX_TICKS = 60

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
  const [expanded, setExpanded] = useState(false)
  const railHidden = hidden || sections.length < 2 || sections.length > MAX_TICKS

  useEffect(() => {
    onExpandedChange?.(expanded && !railHidden)
  }, [expanded, railHidden, onExpandedChange])

  if (railHidden) {
    return null
  }

  const visual = Boolean(thumbnails)

  return (
    <nav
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
      {sections.map((section) => {
        const thumbnail = thumbnails?.[section.id]

        return (
          <button
            key={section.id}
            type="button"
            className={[
              'toc-rail-item',
              `toc-rail-l${Math.min(section.level ?? 2, 3)}`,
              section.id === activeId ? 'active' : '',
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
