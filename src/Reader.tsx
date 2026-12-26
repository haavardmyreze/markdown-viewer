import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type Theme, type ThemePreference } from './theme'
import DocAssistant from './DocAssistant'
import DocComments from './DocComments'
import { resolveSelectionAnchor } from './commentAnchors'
import { applyCommentHighlights } from './markdown/commentHighlights'
import { getPlainTextProjection } from './markdown/plainText'
import { buildSearchSections, searchSections } from './documentSearch'
import { useDocumentComments, type CommentAnchor } from './documentComments'
import { splitMarkdownIntoCards } from './markdown/blocks'
import { extractToc } from './markdown/toc'
import { PAGE_SIZES } from './markdown/paginate'
import { MarkdownPages, MeasureHost } from './markdown/MarkdownPages'
import { MarkdownSettings } from './markdown/MarkdownSettings'
import { useFindInDocument, useSearchFlash } from './markdown/useFindInDocument'
import { usePagination } from './markdown/usePagination'
import { useReadingPlace } from './markdown/useReadingPlace'
import {
  clampPageZoom,
  applyZoomKeyboardShortcut,
  attachDocumentZoomWheel,
  isEditableKeyboardTarget,
  loadReaderPreferences,
  stepPageZoom,
  saveReaderPreferences,
  type DocumentViewMode,
  type PageSize,
} from './readerConfig'
import { ReaderTopbar, type TopbarAction } from './ui/ReaderTopbar'
import { useDocumentShell } from './ui/useDocumentShell'
import {
  createAskTopbarAction,
  createCommentsTopbarAction,
  createPresentTopbarAction,
  createSearchTopbarAction,
} from './ui/topbarActions'
import { SearchPanel } from './ui/SearchPanel'
import { CommandPalette } from './ui/CommandPalette'
import { InkAnnotation } from './ui/InkAnnotation'
import { LaserPointer } from './ui/LaserPointer'
import { SelectionMenu } from './ui/SelectionMenu'
import { TocRail } from './ui/TocRail'
import { Lightbox } from './ui/Lightbox'
import {
  createDrawPaletteAction,
  createLaserPaletteAction,
  useMarkdownInkBinding,
} from './ui/useReaderInk'
import { LinkPreview } from './ui/LinkPreview'
import {
  actionsPaletteGroup,
  libraryPaletteGroup,
  sectionsPaletteGroup,
  themePaletteGroup,
} from './ui/paletteGroups'
import type { LibraryDoc } from './library'
import { normalizePastedText } from './text/normalizeLineBreaks'

type ReaderProps = {
  markdown: string
  fileName: string
  docKey: string
  theme: Theme
  themePreference: ThemePreference
  onSelectTheme: (preference: ThemePreference) => void
  onHome: () => void
  onOpenLibrary: (doc: LibraryDoc) => void
}

function Reader({
  markdown,
  fileName,
  docKey,
  theme,
  themePreference,
  onSelectTheme,
  onHome,
  onOpenLibrary,
}: ReaderProps) {
  const [viewMode, setViewMode] = useState<DocumentViewMode>(
    () => loadReaderPreferences().viewMode,
  )
  const [pageSize, setPageSize] = useState<PageSize>(() => loadReaderPreferences().pageSize)
  const [pageZoom, setPageZoom] = useState(() => loadReaderPreferences().pageZoom)
  const [typeLeading, setTypeLeading] = useState(
    () => loadReaderPreferences().typeLeading,
  )
  const [searchQuery, setSearchQuery] = useState('')
  const [externalDraft, setExternalDraft] = useState<{
    anchor: CommentAnchor
    tick: number
  } | null>(null)
  const [assistantPrefill, setAssistantPrefill] = useState<{
    text: string
    tick: number
    autoSend?: boolean
  } | null>(null)

  const {
    panels,
    closeAllPanels,
    openPanel,
    searchOpen,
    commentsOpen,
    assistantOpen,
    present,
  } = useDocumentShell()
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

  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const docColRef = useRef<HTMLDivElement | null>(null)
  const inkBinding = useMarkdownInkBinding(docColRef, pageZoom)
  const readerRootRef = useRef<HTMLDivElement | null>(null)

  const normalizedMarkdown = useMemo(() => {
    if (!fileName.startsWith('clipboard.')) {
      return markdown
    }
    return normalizePastedText(markdown, 'markdown')
  }, [fileName, markdown])

  const commentSource = useMemo(
    () => ({ format: 'markdown' as const, markdown: normalizedMarkdown }),
    [normalizedMarkdown],
  )
  const {
    comments,
    activeCommentId,
    setActiveCommentId,
    addComment,
    updateComment,
    deleteComment,
  } = useDocumentComments(docKey, commentSource)

  // Read by the highlight painter without making it a dependency: repainting
  // the whole document on every selection change would be wasted work.
  const activeCommentIdRef = useRef(activeCommentId)
  activeCommentIdRef.current = activeCommentId

  const handleAddComment = useCallback(
    (anchor: Parameters<typeof addComment>[0], body: string) => {
      return addComment(anchor, body)
    },
    [addComment],
  )

  const cards = useMemo(() => splitMarkdownIntoCards(normalizedMarkdown), [normalizedMarkdown])
  const toc = useMemo(() => extractToc(normalizedMarkdown), [normalizedMarkdown])
  const searchIndex = useMemo(
    () => buildSearchSections(normalizedMarkdown, toc),
    [normalizedMarkdown, toc],
  )
  const searchResults = useMemo(
    () => searchSections(searchIndex, searchQuery),
    [searchIndex, searchQuery],
  )
  const isPaged = viewMode === 'paged'
  const trimmedSearchQuery = searchQuery.trim()

  useEffect(() => {
    saveReaderPreferences({ viewMode, pageSize, pageZoom, typeLeading })
  }, [viewMode, pageSize, pageZoom, typeLeading])

  const { pages, measureHostRef } = usePagination(
    normalizedMarkdown,
    pageSize,
    typeLeading,
    isPaged,
  )
  const units = useMemo(() => {
    if (viewMode === 'paged') {
      return pages
    }
    return viewMode === 'cards' ? cards : [{ content: normalizedMarkdown, header: '' }]
  }, [viewMode, pages, cards, normalizedMarkdown])

  const place = useReadingPlace({
    docKey,
    markdown,
    toc,
    docColRef,
    drawModeRef,
    layout: { units, pageSize, pageZoom, typeLeading, comments, theme },
  })
  const { capture: capturePlace, navigateToSection } = place
  const flashSearch = useSearchFlash(docColRef, units)

  useEffect(() => {
    closeAllPanels()
    setSearchQuery('')
    flashSearch(null)
  }, [markdown, closeAllPanels, flashSearch])

  const find = useFindInDocument(docColRef, searchOpen, trimmedSearchQuery, units)

  // Comment highlights: paint each anchored passage into the rendered document.
  // Declared after find so that if both ever repaint together, find tears down
  // first and this pass rebuilds on a settled tree.
  useEffect(() => {
    if (!commentsOpen || comments.length === 0) {
      return
    }

    const scope = docColRef.current
    if (!scope) {
      return
    }

    const painting = applyCommentHighlights(scope, comments, {
      projectionLength: getPlainTextProjection(normalizedMarkdown).text.length,
      activeCommentId: activeCommentIdRef.current,
    })

    return () => painting.clear()
  }, [commentsOpen, comments, normalizedMarkdown, units])

  const openComments = useCallback(() => openPanel('comments'), [openPanel])

  const focusSearchInput = useCallback(() => {
    window.requestAnimationFrame(() => {
      searchInputRef.current?.focus()
      searchInputRef.current?.select()
    })
  }, [])

  // Themes swap the paper's font (e.g. Ink's monospace), which reflows the
  // whole document — anchor the same way view-mode/scale changes do.
  const selectTheme = useCallback(
    (preference: ThemePreference) => {
      capturePlace()
      onSelectTheme(preference)
    },
    [capturePlace, onSelectTheme],
  )

  const changeViewMode = (mode: DocumentViewMode) => {
    if (mode === viewMode) {
      return
    }
    capturePlace()
    setViewMode(mode)
  }

  const changePageSize = (size: PageSize) => {
    if (size === pageSize) {
      return
    }
    capturePlace()
    setPageSize(size)
  }

  const changePageZoom = useCallback(
    (zoom: number) => {
      setPageZoom((current) => {
        const clamped = clampPageZoom(zoom)
        if (clamped === current) {
          return current
        }
        capturePlace()
        return clamped
      })
    },
    [capturePlace],
  )

  const changeTypeLeading = useCallback(
    (value: number) => {
      setTypeLeading((current) => {
        if (value === current) {
          return current
        }
        capturePlace()
        return value
      })
    },
    [capturePlace],
  )

  const stepZoom = useCallback(
    (direction: 'in' | 'out') => {
      setPageZoom((current) => {
        const next = stepPageZoom(current, direction)
        if (next === current) {
          return current
        }
        capturePlace()
        return next
      })
    },
    [capturePlace],
  )

  useEffect(() => {
    const root = readerRootRef.current
    if (!root) {
      return
    }

    return attachDocumentZoomWheel(root, (direction) => {
      if (drawModeRef.current) {
        return
      }
      stepZoom(direction)
    })
  }, [drawModeRef, stepZoom])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!drawModeRef.current && applyZoomKeyboardShortcut(event, stepZoom)) {
        return
      }

      if (!isEditableKeyboardTarget(event.target) && event.key === '/') {
        event.preventDefault()
        openPanel('search')
        focusSearchInput()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [drawModeRef, focusSearchInput, openPanel, stepZoom])

  // Selection menu: resolve the comment anchor from the live selection BEFORE
  // comment mode re-renders the document (which clears the selection).
  const commentOnSelection = useCallback(() => {
    const scope = docColRef.current
    const selection = window.getSelection()
    if (!scope || !selection || selection.isCollapsed || selection.rangeCount === 0) {
      return
    }

    const anchor = resolveSelectionAnchor(normalizedMarkdown, selection, scope, toc)
    if (!anchor) {
      return
    }

    setExternalDraft({ anchor, tick: Date.now() })
    openPanel('comments')
  }, [normalizedMarkdown, openPanel, toc])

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

  const askQuery = useCallback(
    (text: string) => {
      setAssistantPrefill({ text, tick: Date.now(), autoSend: true })
      openPanel('assistant')
    },
    [openPanel],
  )

  const tocRailSections = useMemo(
    () => toc.filter((entry) => entry.level <= 2),
    [toc],
  )

  const documentSections = useMemo(
    () =>
      toc.map((entry) => ({
        id: entry.id,
        text: entry.text,
        level: entry.level,
      })),
    [toc],
  )

  const page = PAGE_SIZES[pageSize]
  const canvasStyle = {
    '--page-width': `${page.widthMm}mm`,
    '--page-height': `${page.heightMm}mm`,
    '--page-padding': `${page.paddingTopMm}mm ${page.paddingHorizontalMm}mm`,
    '--page-pad-x': `${page.paddingHorizontalMm}mm`,
    '--page-pad-y': `${page.paddingTopMm}mm`,
    '--page-scale': pageZoom,
    ...(typeLeading > 0 ? { '--type-leading': typeLeading } : {}),
  } as CSSProperties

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

  const settingsContent = (
    <MarkdownSettings
      viewMode={viewMode}
      onViewMode={changeViewMode}
      pageSize={pageSize}
      onPageSize={changePageSize}
      pageZoom={pageZoom}
      onPageZoom={changePageZoom}
      onStepZoom={stepZoom}
      typeLeading={typeLeading}
      onTypeLeading={changeTypeLeading}
      themePreference={themePreference}
      onTheme={selectTheme}
    />
  )

  const paletteGroups = [
    sectionsPaletteGroup(documentSections, navigateToSection),
    actionsPaletteGroup([
      {
        id: 'search',
        title: 'Search document',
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
        id: 'view-continuous',
        title: 'View: Continuous',
        keywords: 'layout mode scroll',
        action: () => changeViewMode('continuous'),
      },
      {
        id: 'view-cards',
        title: 'View: Cards',
        keywords: 'layout mode',
        action: () => changeViewMode('cards'),
      },
      {
        id: 'view-pages',
        title: 'View: Pages',
        keywords: 'layout mode paper paged',
        action: () => changeViewMode('paged'),
      },
      {
        id: 'library',
        title: 'Back to library',
        keywords: 'home close',
        action: onHome,
      },
    ]),
    libraryPaletteGroup(onOpenLibrary, fileName),
    themePaletteGroup(themePreference, selectTheme),
  ]

  return (
    <div
      className="reader-root"
      ref={readerRootRef}
      data-draw-mode={drawMode ? 'true' : undefined}
      data-laser-mode={laserMode ? 'true' : undefined}
    >
      <CommandPalette groups={paletteGroups} onAskQuery={askQuery} />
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
        sections={tocRailSections}
        activeId={place.activeId}
        hidden={commentsOpen || drawMode}
        onNavigate={navigateToSection}
      />
      <Lightbox scopeRef={docColRef} />
      <ReaderTopbar
        fileName={fileName}
        displayName={toc.find((entry) => entry.level === 1)?.text}
        onHome={onHome}
        actions={topbarActions}
        settings={settingsContent}
        receded={presentActive}
      />

      <DocAssistant
        open={assistantOpen}
        onClose={() => panels.close('assistant')}
        markdown={markdown}
        fileName={fileName}
        sections={documentSections}
        onNavigateToSection={navigateToSection}
        prefill={assistantPrefill}
      />

      <DocComments
        open={commentsOpen}
        onOpen={openComments}
        onClose={() => panels.close('comments')}
        docColRef={docColRef}
        markdown={normalizedMarkdown}
        toc={toc}
        comments={comments}
        activeCommentId={activeCommentId}
        setActiveCommentId={setActiveCommentId}
        onAddComment={handleAddComment}
        onUpdateComment={updateComment}
        onDeleteComment={deleteComment}
        externalDraft={externalDraft}
      />

      <SearchPanel
        open={searchOpen}
        onClose={() => panels.close('search')}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        inputRef={searchInputRef}
        placeholder="Search headings and sections"
        resultNoun="section"
        results={searchResults}
        find={find}
        onSelect={(result) => {
          navigateToSection(result.id)
          if (trimmedSearchQuery) {
            flashSearch({
              query: trimmedSearchQuery,
              sectionId: result.id,
              scroll:
                result.reason !== 'Strong heading match' &&
                result.reason !== 'Exact heading match',
            })
          }
        }}
      />

      <div
        className="reader-canvas"
        data-theme={theme}
        data-comment-mode={commentsOpen ? 'true' : undefined}
        style={canvasStyle}
      >
        <div className="doc-stage">
          <div
            className={commentsOpen ? 'doc-col comment-mode' : 'doc-col'}
            ref={docColRef}
          >
            <MarkdownPages viewMode={viewMode} units={units} toc={toc} />
          </div>
        </div>

        {drawMode ? null : <LinkPreview scopeRef={docColRef} />}

        {isPaged ? <MeasureHost markdown={normalizedMarkdown} hostRef={measureHostRef} /> : null}
      </div>
    </div>
  )
}

export default Reader
