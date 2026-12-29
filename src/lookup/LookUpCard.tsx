import { type CSSProperties, useEffect, useRef, useState } from 'react'
import { AssistantMarkdown } from '../AssistantMarkdown'
import { loadAssistantSettings } from '../assistantConfig'
import { claudeErrorMessage } from '../claude'
import { useDismissablePopover } from '../ui/usePopover'
import {
  dictionaryErrorMessage,
  dictionaryTerm,
  lookUpTerm,
  type DictionaryEntry,
  type DictionaryGroup,
  type DictionaryResult,
  type DictionarySense,
} from './dictionary'
import { explainTerm, type LookUpRequest } from './explainTerm'

type LookUpCardProps = {
  /** What was looked up; the card points at it. */
  range: Range
  request: LookUpRequest
  onClose: () => void
}

const EDGE = 12
const GAP = 14
const CARD_WIDTH = 400
/** Below this the other side of the term is tried. */
const GOOD_HEIGHT = 420
const ENTRIES_AT_FIRST = 2
// So that what Claude says is in sight below.
const SENSES_AT_FIRST = 1
const MAX_HEIGHT = 620

type Place = { left: number; width: number; arrow: number; height: number } & (
  | { top: number; bottom?: undefined }
  | { bottom: number; top?: undefined }
)

/** Beside the term, or null when the term is out of sight. */
function placeAt(range: Range): Place | null {
  const rect = range.getBoundingClientRect()
  if ((!rect.width && !rect.height) || rect.bottom < 0 || rect.top > window.innerHeight) {
    return null
  }

  const width = Math.min(CARD_WIDTH, window.innerWidth - EDGE * 2)
  const center = Math.min(Math.max(rect.left + rect.width / 2, 0), window.innerWidth)
  const left = Math.min(Math.max(center - width / 2, EDGE), window.innerWidth - width - EDGE)
  const arrow = Math.min(Math.max(center - left, 26), width - 26)
  const above = rect.top - GAP - EDGE
  const below = window.innerHeight - rect.bottom - GAP - EDGE

  // A long selection can leave no room on either side: then over it.
  const room = Math.max(above, below, 160)
  return below >= Math.min(GOOD_HEIGHT, room)
    ? { left, width, arrow, height: Math.min(below, MAX_HEIGHT), top: rect.bottom + GAP }
    : {
        left,
        width,
        arrow,
        height: Math.min(room, MAX_HEIGHT),
        bottom: Math.min(window.innerHeight - rect.top + GAP, window.innerHeight - room - EDGE),
      }
}

/** Follows the term through scrolling, panning and zooming. */
function usePlace(range: Range, onClose: () => void) {
  const [place, setPlace] = useState(() => placeAt(range))
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    let frame = 0
    let last = ''
    const follow = () => {
      const next = placeAt(range)
      if (!next) {
        onCloseRef.current()
        return
      }
      const key = JSON.stringify(next)
      if (key !== last) {
        last = key
        setPlace(next)
      }
      frame = requestAnimationFrame(follow)
    }
    follow()
    return () => cancelAnimationFrame(frame)
  }, [range])

  return place
}

function Entry({ entry, senses }: { entry: DictionaryEntry; senses: DictionarySense[] }) {
  return (
    <div className="look-up-entry">
      <p className="look-up-word">
        <strong>{entry.word}</strong>
        {entry.pronunciation ? <span className="look-up-ipa">| {entry.pronunciation} |</span> : null}
        <span className="look-up-kind">{entry.partOfSpeech}</span>
      </p>
      <ol
        className={
          entry.senses.length > 1 ? 'look-up-senses look-up-numbered' : 'look-up-senses'
        }
      >
        {senses.map((sense, index) => (
          <li key={index}>
            {sense.labels ? <span className="look-up-labels">{sense.labels} </span> : null}
            {sense.definition}
            {sense.example ? <span className="look-up-example"> {sense.example}</span> : null}
          </li>
        ))}
      </ol>
    </div>
  )
}

function Group({ group }: { group: DictionaryGroup }) {
  const [all, setAll] = useState(false)
  const entries = all ? group.entries : group.entries.slice(0, ENTRIES_AT_FIRST)
  const more =
    entries.length < group.entries.length ||
    entries.some((entry) => entry.senses.length > SENSES_AT_FIRST)

  return (
    <section>
      <h2>{group.title}</h2>
      {entries.map((entry, index) => (
        <Entry
          key={index}
          entry={entry}
          senses={all ? entry.senses : entry.senses.slice(0, SENSES_AT_FIRST)}
        />
      ))}
      {more && !all ? (
        <button type="button" className="look-up-more" onClick={() => setAll(true)}>
          more
        </button>
      ) : null}
    </section>
  )
}

function DictionarySection({ text }: { text: string }) {
  const term = dictionaryTerm(text)
  const [result, setResult] = useState<DictionaryResult | null | undefined>(undefined)
  const [error, setError] = useState('')
  const [showOthers, setShowOthers] = useState(false)

  useEffect(() => {
    if (!term) {
      return
    }
    let current = true
    lookUpTerm(term).then(
      (found) => current && setResult(found),
      (failure: unknown) => current && setError(dictionaryErrorMessage(failure)),
    )
    return () => {
      current = false
    }
  }, [term])

  if (!term) {
    return null
  }
  if (!result) {
    return (
      <section>
        <h2>Dictionary</h2>
        <p className="look-up-note" role="status">
          {error || (result === null ? `No entry for “${term}”.` : 'Looking up…')}
        </p>
      </section>
    )
  }

  // Nothing in the reader's languages: then whatever there is.
  const others = showOthers || result.groups.length === 0 ? result.others : []
  return (
    <>
      {[...result.groups, ...others].map((group) => (
        <Group key={group.code} group={group} />
      ))}
      <p className="look-up-source">
        {result.others.length > others.length ? (
          <button type="button" className="look-up-more" onClick={() => setShowOthers(true)}>
            {result.others.length === 1
              ? `Also in ${result.others[0].title}`
              : `In ${result.others.length} other languages`}
          </button>
        ) : null}
        {result.sourceUrl ? (
          <a href={result.sourceUrl} target="_blank" rel="noopener noreferrer">
            Wiktionary
          </a>
        ) : (
          <span>Wiktionary</span>
        )}
      </p>
    </>
  )
}

function ClaudeSection({ request }: { request: LookUpRequest }) {
  const [answer, setAnswer] = useState('')
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    let text = ''
    explainTerm(loadAssistantSettings().claude, request, {
      signal: controller.signal,
      onToken: (token) => {
        text += token
        setAnswer(text)
      },
    }).then(
      () => setDone(true),
      (failure: unknown) => {
        if (!controller.signal.aborted) {
          setError(claudeErrorMessage(failure))
          setDone(true)
        }
      },
    )
    return () => controller.abort()
  }, [request])

  return (
    <section aria-busy={!done}>
      <h2>In this document</h2>
      <div className="look-up-answer" aria-live="polite">
        {answer ? (
          <AssistantMarkdown content={answer} sections={[]} onNavigateToSection={() => {}} />
        ) : null}
        {!answer && !error ? <p className="look-up-note">Claude is reading…</p> : null}
        {error ? <p className="look-up-note">{error}</p> : null}
      </div>
    </section>
  )
}

/**
 * What a term means: from a dictionary, and from Claude when there is a key,
 * who has read how the document uses it.
 */
export function LookUpCard({ range, request, onClose }: LookUpCardProps) {
  const cardRef = useRef<HTMLDivElement | null>(null)
  const place = usePlace(range, onClose)
  const [hasKey] = useState(() => Boolean(loadAssistantSettings().claude.apiKey.trim()))
  useDismissablePopover(cardRef, true, onClose)

  useEffect(() => {
    cardRef.current?.focus({ preventScroll: true })
  }, [])

  if (!place) {
    return null
  }

  const style = {
    left: place.left,
    top: place.top,
    bottom: place.bottom,
    width: place.width,
    '--look-up-height': `${place.height}px`,
    '--look-up-arrow': `${place.arrow}px`,
  } as CSSProperties

  return (
    <div
      ref={cardRef}
      className={place.top === undefined ? 'look-up look-up-above' : 'look-up'}
      role="dialog"
      aria-label={`Look up “${request.term}”`}
      tabIndex={-1}
      style={style}
    >
      <div className="look-up-glass" />
      <div className="look-up-arrow" />
      <div className="look-up-content">
        <DictionarySection text={request.term} />
        {hasKey ? <ClaudeSection request={request} /> : null}
        {!hasKey && !dictionaryTerm(request.term) ? (
          <p className="look-up-note">
            This is too long for the dictionary. Select a word or a short phrase.
          </p>
        ) : null}
      </div>
    </div>
  )
}
