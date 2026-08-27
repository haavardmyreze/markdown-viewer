import { describe, expect, it } from 'vitest'
import { buildHomeDocuments } from './homeDocuments'
import type { LibraryDoc } from './library'
import type { RecentDocument } from './recentDocuments'

const libraryDoc: LibraryDoc = {
  id: 'guides/naming',
  title: 'Naming',
  fileName: 'naming.md',
  folder: 'guides',
  excerpt: 'How things are named.',
  wordCount: 120,
  readingMinutes: 1,
  headingCount: 3,
}

function libraryRecent(libraryId: string): RecentDocument {
  return {
    id: `library:${libraryId}`,
    kind: 'library',
    fileName: 'naming.md',
    format: 'markdown',
    docKey: libraryId,
    libraryId,
    openedAt: Date.now(),
  }
}

describe('buildHomeDocuments', () => {
  it('shows a recent library document once, not beside its library card', () => {
    const items = buildHomeDocuments([libraryRecent(libraryDoc.id)], [libraryDoc])

    expect(items).toHaveLength(1)
    expect(items[0].source).toBe('recent')
  })

  it('drops recents whose library document no longer exists', () => {
    const items = buildHomeDocuments([libraryRecent('deleted-guide')], [libraryDoc])

    expect(items).toHaveLength(1)
    expect(items[0]).toMatchObject({ source: 'library', key: `library:${libraryDoc.id}` })
  })
})
