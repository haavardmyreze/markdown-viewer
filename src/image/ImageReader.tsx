import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { type Theme, type ThemePreference } from '../theme'
import {
  applyZoomKeyboardShortcut,
  isEditableKeyboardTarget,
} from '../readerConfig'
import { formatCanvasZoomPercent } from '../canvas/canvasZoom'
import { CANVAS_ZOOM } from '../canvas/panZoom'
import { usePanZoom } from '../canvas/usePanZoom'
import { useCanvasZoomScrub } from '../canvas/useCanvasZoomScrub'
import { ReaderTopbar, type TopbarAction } from '../ui/ReaderTopbar'
import { ThemePicker } from '../ui/ThemePicker'
import { SheetZoomSetting } from '../ui/ZoomSettings'
import { CommandPalette } from '../ui/CommandPalette'
import { InkAnnotation } from '../ui/InkAnnotation'
import { LaserPointer } from '../ui/LaserPointer'
import { createPresentTopbarAction } from '../ui/topbarActions'
import { saveDocumentThumbnail } from '../ui/documentThumbnails'
import {
  createDrawPaletteAction,
  createLaserPaletteAction,
  useCsvInkBinding,
  useReaderDrawMode,
} from '../ui/useReaderInk'
import {
  actionsPaletteGroup,
  libraryPaletteGroup,
  themePaletteGroup,
} from '../ui/paletteGroups'
import type { LibraryDoc } from '../library'
import type { ToneMappingType } from 'hdrify'
import { decodeImageBuffer, type DecodedImage } from './decodeImage'
import { imageSheetLayout, imageStrokeUnitScale } from './imageSheetLayout'
import { writeCanvasToClipboard } from '../ui/clipboardImage'
import { compositeImageWithSheetInk } from '../ui/exportInkComposite'

type ImageReaderProps = {
  fileName: string
  docKey: string
  imageData: ArrayBuffer
  theme: Theme
  themePreference: ThemePreference
  onSelectTheme: (preference: ThemePreference) => void
  onHome: () => void
  onOpenLibrary: (doc: LibraryDoc) => void
}

export default function ImageReader({
  fileName,
  docKey,
  imageData,
  theme,
  themePreference,
  onSelectTheme,
  onHome,
  onOpenLibrary,
}: ImageReaderProps) {
  const displayCanvasRef = useRef<HTMLCanvasElement | null>(null)

  const fittedImageRef = useRef<ArrayBuffer | null>(null)

  const [decoded, setDecoded] = useState<DecodedImage | null>(null)
  const [loadError, setLoadError] = useState('')
  const [exposure, setExposure] = useState(0)
  const [toneMapping, setToneMapping] = useState<ToneMappingType>('aces')

  const sheetLayout = useMemo(
    () =>
      decoded
        ? imageSheetLayout(decoded.width, decoded.height)
        : imageSheetLayout(1, 1),
    [decoded],
  )
  const strokeUnitScale = imageStrokeUnitScale(sheetLayout)

  const {
    drawMode,
    laserMode,
    presentActive,
    toggleDrawMode,
    toggleLaserMode,
    togglePresent,
    exitPresentationMode,
    drawModeRef,
  } = useReaderDrawMode()

  const isHdr = decoded?.kind === 'exr' || decoded?.kind === 'hdr'

  const panZoom = usePanZoom(CANVAS_ZOOM, drawModeRef)
  const { viewport, viewportRef, stepZoom, fit: fitImage, resetZoom } = panZoom
  const inkBinding = useCsvInkBinding(
    viewportRef,
    viewport.panX,
    viewport.panY,
    viewport.zoom,
    panZoom.inkNavigation,
    strokeUnitScale,
  )

  useCanvasZoomScrub(viewportRef, viewport, panZoom.move, Boolean(decoded))

  const copyImageWithInk = useCallback(async () => {
    if (!decoded) {
      return
    }

    const composite = compositeImageWithSheetInk(
      decoded.canvas,
      docKey,
      sheetLayout,
      strokeUnitScale,
    )
    await writeCanvasToClipboard(composite)
  }, [decoded, docKey, sheetLayout, strokeUnitScale])

  useEffect(() => {
    if (!drawMode || !decoded) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if ((!event.ctrlKey && !event.metaKey) || event.key.toLowerCase() !== 'c') {
        return
      }

      if (isEditableKeyboardTarget(event.target)) {
        return
      }

      event.preventDefault()
      void copyImageWithInk()
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [copyImageWithInk, decoded, drawMode])

  useEffect(() => {
    let cancelled = false

    const load = async () => {
      setLoadError('')

      try {
        const image = await decodeImageBuffer(imageData, fileName, {
          exposure,
          toneMapping,
        })
        if (!cancelled) {
          setDecoded(image)
        }
      } catch (error) {
        if (!cancelled) {
          setLoadError(error instanceof Error ? error.message : 'Could not decode image.')
        }
      }
    }

    void load()

    return () => {
      cancelled = true
    }
  }, [imageData, fileName, exposure, toneMapping])

  // Remember a small real thumbnail for the library card (first decode only,
  // so EXR exposure scrubbing doesn't thrash storage).
  const thumbnailCapturedRef = useRef(false)
  useEffect(() => {
    if (!decoded || thumbnailCapturedRef.current) {
      return
    }
    thumbnailCapturedRef.current = true
    saveDocumentThumbnail(docKey, decoded.canvas)
  }, [decoded, docKey])

  useLayoutEffect(() => {
    if (!decoded) {
      return
    }

    const canvas = displayCanvasRef.current
    if (!canvas) {
      return
    }

    const context = canvas.getContext('2d')
    if (!context) {
      return
    }

    const layout = sheetLayout
    canvas.width = decoded.width
    canvas.height = decoded.height
    canvas.style.width = `${layout.sheetWidth}px`
    canvas.style.height = `${layout.sheetHeight}px`
    context.clearRect(0, 0, decoded.width, decoded.height)
    context.drawImage(decoded.canvas, 0, 0, decoded.width, decoded.height)

    // A new exposure is the same picture: leave the view where it is.
    if (fittedImageRef.current === imageData) {
      return
    }
    fittedImageRef.current = imageData

    const frame = window.requestAnimationFrame(() => {
      fitImage()
    })

    return () => window.cancelAnimationFrame(frame)
  }, [decoded, fitImage, imageData, sheetLayout])

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (applyZoomKeyboardShortcut(event, stepZoom)) {
        return
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [stepZoom])

  const topbarActions: TopbarAction[] = [
    createPresentTopbarAction(presentActive, togglePresent),
  ]

  const settingsContent = (
    <>
      <SheetZoomSetting
        label={formatCanvasZoomPercent(viewport.zoom)}
        onStep={stepZoom}
        onFit={fitImage}
        onReset={resetZoom}
      />

      {isHdr ? (
        <>
          <div className="settings-group">
            <div className="settings-label-row">
              <p className="settings-label">Exposure</p>
              <span className="scale-value" aria-live="polite">
                {exposure.toFixed(2)}
              </span>
            </div>
            <input
              type="range"
              className="scale-slider"
              min={-4}
              max={4}
              step={0.05}
              value={exposure}
              aria-label="Exposure"
              onChange={(event) => setExposure(Number(event.target.value))}
            />
          </div>
          <div className="settings-group">
            <p className="settings-label">Tone mapping</p>
            <div className="segmented">
              {(['aces', 'neutral', 'reinhard', 'agx'] as ToneMappingType[]).map((option) => (
                <button
                  key={option}
                  type="button"
                  className={toneMapping === option ? 'seg active' : 'seg'}
                  onClick={() => setToneMapping(option)}
                >
                  {option.toUpperCase()}
                </button>
              ))}
            </div>
          </div>
        </>
      ) : null}

      <ThemePicker preference={themePreference} onSelect={onSelectTheme} />
    </>
  )

  const paletteGroups = [
    actionsPaletteGroup([
      createDrawPaletteAction(toggleDrawMode),
      createLaserPaletteAction(toggleLaserMode),
      ...(drawMode
        ? [
            {
              id: 'copy-image',
              title: 'Copy image with drawings',
              keywords: 'copy clipboard export annotate ink draw',
              action: () => {
                void copyImageWithInk()
              },
            },
          ]
        : []),
      {
        id: 'fit',
        title: 'Zoom: Fit image',
        keywords: 'zoom scale',
        action: fitImage,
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

      <div className="reader-canvas reader-canvas-image" data-theme={theme}>
        <div className="doc-stage csv-stage">
          <div className="doc-col csv-doc-col">
            <div {...panZoom.viewportProps}>
              {loadError ? (
                <article className="paper-scroll image-paper image-paper-message">
                  <h1>Unable to display image</h1>
                  <p>{loadError}</p>
                </article>
              ) : !decoded ? (
                <div className="image-loading-shell">
                  <p>Loading {fileName}…</p>
                </div>
              ) : (
                <div {...panZoom.sheetProps}>
                  <article className="image-paper">
                    <p className="image-meta-bar">
                      <span>
                        {decoded.width} × {decoded.height}
                      </span>
                      <span aria-hidden="true"> · </span>
                      <span>{decoded.kind === 'standard' ? 'Image' : decoded.kind.toUpperCase()}</span>
                    </p>
                    <canvas ref={displayCanvasRef} className="image-display-canvas" aria-label={fileName} />
                  </article>
                </div>
              )}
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
