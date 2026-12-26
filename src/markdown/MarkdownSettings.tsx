import {
  type DocumentViewMode,
  type PageSize,
  TYPE_LEADING_OPTIONS,
} from '../readerConfig'
import type { ThemePreference } from '../theme'
import { ThemePicker } from '../ui/ThemePicker'
import { PageScaleSetting } from '../ui/ZoomSettings'

const VIEW_OPTIONS: { value: DocumentViewMode; label: string }[] = [
  { value: 'continuous', label: 'Continuous' },
  { value: 'cards', label: 'Cards' },
  { value: 'paged', label: 'Pages' },
]

const PAGE_SIZE_OPTIONS: { value: PageSize; label: string }[] = [
  { value: 'A3', label: 'A3' },
  { value: 'A4', label: 'A4' },
  { value: 'A5', label: 'A5' },
]

function Choice<T extends string | number>({
  title,
  options,
  value,
  onSelect,
  className = 'segmented',
}: {
  title: string
  options: readonly { value: T; label: string }[]
  value: T
  onSelect: (value: T) => void
  className?: string
}) {
  return (
    <div className="settings-group">
      <p className="settings-label">{title}</p>
      <div className={className}>
        {options.map((option) => (
          <button
            type="button"
            key={option.label}
            className={value === option.value ? 'seg active' : 'seg'}
            onClick={() => onSelect(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
    </div>
  )
}

export function MarkdownSettings(props: {
  viewMode: DocumentViewMode
  onViewMode: (mode: DocumentViewMode) => void
  pageSize: PageSize
  onPageSize: (size: PageSize) => void
  pageZoom: number
  onPageZoom: (zoom: number) => void
  onStepZoom: (direction: 'in' | 'out') => void
  typeLeading: number
  onTypeLeading: (leading: number) => void
  themePreference: ThemePreference
  onTheme: (preference: ThemePreference) => void
}) {
  return (
    <>
      <Choice
        title="View"
        className="segmented segmented-view"
        options={VIEW_OPTIONS}
        value={props.viewMode}
        onSelect={props.onViewMode}
      />
      <Choice
        title="Page size"
        options={PAGE_SIZE_OPTIONS}
        value={props.pageSize}
        onSelect={props.onPageSize}
      />
      <PageScaleSetting
        zoom={props.pageZoom}
        onStep={props.onStepZoom}
        onChange={props.onPageZoom}
      />
      <Choice
        title="Line spacing"
        options={TYPE_LEADING_OPTIONS}
        value={props.typeLeading}
        onSelect={props.onTypeLeading}
      />
      <ThemePicker preference={props.themePreference} onSelect={props.onTheme} />
    </>
  )
}
