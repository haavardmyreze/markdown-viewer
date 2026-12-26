/**
 * A contents list short enough to work as a map. Long documents drop their
 * deepest levels first; a flat list that is still too long is sampled evenly.
 */
export function condenseSections<T extends { level?: number }>(sections: T[], max: number): T[] {
  if (sections.length <= max) {
    return sections
  }

  const level = (section: T) => section.level ?? 2
  const levels = [...new Set(sections.map(level))].sort((left, right) => right - left)
  let candidates = sections

  for (const deepest of levels) {
    const shallower = sections.filter((section) => level(section) < deepest)
    if (shallower.length < 2) {
      break
    }
    candidates = shallower
    if (candidates.length <= max) {
      return candidates
    }
  }

  return Array.from(
    { length: max },
    (_, index) => candidates[Math.floor((index * candidates.length) / max)],
  )
}

/** The condensed entry the active section falls under. */
export function condensedActiveId<T extends { id: string }>(
  sections: T[],
  condensed: T[],
  activeId: string,
) {
  const shown = new Set(condensed.map((section) => section.id))
  let nearest = condensed[0]?.id ?? ''

  for (const section of sections) {
    if (shown.has(section.id)) {
      nearest = section.id
    }
    if (section.id === activeId) {
      return nearest
    }
  }

  return activeId
}
