import {
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import DocAssistant from '../DocAssistant'
import { quotePassage } from '../documentChunks'
import DocComments from '../DocComments'
import type { CommentAnchor } from '../documentComments'
import { useDocumentComments } from '../documentComments'
import { type Theme, type ThemePreference } from '../theme'
import {
  applyZoomKeyboardShortcut,
  isEditableKeyboardTarget,
} from '../readerConfig'
import { ReaderTopbar, type TopbarAction } from '../ui/ReaderTopbar'
import { useDocumentShell } from '../ui/useDocumentShell'
import { SearchPanel } from '../ui/SearchPanel'
import { ThemePicker } from '../ui/ThemePicker'
import { SheetZoomSetting } from '../ui/ZoomSettings'
import { CommandPalette } from '../ui/CommandPalette'
import { DocumentMenu } from '../ui/DocumentMenu'
import { InkAnnotation } from '../ui/InkAnnotation'
import { LaserPointer } from '../ui/LaserPointer'
import {
  createAskTopbarAction,
  createCommentsTopbarAction,
  createPresentTopbarAction,
  createSearchTopbarAction,
} from '../ui/topbarActions'
import {
  createDrawPaletteAction,
  createLaserPaletteAction,
  useCsvInkBinding,
} from '../ui/useReaderInk'
import {
  actionsPaletteGroup,
  libraryPaletteGroup,
  sectionsPaletteGroup,
  themePaletteGroup,
} from '../ui/paletteGroups'
import type { LibraryDoc } from '../library'
import { resolveCsvSelectionAnchor } from './csvCommentAnchors'
import { CsvTable } from './CsvTable'
import { buildCsvDocumentIndex, csvFullText, rowSectionFromId } from './csvDocument'
import { CSV_ROW_HEIGHT, csvColumnWidths, isWindowedCsv, visibleCsvRows } from './csvRows'
import { searchCsv } from './csvSearch'
import {
  loadCsvWrapTextPreference,
  saveCsvWrapTextPreference,
} from './csvViewConfig'
import { centerPanOnElement, centerPanOnPoint, PAGE_ZOOM } from '../canvas/panZoom'
import { usePanZoom } from '../canvas/usePanZoom'

type CsvReaderProps = {
  fileName: string
  docKey: string
  csvContent: string
  theme: Theme
  themePreference: ThemePreference
  onSelectTheme: (preference: ThemePreference) => void
  onHome: () => void
  onOpenLibrary: (doc: LibraryDoc) => void
}

const COMMENT_SOURCE = { format: 'csv' as const }

export default function CsvReader({
  fileName,
  docKey,
  csvContent,
  theme,
  themePreference,
  onSelectTheme,
  onHome,
  onOpenLibrary,
}: CsvReaderProps) {
  const docColRef = useRef<HTMLDivElement | null>(null)
  const searchInputRef = useRef<HTMLInputElement | null>(null)
  const [wrapText, setWrapText] = useState(() => loadCsvWrapTextPreference())
  const [searchQuery, setSearchQuery] = useState('')
  const [activeCellId, setActiveCellId] = useState('')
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

  const panZoom = usePanZoom(PAGE_ZOOM, drawModeRef)
  const { viewport, viewportRef, sheetRef, move, stepZoom, fit: fitSheet, resetZoom } = panZoom

  const index = useMemo(() => buildCsvDocumentIndex(csvContent), [csvContent])

  const {
    comments,
    activeCommentId,
    setActiveCommentId,
    addComment,
    updateComment,
    deleteComment,
  } = useDocumentComments(docKey, COMMENT_SOURCE)

  const trimmedSearchQuery = searchQuery.trim()
  // Typing stays ahead of searching in a large sheet.
  const deferredQuery = useDeferredValue(trimmedSearchQuery)
  const searchResults = useMemo(() => searchCsv(index, deferredQuery), [index, deferredQuery])
  const fullText = useMemo(
    () => (assistantOpen ? csvFullText(index) : ''),
    [assistantOpen, index],
  )

  const columnWidths = useMemo(
    () => (isWindowedCsv(index) ? csvColumnWidths(index) : null),
    [index],
  )
  // Where the first row starts within the sheet, for working out which rows
  // are in view before they exist.
  const [bodyTop, setBodyTop] = useState(0)
  const { start: firstRow, end: endRow } = columnWidths
    ? visibleCsvRows(viewport, window.innerHeight, bodyTop, index.rowCount)
    : { start: 0, end: index.rowCount }

  const openComments = useCallback(() => openPanel('comments'), [openPanel])

  const focusSearchInput = useCallback(() => {
    window.requestAnimationFrame(() => searchInputRef.current?.focus())
  }, [])

  const askQuery = useCallback(
    (text: string) => {
      setAssistantPrefill({ text, tick: Date.now(), autoSend: true })
      openPanel('assistant')
    },
    [openPanel],
  )

  const inkBinding = useCsvInkBinding(
    viewportRef,
    viewport.panX,
    viewport.panY,
    viewport.zoom,
    panZoom.inkNavigation,
  )

  const focusElementInViewport = useCallback((element: HTMLElement | null) => {
    const sheet = sheetRef.current
    const viewportElement = viewportRef.current
    if (!element || !sheet || !viewportElement) {
      return
    }

    move((current) => ({
      ...current,
      ...centerPanOnElement(element, sheet, viewportElement, current.zoom),
    }))
  }, [move, sheetRef, viewportRef])

  /** Works for rows that have not been drawn yet, too. */
  const revealRow = useCallback(
    (row: number, col?: number) => {
      const viewportElement = viewportRef.current
      if (!columnWidths || !viewportElement) {
        focusElementInViewport(
          document.getElementById(
            col === undefined ? `csv-row-${row}` : `csv-cell-${row}-${col}`,
          ),
        )
        return
      }

      const headers = sheetRef.current?.querySelectorAll<HTMLElement>('thead th')
      const header = headers?.[(col ?? 0) + 1]
      const table = header?.closest('table')
      const x = (table?.offsetLeft ?? 0) + (header ? header.offsetLeft + header.offsetWidth / 2 : 0)
      const y = bodyTop + (row + 0.5) * CSV_ROW_HEIGHT
      move((current) => {
        const centered = centerPanOnPoint(x, y, viewportElement, current.zoom)
        return {
          ...current,
          panY: centered.panY,
          panX: col === undefined ? current.panX : centered.panX,
        }
      })
    },
    [bodyTop, columnWidths, focusElementInViewport, move, sheetRef, viewportRef],
  )

  const scrollToCell = useCallback(
    (row: number, col: number) => {
      revealRow(row, col)
      setActiveCellId(`csv-cell-${row}-${col}`)
    },
    [revealRow],
  )

  const navigateToSection = useCallback(
    (sectionId: string) => {
      const section = rowSectionFromId(sectionId)
      if (section) {
        revealRow(section.startRow)
      }
    },
    [revealRow],
  )

  const resolveSelectionAnchor = useCallback(
    (selection: Selection, scope: HTMLElement) =>
      resolveCsvSelectionAnchor(selection, scope, index),
    [index],
  )

  const scrollToAnchor = useCallback(
    (commentId: string, anchor: CommentAnchor) => {
      if (anchor.kind === 'csv') {
        scrollToCell(anchor.row, anchor.col)
      }

      setActiveCommentId(commentId)
    },
    [scrollToCell, setActiveCommentId],
  )

  const handleAddComment = useCallback(
    (anchor: CommentAnchor, body: string) => addComment(anchor, body),
    [addComment],
  )

  useEffect(() => {
    closeAllPanels()
    setSearchQuery('')
    setActiveCellId('')
  }, [csvContent, docKey, closeAllPanels])

  useLayoutEffect(() => {
    if (!index.headers.length) {
      return
    }

    const frame = window.requestAnimationFrame(() => {
      const table = sheetRef.current?.querySelector('table')
      setBodyTop((table?.offsetTop ?? 0) + (table?.tHead?.offsetHeight ?? 0))
      fitSheet()
    })

    return () => window.cancelAnimationFrame(frame)
  }, [csvContent, fitSheet, index.headers.length, sheetRef, wrapText])

  useEffect(() => {
    saveCsvWrapTextPreference(wrapText)
  }, [wrapText])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (applyZoomKeyboardShortcut(event, stepZoom)) {
        return
      }

      if (event.key === '/' && !isEditableKeyboardTarget(event.target)) {
        event.preventDefault()
        openPanel('search')
        focusSearchInput()
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [focusSearchInput, openPanel, stepZoom])

  const hasData = index.headers.length > 0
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
    <>
      <SheetZoomSetting
        label={`${Math.round(viewport.zoom * 100)}%`}
        onStep={stepZoom}
        onFit={fitSheet}
        onReset={resetZoom}
      />
      <div className="settings-group" hidden={columnWidths !== null}>
        <p className="settings-label">Text</p>
        <div className="segmented">
          <button
            type="button"
            className={wrapText ? 'seg' : 'seg active'}
            onClick={() => setWrapText(false)}
          >
            Single line
          </button>
          <button
            type="button"
            className={wrapText ? 'seg active' : 'seg'}
            onClick={() => setWrapText(true)}
          >
            Wrap long
          </button>
        </div>
      </div>
      <ThemePicker preference={themePreference} onSelect={onSelectTheme} />
    </>
  )

  const paletteGroups = [
    sectionsPaletteGroup(index.sections, navigateToSection),
    actionsPaletteGroup([
      {
        id: 'search',
        title: 'Search cells',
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
        title: 'Ask about this spreadsheet',
        keywords: 'ai assistant chat',
        action: () => panels.toggle('assistant'),
      },
      createDrawPaletteAction(toggleDrawMode),
      createLaserPaletteAction(toggleLaserMode),
      {
        id: 'fit',
        title: 'Zoom: Fit sheet',
        keywords: 'zoom scale',
        action: fitSheet,
      },
      {
        id: 'zoom-100',
        title: 'Zoom: 100%',
        keywords: 'zoom scale reset',
        action: resetZoom,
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
      className="reader-root reader-root-pan"
      ref={panZoom.rootRef}
      data-theme={theme}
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

      <DocumentMenu
        scopeRef={docColRef}
        disabled={drawMode || laserMode || commentsOpen}
        fileName={fileName}
        getDocumentText={() => csvFullText(index)}
        onAsk={(text) => {
          setAssistantPrefill({ text: quotePassage(text), tick: Date.now() })
          openPanel('assistant')
        }}
      />

      <DocAssistant
        open={assistantOpen}
        onClose={() => panels.close('assistant')}
        markdown={fullText}
        fileName={fileName}
        sections={index.sections}
        onNavigateToSection={navigateToSection}
        prefill={assistantPrefill}
      />

      <DocComments
        open={commentsOpen}
        onOpen={openComments}
        onClose={() => panels.close('comments')}
        docColRef={docColRef}
        markdown=""
        toc={index.sections}
        comments={comments}
        activeCommentId={activeCommentId}
        setActiveCommentId={setActiveCommentId}
        onAddComment={handleAddComment}
        onUpdateComment={updateComment}
        onDeleteComment={deleteComment}
        resolveSelectionAnchor={resolveSelectionAnchor}
        scrollToAnchor={scrollToAnchor}
      />

      <SearchPanel
        open={searchOpen}
        onClose={() => panels.close('search')}
        query={searchQuery}
        onQueryChange={setSearchQuery}
        inputRef={searchInputRef}
        placeholder="Search cells"
        resultNoun="cell"
        results={searchResults.map((result) => ({
          id: result.id,
          text: `Row ${result.row + 1} · ${result.columnName}`,
          snippet: result.snippet,
        }))}
        activeResultId={activeCellId}
        onSelect={(item) => {
          const result = searchResults.find((candidate) => candidate.id === item.id)
          if (result) {
            scrollToCell(result.row, result.col)
          }
        }}
      />

      <div
        className="reader-canvas reader-canvas-csv"
        data-theme={theme}
        data-comment-mode={commentsOpen && !drawMode ? 'true' : undefined}
      >
        <div className="doc-stage csv-stage">
          <div
            className={
              commentsOpen && !drawMode
                ? 'doc-col comment-mode csv-doc-col'
                : 'doc-col csv-doc-col'
            }
            ref={docColRef}
          >
            <div {...panZoom.viewportProps}>
              <div {...panZoom.sheetProps}>
                {!hasData ? (
                  <article className="paper-scroll csv-paper">
                    <h1>Empty spreadsheet</h1>
                    <p>This CSV file has no rows to display.</p>
                    {index.errors.length > 0 ? (
                      <ul>
                        {index.errors.map((error, errorIndex) => (
                          <li key={`${error.row}-${errorIndex}`}>
                            Row {error.row + 1}: {error.message}
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </article>
                ) : (
                  <article className="paper-scroll csv-paper">
                    <p className="csv-meta-bar">
                      <span>
                        {index.rowCount} row{index.rowCount === 1 ? '' : 's'}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>
                        {index.colCount} column{index.colCount === 1 ? '' : 's'}
                      </span>
                    </p>
                    <CsvTable
                      index={index}
                      columnWidths={columnWidths}
                      start={firstRow}
                      end={endRow}
                      wrapText={wrapText}
                      query={deferredQuery}
                      activeCellId={activeCellId}
                      comments={comments}
                      activeCommentId={activeCommentId}
                    />
                    {index.errors.length > 0 ? (
                      <div className="csv-parse-warnings" role="status">
                        <p>Parsed with {index.errors.length} warning(s):</p>
                        <ul>
                          {index.errors.slice(0, 5).map((error, errorIndex) => (
                            <li key={`${error.row}-${errorIndex}`}>
                              Row {error.row + 1}: {error.message}
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </article>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>

      <ReaderTopbar
        fileName={fileName}
        onHome={onHome}
        actions={topbarActions}
        settings={settingsContent}
        receded={presentActive}
      />
    </div>
  )
}
