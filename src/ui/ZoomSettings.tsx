// The zoom rows of the settings popover.

import { PAGE_ZOOM_MAX, PAGE_ZOOM_MIN } from '../readerConfig'

type Step = (direction: 'in' | 'out') => void

function StepButton({
  direction,
  onStep,
  disabled,
}: {
  direction: 'in' | 'out'
  onStep: Step
  disabled?: boolean
}) {
  return (
    <button
      type="button"
      className="scale-step"
      aria-label={direction === 'in' ? 'Zoom in' : 'Zoom out'}
      onClick={() => onStep(direction)}
      disabled={disabled}
    >
      {direction === 'in' ? '+' : '−'}
    </button>
  )
}

/** A slider, for documents that scroll. */
export function PageScaleSetting({
  zoom,
  onStep,
  onChange,
}: {
  zoom: number
  onStep: Step
  onChange: (zoom: number) => void
}) {
  const percent = Math.round(zoom * 100)
  return (
    <div className="settings-group">
      <div className="settings-label-row">
        <p className="settings-label">Scale</p>
        <span className="scale-value" aria-live="polite">
          {percent}%
        </span>
      </div>
      <div className="scale-control">
        <StepButton direction="out" onStep={onStep} disabled={zoom <= PAGE_ZOOM_MIN} />
        <input
          type="range"
          className="scale-slider"
          min={PAGE_ZOOM_MIN * 100}
          max={PAGE_ZOOM_MAX * 100}
          step={1}
          value={percent}
          aria-label="Page scale"
          onChange={(event) => onChange(Number(event.target.value) / 100)}
        />
        <StepButton direction="in" onStep={onStep} disabled={zoom >= PAGE_ZOOM_MAX} />
      </div>
    </div>
  )
}

/** Fit and 100%, for sheets that pan. */
export function SheetZoomSetting({
  label,
  onStep,
  onFit,
  onReset,
}: {
  label: string
  onStep: Step
  onFit: () => void
  onReset: () => void
}) {
  return (
    <div className="settings-group">
      <div className="settings-label-row">
        <p className="settings-label">Zoom</p>
        <span className="scale-value" aria-live="polite">
          {label}
        </span>
      </div>
      <div className="scale-control">
        <StepButton direction="out" onStep={onStep} />
        <div className="segmented settings-inline-seg">
          <button type="button" className="seg" onClick={onFit}>
            Fit
          </button>
          <button type="button" className="seg" onClick={onReset}>
            100%
          </button>
        </div>
        <StepButton direction="in" onStep={onStep} />
      </div>
    </div>
  )
}
