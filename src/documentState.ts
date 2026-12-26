// Single source of truth for "what is the app showing": a discriminated
// union instead of parallel state fields, plus the one URL↔state mapping
// used by initial load, popstate, and every navigation.

import { adapterForFormat, preloadReader } from './documents/adapter'
import { detectFormat } from './documents/detectFormat'
import type { DocumentSource } from './documents/types'
import { documentRef, makeDocumentKey } from './documentKey'
import { parseHashImport, type HashImport } from './hashImport'
import { loadCachedRecentDocument } from './recentDocumentCache'
import { loadRecentDocuments, recentDocumentNeedsCache } from './recentDocuments'
import { getLibraryContent, getLibraryDoc } from './library'

export type OpenDocument = {
  source: DocumentSource
  fileName: string
  /** Library id when opened from the library, otherwise ''. */
  libraryId: string
  fingerprint: string
}

export type AppState =
  | { view: 'home' }
  /** Still to be fetched from an address. */
  | { view: 'external'; src: string; fileName: string }
  /** Still to be read from this browser's copy of a recent document. */
  | { view: 'cached'; ref: string }
  /** Still to be read from a file handed over in the URL. */
  | { view: 'import'; file: HashImport }
  | { view: 'reader'; doc: OpenDocument; externalSrc?: string }

export type LoadingState = Extract<AppState, { view: 'external' | 'cached' | 'import' }>

export function isLoadingState(state: AppState): state is LoadingState {
  return state.view === 'external' || state.view === 'cached' || state.view === 'import'
}

export function documentKeyFor(doc: OpenDocument): string {
  return makeDocumentKey(doc.libraryId, doc.fileName, doc.fingerprint)
}

export function parseFileNameFromSrc(src: string): string {
  try {
    const url = new URL(src)
    const base = decodeURIComponent(url.pathname.split('/').pop() ?? '')
    return base || 'document.md'
  } catch {
    return 'document.md'
  }
}

export function libraryDocumentState(docId: string): AppState | null {
  const doc = getLibraryDoc(docId)
  const content = getLibraryContent(docId)
  if (!doc || !content) {
    return null
  }

  return {
    view: 'reader',
    doc: {
      source: { format: 'markdown', content },
      fileName: doc.fileName,
      libraryId: doc.id,
      fingerprint: content,
    },
  }
}

/** Derive app state from the current location (see urlForState). */
export function stateFromLocation(): AppState {
  const file = parseHashImport(window.location.hash)
  if (file) {
    return { view: 'import', file }
  }

  const params = new URLSearchParams(window.location.search)

  const src = params.get('src')
  if (src) {
    const fileName = params.get('name') ?? parseFileNameFromSrc(src)
    return { view: 'external', src, fileName }
  }

  const ref = params.get('open')
  if (ref) {
    return { view: 'cached', ref }
  }

  const docId = params.get('doc')
  if (docId) {
    return libraryDocumentState(docId) ?? { view: 'home' }
  }

  return { view: 'home' }
}

/** The URL a state should live at (inverse of stateFromLocation). */
export function urlForState(state: AppState): URL {
  const url = new URL(window.location.href)
  for (const name of ['doc', 'src', 'name', 'open']) {
    url.searchParams.delete(name)
  }
  url.hash = ''

  const src = state.view === 'external' ? state.src : state.view === 'reader' && state.externalSrc
  if (src) {
    const fileName = state.view === 'external' ? state.fileName : ''
    url.searchParams.set('src', src)
    if (fileName && fileName !== parseFileNameFromSrc(src)) {
      url.searchParams.set('name', fileName)
    }
  } else if (state.view === 'cached') {
    url.searchParams.set('open', state.ref)
  } else if (state.view === 'reader') {
    if (state.doc.libraryId) {
      url.searchParams.set('doc', state.doc.libraryId)
    } else {
      url.searchParams.set('open', documentRef(documentKeyFor(state.doc)))
    }
  }

  return url
}

/** Bytes to an open document. Every way of opening a file ends up here. */
export async function readDocument(
  data: ArrayBuffer,
  fileName: string,
  mime?: string,
): Promise<OpenDocument> {
  const format = detectFormat(fileName, data, mime)
  // The reader's code and the file are both needed before anything shows.
  const [result] = await Promise.all([
    adapterForFormat(format).read(data, fileName),
    preloadReader(format),
  ])
  return { ...result, fileName, libraryId: '' }
}

/**
 * Addresses that will not answer next time: the document itself, or a file the
 * Windows launcher serves once under a random name (see Open-InViewer.ps1).
 * What they load is kept like an imported file.
 */
export function isOneTimeSrc(src: string) {
  return /^(data|blob):|^http:\/\/127\.0\.0\.1:\d+\/[0-9a-f]{32}\//i.test(src)
}

async function fetchDocument(src: string, fileName: string, signal: AbortSignal) {
  const response = await fetch(src, { signal })
  if (!response.ok) {
    throw new Error(`Could not load document (${response.status})`)
  }

  return readDocument(
    await response.arrayBuffer(),
    fileName,
    response.headers.get('content-type') ?? '',
  )
}

async function loadFromCache(docKey: string) {
  const doc = await loadCachedRecentDocument(docKey)
  if (doc) {
    await preloadReader(doc.source.format)
  }
  return doc
}

/**
 * Finish opening a document. Null means this browser no longer has it.
 */
export async function loadDocument(
  state: LoadingState,
  signal: AbortSignal,
): Promise<OpenDocument | null> {
  if (state.view === 'import') {
    return readDocument(state.file.data, state.file.fileName, state.file.mime)
  }

  if (state.view === 'cached') {
    const entry = loadRecentDocuments().find((item) => documentRef(item.docKey) === state.ref)
    return entry ? loadFromCache(entry.docKey) : null
  }

  try {
    return await fetchDocument(state.src, state.fileName, signal)
  } catch (error) {
    // A server on this computer may have stopped since; the copy kept here is
    // then the document.
    const entry = signal.aborted
      ? undefined
      : loadRecentDocuments().find((item) => item.externalSrc === state.src)
    const doc = entry && recentDocumentNeedsCache(entry) ? await loadFromCache(entry.docKey) : null
    if (doc) {
      return doc
    }
    throw error
  }
}

/** Markdown error page shown when an external document fails to load. */
export function externalErrorDocument(src: string, message: string): OpenDocument {
  return {
    source: {
      format: 'markdown',
      content: `# Unable to load document\n\nSource: \`${src}\`\n\n${message}`,
    },
    fileName: parseFileNameFromSrc(src),
    libraryId: '',
    fingerprint: src,
  }
}
