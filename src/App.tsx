import { useCallback, useEffect, useRef, useState, type ComponentType } from 'react'
import './App.css'
import { loadedReader, preloadReader, type ReaderProps } from './documents/adapter'
import type { DocumentFormat } from './documents/types'
import { documentRef } from './documentKey'
import {
  documentKeyFor,
  externalErrorDocument,
  isOneTimeSrc,
  isLoadingState,
  libraryDocumentState,
  loadDocument,
  readDocument,
  stateFromLocation,
  urlForState,
  type AppState,
  type OpenDocument,
} from './documentState'
import Home from './Home'
import { libraryDocs, type LibraryDoc } from './library'
import {
  loadRecentDocuments,
  rememberRecentDocument,
  type RecentDocument,
} from './recentDocuments'
import { ErrorBoundary } from './ui/ErrorBoundary'
import { GlobalFileDropOverlay } from './ui/GlobalFileDropOverlay'
import { useTheme } from './ui/useTheme'
import { withViewTransition } from './ui/viewTransition'

const LAST_LIBRARY_DOC_KEY = 'mdv-library-doc'

function lastOpenedId() {
  try {
    return localStorage.getItem(LAST_LIBRARY_DOC_KEY) ?? ''
  } catch {
    return ''
  }
}

function rememberLibraryDoc(id: string) {
  try {
    localStorage.setItem(LAST_LIBRARY_DOC_KEY, id)
  } catch {
    // ignore persistence errors (e.g. private mode)
  }
}

function LoadingScreen({ label }: { label: string }) {
  return (
    <div className="reader-root">
      <div className="pdf-loading-shell" role="status">
        <p>{label}</p>
      </div>
    </div>
  )
}

/** Shows a reader, fetching its code first if this is its first use. */
function ReaderHost({ format, ...props }: ReaderProps & { format: DocumentFormat }) {
  const [Reader, setReader] = useState<ComponentType<ReaderProps> | undefined>(() =>
    loadedReader(format),
  )
  const [error, setError] = useState<unknown>(null)

  useEffect(() => {
    let cancelled = false
    preloadReader(format).then(
      (component) => {
        if (!cancelled) {
          setReader(() => component)
        }
      },
      (reason: unknown) => {
        if (!cancelled) {
          setError(reason)
        }
      },
    )
    return () => {
      cancelled = true
    }
  }, [format])

  if (error) {
    throw error
  }

  return Reader ? <Reader {...props} /> : <LoadingScreen label="Opening…" />
}

function errorMessage(error: unknown) {
  return error instanceof Error ? error.message : 'Unknown error.'
}

function App() {
  const [state, setState] = useState<AppState>(stateFromLocation)
  const [recentDocs, setRecentDocs] = useState<RecentDocument[]>(loadRecentDocuments)
  const [notice, setNotice] = useState('')
  const { theme, themePreference, setThemePreference } = useTheme()
  // Which document the address bar stands for, apart from its #section.
  const locationSearchRef = useRef(window.location.search)
  // Opening a second file cancels waiting for the first.
  const openRequestRef = useRef(0)

  const setLocation = useCallback((next: AppState, mode: 'push' | 'replace') => {
    const url = urlForState(next)
    if (mode === 'push') {
      window.history.pushState(null, '', url)
    } else {
      window.history.replaceState(null, '', url)
    }
    locationSearchRef.current = url.search
  }, [])

  const rememberOpened = useCallback((doc: OpenDocument, externalSrc?: string) => {
    rememberRecentDocument(doc, { externalSrc })
    setRecentDocs(loadRecentDocuments())
    if (doc.libraryId) {
      rememberLibraryDoc(doc.libraryId)
    }
  }, [])

  // Finish opening whatever the address bar or a card asked for.
  useEffect(() => {
    if (!isLoadingState(state)) {
      return
    }

    const controller = new AbortController()
    const settle = (next: AppState) => {
      if (!controller.signal.aborted) {
        setLocation(next, 'replace')
        setState(next)
      }
    }
    const externalSrc =
      state.view === 'external' && !isOneTimeSrc(state.src) ? state.src : undefined

    loadDocument(state, controller.signal).then(
      (doc) => {
        if (controller.signal.aborted) {
          return
        }
        if (!doc) {
          setNotice('This browser no longer has that document. Import the file again to open it.')
          settle({ view: 'home' })
          return
        }

        rememberOpened(doc, externalSrc)
        if (state.view === 'external' && externalSrc) {
          // The address already says where the document is.
          setState({ view: 'reader', doc, externalSrc })
        } else {
          settle({ view: 'reader', doc })
        }
      },
      (error: unknown) => {
        if (controller.signal.aborted) {
          return
        }
        if (state.view === 'external') {
          setState({
            view: 'reader',
            doc: externalErrorDocument(state.src, errorMessage(error)),
            externalSrc: state.src,
          })
          return
        }
        setNotice(`Could not open the document. ${errorMessage(error)}`)
        settle({ view: 'home' })
      },
    )

    return () => controller.abort()
  }, [state, rememberOpened, setLocation])

  // Tab title outside the reader; ReaderTopbar owns it while a doc is open.
  useEffect(() => {
    if (state.view !== 'reader') {
      document.title = 'Quiet Reader'
    }
  }, [state])

  // Browser back/forward: re-derive state from the location. Following a
  // #section link fires this too, and must leave the document alone.
  useEffect(() => {
    const onPopState = () => {
      if (
        window.location.search === locationSearchRef.current &&
        !window.location.hash.startsWith('#import=')
      ) {
        return
      }
      openRequestRef.current += 1
      locationSearchRef.current = window.location.search
      setState(stateFromLocation())
    }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  // The reader most documents need, fetched while the library is idle.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      preloadReader('markdown').catch(() => {})
    }, 600)
    return () => window.clearTimeout(timer)
  }, [])

  useEffect(() => {
    if (!notice) {
      return
    }
    const timer = window.setTimeout(() => setNotice(''), 8000)
    return () => window.clearTimeout(timer)
  }, [notice])

  /** Navigate to a state, updating history and scroll in one place. */
  const navigate = useCallback(
    (next: AppState) => {
      let canvas: HTMLElement | null = null
      const transition = withViewTransition(
        () => {
          // First, so a reader restoring its own position has the last word.
          window.scrollTo({ top: 0, behavior: 'auto' })
          setNotice('')
          setState(next)
        },
        () => {
          // The card→document morph only applies to the transition that is
          // actually opening a document. A name left in place would make every
          // later one (switching themes, going back to the library) pay to
          // snapshot the whole, possibly very long, document again.
          canvas =
            next.view === 'reader'
              ? document.querySelector<HTMLElement>('.reader-canvas')
              : null
          if (canvas) {
            canvas.style.viewTransitionName = 'open-doc'
          }
        },
      )
      const clearName = () => {
        if (canvas) {
          canvas.style.viewTransitionName = ''
        }
      }
      transition?.finished.then(clearName, clearName)

      openRequestRef.current += 1
      setLocation(next, 'push')

      if (next.view === 'reader') {
        rememberOpened(next.doc)
      }
    },
    [rememberOpened, setLocation],
  )

  /** Open what `load` produces, unless something else was opened meanwhile. */
  const openWhenReady = useCallback(
    async (load: () => Promise<OpenDocument>) => {
      openRequestRef.current += 1
      const request = openRequestRef.current
      const doc = await load()
      if (request === openRequestRef.current) {
        navigate({ view: 'reader', doc })
      }
    },
    [navigate],
  )

  const openLibraryDoc = useCallback(
    (doc: LibraryDoc) => {
      const next = libraryDocumentState(doc.id)
      if (next) {
        navigate(next)
      }
    },
    [navigate],
  )

  const goHome = useCallback(() => navigate({ view: 'home' }), [navigate])

  const onImportFile = useCallback(
    (file: File) => {
      openWhenReady(async () =>
        readDocument(await file.arrayBuffer(), file.name, file.type),
      ).catch((error: unknown) => {
        setNotice(`Could not open ${file.name}. ${errorMessage(error)}`)
      })
    },
    [openWhenReady],
  )

  const onImportFromClipboard = useCallback(
    async (text: string) => {
      if (!text.trim()) {
        throw new Error('Clipboard is empty.')
      }

      await openWhenReady(async () => {
        const { detectClipboardPaste } = await import('./code/detectClipboardPaste')
        const detected = detectClipboardPaste(text)
        await preloadReader(detected.format)
        const { fileName, content } = detected
        return {
          source:
            detected.format === 'code'
              ? { format: 'code', content, language: detected.language }
              : { format: 'markdown', content },
          fileName,
          libraryId: '',
          fingerprint: content,
        }
      })
    },
    [openWhenReady],
  )

  const openRecentDocument = useCallback(
    (entry: RecentDocument) => {
      if (entry.kind === 'library' && entry.libraryId) {
        navigate(libraryDocumentState(entry.libraryId) ?? { view: 'home' })
      } else if (entry.kind === 'external' && entry.externalSrc) {
        navigate({ view: 'external', src: entry.externalSrc, fileName: entry.fileName })
      } else {
        const ref = documentRef(entry.docKey)
        openWhenReady(async () => {
          const doc = await loadDocument({ view: 'cached', ref }, new AbortController().signal)
          if (!doc) {
            throw new Error('This browser no longer has the file. Import it again to open it.')
          }
          return doc
        }).catch((error: unknown) => setNotice(errorMessage(error)))
      }
    },
    [navigate, openWhenReady],
  )

  const renderContent = () => {
    if (state.view === 'home') {
      return (
        <Home
          docs={libraryDocs}
          recentDocs={recentDocs}
          activeDocId={lastOpenedId()}
          themePreference={themePreference}
          onSelectTheme={setThemePreference}
          onOpen={openLibraryDoc}
          onOpenRecent={openRecentDocument}
          onImportFile={onImportFile}
          onImportFromClipboard={onImportFromClipboard}
        />
      )
    }

    if (isLoadingState(state)) {
      return (
        <LoadingScreen
          label={state.view === 'external' ? `Loading ${state.fileName}…` : 'Opening…'}
        />
      )
    }

    const { doc } = state
    const docKey = documentKeyFor(doc)

    // Keyed by document: nothing one document set up (comments, drawings,
    // search, zoom) can carry over into the next.
    return (
      <ErrorBoundary key={docKey} onHome={goHome}>
        <ReaderHost
          format={doc.source.format}
          source={doc.source}
          fileName={doc.fileName}
          docKey={docKey}
          theme={theme}
          themePreference={themePreference}
          onSelectTheme={setThemePreference}
          onHome={goHome}
          onOpenLibrary={openLibraryDoc}
        />
      </ErrorBoundary>
    )
  }

  return (
    <>
      <GlobalFileDropOverlay onImportFile={onImportFile} />
      {renderContent()}
      {notice ? (
        <div className="app-notice" role="alert">
          <span>{notice}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setNotice('')}>
            ×
          </button>
        </div>
      ) : null}
    </>
  )
}

export default App
