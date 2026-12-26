import {
  type CSSProperties,
  type FormEvent,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import DocAssistant from '../DocAssistant'
import DocComments from '../DocComments'
import type { CommentAnchor } from '../documentComments'
import { useDocumentComments } from '../documentComments'
import { type Theme, type ThemePreference } from '../theme'
import {
  applyZoomKeyboardShortcut,
  attachDocumentZoomWheel,
  isEditableKeyboardTarget,
} from '../readerConfig'
import { ReaderTopbar, type TopbarAction } from '../ui/ReaderTopbar'
import { useDocumentShell } from '../ui/useDocumentShell'
import { saveDocumentThumbnail } from '../ui/documentThumbnails'
import { SearchPanel } from '../ui/SearchPanel'
import { ThemePicker } from '../ui/ThemePicker'
import { CommandPalette } from '../ui/CommandPalette'
import { InkAnnotation } from '../ui/InkAnnotation'
import { LaserPointer } from '../ui/LaserPointer'
import { SelectionMenu } from '../ui/SelectionMenu'
import { MAX_TICKS, TocRail } from '../ui/TocRail'
import {
  createAskTopbarAction,
  createCommentsTopbarAction,
  createPresentTopbarAction,
  createSearchTopbarAction,
} from '../ui/topbarActions'
import {
  createDrawPaletteAction,
  createLaserPaletteAction,
  usePdfInkBinding,
} from '../ui/useReaderInk'
import {
  actionsPaletteGroup,
  libraryPaletteGroup,
  sectionsPaletteGroup,
  themePaletteGroup,
} from '../ui/paletteGroups'
import type { LibraryDoc } from '../library'
import { condensedActiveId, condenseSections } from '../ui/condenseSections'
import { resolvePdfSelectionAnchor } from './pdfCommentAnchors'
import PdfPage from './PdfPage'
import { PdfPageControl } from './PdfPageControl'
import { clearPdfSearchCache, searchPdfPages } from './pdfSearch'
import { usePdfSectionThumbnails } from './pdfThumbnails'
import { findActiveSection } from './pdfViewUtils'
import { pageNumberFromSectionId } from './pdfDocument'
import { usePdfDocument, type PdfPasswordRequest } from './usePdfDocument'
import { usePdfViewport } from './usePdfViewport'

type PdfReaderProps = {
  fileName: string
  docKey: string
  pdfSource: ArrayBuffer
  theme: Theme
  themePreference: ThemePreference
  onSelectTheme: (preference: ThemePreference) => void
  onHome: () => void
  onOpenLibrary: (doc: LibraryDoc) => void
}

const MATCH_WIDTHS_KEY = 'mdv-pdf-match-widths'
const COMMENT_SOURCE = { format: 'pdf' as const }

function loadMatchWidths() {
  try {
    return localStorage.getItem(MATCH_WIDTHS_KEY) !== 'false'
  } catch {
    return true
  }
}

function PasswordForm({ request }: { request: PdfPasswordRequest }) {
  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    request.submit(String(new FormData(event.currentTarget).get('password') ?? ''))
  }

  return (
    <form className="pdf-password-form" onSubmit={onSubmit}>
      <h1>This PDF is protected</h1>
      <p>{request.incorrect ? 'That password did not work.' : 'Enter its password to open it.'}</p>
      <input type="password" name="password" aria-label="PDF password" autoFocus />
      <button type="submit" className="ghost-button">
        Open
      </button>
    </form>
  )
}

export default function PdfReader({
  fileName,
  docKey,
  pdfSource,
  theme,
  themePreference,
  onSelectTheme,
  onHome,
  onOpenLibrary,
}: PdfReaderProps) {
  const docColRef = useRef<HTMLDivElement | null>(null)
  const readerRootRef = useRef<HTMLDivElement | null>(null)
  const stackRef = useRef<HTMLElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const revealTimerRef = useRef(0)
  const [searchQuery, setSearchQuery] = useState('')
  const [searchIndex, setSearchIndex] = useState(-1)
  const [matchWidths, setMatchWidths] = useState(loadMatchWidths)
  const [tocOpen, setTocOpen] = useState(false)
  const [externalDraft, setExternalDraft] = useState<{
    anchor: CommentAnchor
    tick: number
  } | null>(null)
  const [assistantPrefill, setAssistantPrefill] = useState<{
    text: string
    tick: number
  } | null>(null)

  const { panels, openPanel, searchOpen, commentsOpen, assistantOpen, present } =
    useDocumentShell()
  const {
    drawMode,
    laserMode,
    presentActive,
    toggleDrawMode,
    toggleLaserMode,
    togglePresent,
    exitPresentationMode,
    drawModeRef,
  } = present

  const { pdf, sizes, sections, pageTexts, password, error } = usePdfDocument(pdfSource)
  const {
    layout,
    zoom,
    rasterZoom,
    fit,
    range,
    current,
    changeZoom,
    applyFit,
    stepZoom,
    wheelZoom,
    goTo,
  } = usePdfViewport(stackRef, docKey, sizes, { matchWidths, railOpen: commentsOpen })
  const inkBinding = usePdfInkBinding(docColRef, zoom || 1)

  const {
    comments,
    activeCommentId,
    setActiveCommentId,
    addComment,
    updateComment,
    deleteComment,
  } = useDocumentComments(docKey, COMMENT_SOURCE)

  const activeSectionId = useMemo(
    () => findActiveSection(sections, current.page, current.y),
    [current, sections],
  )
  // Outline-less PDFs fall back to one section per page, where the page
  // number is all the label ever says — the thumbnail carries that, so the
  // number shrinks to a caption beside it.
  const railSections = useMemo(
    () =>
      condenseSections(sections, MAX_TICKS).map((section) =>
        section.id.startsWith('pdf-page-') ? { ...section, text: String(section.page) } : section,
      ),
    [sections],
  )
  const sectionThumbnails = usePdfSectionThumbnails(pdf, railSections, tocOpen)

  const trimmedSearchQuery = useDeferredValue(searchQuery.trim())
  const searchResults = useMemo(
    () => searchPdfPages(pageTexts, trimmedSearchQuery),
    [pageTexts, trimmedSearchQuery],
  )
  const ready = sizes.length > 0
  const readingText = sizes.length > 0 && pageTexts.length < sizes.length
  useEffect(() => clearPdfSearchCache, [])

  const fullText = useMemo(
    () =>
      assistantOpen
        ? pageTexts.map((text, index) => `### [Page ${index + 1}](#pdf-page-${index + 1})\n${text}`).join('\n\n')
        : '',
    [assistantOpen, pageTexts],
  )

  const openComments = useCallback(() => openPanel('comments'), [openPanel])

  const focusSearchInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    })
  }, [])

  const captureThumbnail = useCallback(
    (canvas: HTMLCanvasElement) => saveDocumentThumbnail(docKey, canvas),
    [docKey],
  )

  const toggleMatchWidths = (next: boolean) => {
    setMatchWidths(next)
    try {
      localStorage.setItem(MATCH_WIDTHS_KEY, String(next))
    } catch {
      // ignore persistence errors (e.g. private mode)
    }
  }

  useEffect(() => {
    // The loading screen has no reader root; attach once the reader is up.
    const root = ready ? readerRootRef.current : null
    if (!root) {
      return
    }

    return attachDocumentZoomWheel(root, (_direction, event) => {
      if (!drawModeRef.current) {
        wheelZoom(event)
      }
    })
  }, [drawModeRef, ready, wheelZoom])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!drawModeRef.current && applyZoomKeyboardShortcut(event, stepZoom)) {
        return
      }

      // The browser's own find only sees the few pages that are mounted.
      const findShortcut =
        (event.ctrlKey || event.metaKey) &&
        !event.altKey &&
        !event.shiftKey &&
        event.key.toLowerCase() === 'f'
      if (findShortcut || (event.key === '/' && !isEditableKeyboardTarget(event.target))) {
        event.preventDefault()
        openPanel('search')
        focusSearchInput()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [drawModeRef, focusSearchInput, openPanel, stepZoom])

  /** Go to a page, then to the highlight on it once the page has its text. */
  const revealOnPage = useCallback(
    (page: number, selector: string) => {
      window.clearTimeout(revealTimerRef.current)
      const mounted = document.querySelector(`#pdf-page-${page} ${selector}`)
      if (!mounted) {
        goTo({ page, y: 0 })
      }

      const deadline = Date.now() + 3000
      const look = () => {
        const hit = document.querySelector<HTMLElement>(`#pdf-page-${page} ${selector}`)
        if (hit) {
          const rect = hit.getBoundingClientRect()
          if (rect.top < 100 || rect.bottom > window.innerHeight - 60) {
            hit.scrollIntoView({ block: 'center', behavior: mounted ? 'smooth' : 'instant' })
          }
        } else if (Date.now() < deadline) {
          revealTimerRef.current = window.setTimeout(look, 60)
        }
      }
      look()
    },
    [goTo],
  )
  useEffect(() => () => window.clearTimeout(revealTimerRef.current), [])

  const openSearchResult = useCallback(
    (index: number) => {
      const result = searchResults[index]
      if (result) {
        setSearchIndex(index)
        revealOnPage(result.page, '.pdf-search-hit')
      }
    },
    [revealOnPage, searchResults],
  )

  const stepSearch = useCallback(
    (direction: 1 | -1) => {
      const count = searchResults.length
      if (count === 0) {
        return
      }
      // The first step starts from the page being read, not from page 1.
      const next =
        searchIndex >= 0
          ? searchIndex + direction
          : Math.max(0, searchResults.findIndex((result) => result.page >= current.page))
      openSearchResult((next + count) % count)
    },
    [current.page, openSearchResult, searchIndex, searchResults],
  )

  const navigateToSection = useCallback(
    (sectionId: string) => {
      const section = sections.find((entry) => entry.id === sectionId)
      const page = section ? section.page : pageNumberFromSectionId(sectionId)
      if (page) {
        goTo(section ?? { page, y: 0 })
      }
    },
    [goTo, sections],
  )

  const scrollToAnchor = useCallback(
    (commentId: string, anchor: CommentAnchor) => {
      if (anchor.kind === 'pdf') {
        revealOnPage(anchor.page, `[data-comment-id="${CSS.escape(commentId)}"]`)
      }
      setActiveCommentId(commentId)
    },
    [revealOnPage, setActiveCommentId],
  )

  // Selection menu: resolve the anchor before comment mode re-renders the
  // page layer and clears the selection.
  const commentOnSelection = useCallback(() => {
    const scope = docColRef.current
    const selection = window.getSelection()
    const anchor = scope && selection ? resolvePdfSelectionAnchor(selection, scope) : null
    if (!anchor) {
      return
    }

    setExternalDraft({ anchor, tick: Date.now() })
    openPanel('comments')
  }, [openPanel])

  const askAboutSelection = useCallback(
    (text: string) => {
      const quoted = text.length > 600 ? `${text.slice(0, 600)}…` : text
      setAssistantPrefill({
        text: `Regarding this passage:\n\n"${quoted}"\n\n`,
        tick: Date.now(),
      })
      openPanel('assistant')
    },
    [openPanel],
  )

  const goToPage = useCallback((page: number) => goTo({ page, y: 0 }), [goTo])

  if (error || password || sizes.length === 0) {
    return (
      <div className="reader-root">
        <ReaderTopbar fileName={fileName} onHome={onHome} actions={[]} />
        <div className="pdf-loading-shell">
          {error ? (
            <div>
              <h1>Unable to load PDF</h1>
              <p>{error}</p>
              <button type="button" className="ghost-button" onClick={onHome}>
                Back to library
              </button>
            </div>
          ) : password ? (
            <PasswordForm request={password} />
          ) : (
            <p>Loading PDF…</p>
          )}
        </div>
      </div>
    )
  }

  const topbarActions: TopbarAction[] = [
    createSearchTopbarAction(searchOpen || Boolean(trimmedSearchQuery), () => {
      panels.toggle('search')
      if (!searchOpen) {
        focusSearchInput()
      }
    }),
    createCommentsTopbarAction(commentsOpen, comments.length, () =>
      panels.toggle('comments'),
    ),
    createAskTopbarAction(assistantOpen, () => panels.toggle('assistant')),
    createPresentTopbarAction(presentActive, togglePresent),
  ]

  const mixedSizes = sizes.some((size) => Math.abs(size.width - sizes[0].width) > 1)
  const fitButton = (mode: 'width' | 'height', label: string) => (
    <button
      type="button"
      className={fit === mode ? 'seg active' : 'seg'}
      onClick={() => applyFit(mode)}
    >
      {label}
    </button>
  )

  const settingsContent = (
    <>
      <div className="settings-group">
        <p className="settings-label">Zoom</p>
        <div className="zoom-controls">
          <button type="button" className="seg" aria-label="Zoom out" onClick={() => stepZoom('out')}>
            −
          </button>
          <span>{Math.round(zoom * 100)}%</span>
          <button type="button" className="seg" aria-label="Zoom in" onClick={() => stepZoom('in')}>
            +
          </button>
        </div>
        <div className="pdf-fit-actions">
          {fitButton('width', 'Fit width')}
          {fitButton('height', 'Fit height')}
          <button type="button" className="seg" onClick={() => changeZoom(1)}>
            100%
          </button>
        </div>
      </div>
      {mixedSizes ? (
        <div className="settings-group">
          <p className="settings-label">Page sizes</p>
          <div className="segmented">
            <button
              type="button"
              className={matchWidths ? 'seg active' : 'seg'}
              onClick={() => toggleMatchWidths(true)}
            >
              Same width
            </button>
            <button
              type="button"
              className={matchWidths ? 'seg' : 'seg active'}
              onClick={() => toggleMatchWidths(false)}
            >
              Original
            </button>
          </div>
        </div>
      ) : null}
      <ThemePicker preference={themePreference} onSelect={onSelectTheme} />
    </>
  )

  const paletteGroups = [
    sectionsPaletteGroup(sections, navigateToSection),
    actionsPaletteGroup([
      {
        id: 'search',
        title: 'Search pages',
        keywords: 'find text',
        action: () => {
          openPanel('search')
          focusSearchInput()
        },
      },
      {
        id: 'comments',
        title: 'Toggle comments',
        keywords: 'notes annotate',
        action: () => panels.toggle('comments'),
      },
      {
        id: 'ask',
        title: 'Ask about this document',
        keywords: 'ai assistant chat',
        action: () => panels.toggle('assistant'),
      },
      createDrawPaletteAction(toggleDrawMode),
      createLaserPaletteAction(toggleLaserMode),
      {
        id: 'fit-width',
        title: 'Zoom: Fit width',
        keywords: 'zoom scale',
        action: () => applyFit('width'),
      },
      {
        id: 'fit-height',
        title: 'Zoom: Fit height',
        keywords: 'zoom scale',
        action: () => applyFit('height'),
      },
      {
        id: 'library',
        title: 'Back to library',
        keywords: 'home close',
        action: onHome,
      },
    ]),
    libraryPaletteGroup(onOpenLibrary, fileName),
    themePaletteGroup(themePreference, onSelectTheme),
  ]

  return (
    <div
      className="reader-root"
      ref={readerRootRef}
      data-draw-mode={drawMode ? 'true' : undefined}
      data-laser-mode={laserMode ? 'true' : undefined}
    >
      <CommandPalette groups={paletteGroups} />
      <InkAnnotation
        docKey={docKey}
        drawMode={drawMode}
        laserMode={laserMode}
        onSwitchToLaser={toggleLaserMode}
        onExit={exitPresentationMode}
        {...inkBinding}
      />
      <LaserPointer
        active={laserMode}
        onSwitchToDraw={toggleDrawMode}
        onExit={exitPresentationMode}
      />
      <SelectionMenu
        scopeRef={docColRef}
        disabled={commentsOpen || drawMode}
        actions={[
          { id: 'comment', label: 'Comment', onRun: () => commentOnSelection() },
          { id: 'ask', label: 'Ask', onRun: askAboutSelection },
          {
            id: 'copy',
            label: 'Copy',
            onRun: (text) => {
              void navigator.clipboard?.writeText(text)
            },
          },
        ]}
      />
      <TocRail
        sections={railSections}
        activeId={condensedActiveId(sections, railSections, activeSectionId)}
        hidden={commentsOpen || drawMode}
        thumbnails={sectionThumbnails}
        onNavigate={navigateToSection}
        onExpandedChange={setTocOpen}
      />
      <ReaderTopbar
        fileName={fileName}
        onHome={onHome}
        actions={topbarActions}
        settings={settingsContent}
        receded={presentActive}
      />

      <DocAssistant
        open={assistantOpen}
        onClose={() => panels.close('assistant')}
        markdown={fullText}
        fileName={fileName}
        sections={sections}
        onNavigateToSection={navigateToSection}
        prefill={assistantPrefill}
      />

      <DocComments
        open={commentsOpen}
        onOpen={openComments}
        onClose={() => panels.close('comments')}
        docColRef={docColRef}
        markdown=""
        toc={sections}
        comments={comments}
        activeCommentId={activeCommentId}
        setActiveCommentId={setActiveCommentId}
        onAddComment={addComment}
        onUpdateComment={updateComment}
        onDeleteComment={deleteComment}
        resolveSelectionAnchor={resolvePdfSelectionAnchor}
        scrollToAnchor={scrollToAnchor}
        externalDraft={externalDraft}
      />

      <SearchPanel
        open={searchOpen}
        onClose={() => panels.close('search')}
        query={searchQuery}
        onQueryChange={(query) => {
          setSearchQuery(query)
          setSearchIndex(-1)
        }}
        inputRef={searchInputRef}
        placeholder={
          readingText
            ? `Search pages (${Math.round((pageTexts.length / sizes.length) * 100)}% read)`
            : 'Search pages'
        }
        resultNoun="page"
        results={searchResults}
        activeResultId={searchResults[searchIndex]?.id}
        find={{
          count: searchResults.length,
          index: Math.max(0, searchIndex),
          onStep: stepSearch,
        }}
        onSelect={(result) =>
          openSearchResult(searchResults.findIndex((entry) => entry.id === result.id))
        }
      />

      <div
        className="reader-canvas reader-canvas-pdf"
        data-theme={theme}
        data-comment-mode={commentsOpen ? 'true' : undefined}
        style={{ '--pdf-stack-width': `${layout.width * zoom}px` } as CSSProperties}
      >
        <div className="doc-stage">
          <div
            className={commentsOpen ? 'doc-col comment-mode pdf-doc-col' : 'doc-col pdf-doc-col'}
            ref={docColRef}
          >
            <section
              className="pdf-page-stack"
              ref={stackRef}
              style={{ width: layout.width * zoom, height: layout.height * zoom }}
            >
              {pdf && zoom > 0
                ? layout.pages.slice(range[0], range[1] + 1).map((box) => (
                    <PdfPage
                      key={box.pageNumber}
                      pdf={pdf}
                      box={box}
                      zoom={zoom}
                      rasterZoom={rasterZoom}
                      searchQuery={searchOpen ? trimmedSearchQuery : ''}
                      comments={comments}
                      activeCommentId={activeCommentId}
                      onNavigate={goTo}
                      onRendered={box.pageNumber === 1 ? captureThumbnail : undefined}
                    />
                  ))
                : null}
            </section>
          </div>
        </div>
      </div>
      {drawMode || laserMode || sizes.length < 2 ? null : (
        <PdfPageControl page={current.page} numPages={sizes.length} onGoToPage={goToPage} />
      )}
    </div>
  )
}
