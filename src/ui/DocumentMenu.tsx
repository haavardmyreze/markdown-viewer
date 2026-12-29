import { type RefObject, useCallback, useEffect, useRef, useState } from 'react'
import type { LookUpRequest } from '../lookup/explainTerm'
import { LookUpCard } from '../lookup/LookUpCard'
import { passageAround } from '../lookup/passage'
import { rangeContainsPoint, wordRangeAtPoint } from '../lookup/wordAtPoint'
import { ContextMenu } from './ContextMenu'
import { SelectionMenu } from './SelectionMenu'

type DocumentMenuProps = {
  /** The menus only answer to text inside this element. */
  scopeRef: RefObject<HTMLElement | null>
  disabled?: boolean
  fileName: string
  /** Asked for when something is looked up: a book takes a while to put together. */
  getDocumentText: () => string
  onAsk: (text: string) => void
  onComment?: () => void
}

/** Longer than this there is nothing to look up. */
const MAX_LOOK_UP_CHARS = 300
/** The browser's own menu has more to offer on these. */
const NATIVE_MENU = 'a[href], button, input, textarea, select, img, video, [contenteditable="true"]'

const shorten = (text: string) => (text.length > 24 ? `${text.slice(0, 22).trimEnd()}…` : text)

/**
 * What can be done with text in a document: a small bar over a selection, and
 * a menu on right-click, which picks the word under the pointer when nothing
 * is selected there. Shift and right-click gives the browser's own menu.
 */
export function DocumentMenu({
  scopeRef,
  disabled,
  fileName,
  getDocumentText,
  onAsk,
  onComment,
}: DocumentMenuProps) {
  const [menu, setMenu] = useState<{ x: number; y: number; text: string } | null>(null)
  const [lookUp, setLookUp] = useState<{ range: Range; request: LookUpRequest } | null>(null)
  const pointerRef = useRef('mouse')
  const closeMenu = useCallback(() => setMenu(null), [])
  const closeLookUp = useCallback(() => setLookUp(null), [])

  useEffect(() => {
    if (disabled) {
      setMenu(null)
      setLookUp(null)
      return
    }

    const onPointerDown = (event: PointerEvent) => {
      pointerRef.current = event.pointerType
    }
    const onContextMenu = (event: MouseEvent) => {
      const target = event.target
      if (
        event.shiftKey ||
        // A long press selects text on a phone, with a menu of its own.
        pointerRef.current === 'touch' ||
        !(target instanceof Element) ||
        !scopeRef.current?.contains(target) ||
        target.closest(NATIVE_MENU)
      ) {
        return
      }

      const selection = window.getSelection()
      const selected =
        selection && !selection.isCollapsed && selection.rangeCount > 0
          ? selection.getRangeAt(0)
          : null
      if (!selected || !rangeContainsPoint(selected, event.clientX, event.clientY)) {
        const word = wordRangeAtPoint(event.clientX, event.clientY)
        if (!word || !selection) {
          return
        }
        selection.removeAllRanges()
        selection.addRange(word)
      }

      const text = selection!.toString().trim()
      if (text) {
        event.preventDefault()
        setLookUp(null)
        setMenu({ x: event.clientX, y: event.clientY, text })
      }
    }

    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('contextmenu', onContextMenu)
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('contextmenu', onContextMenu)
    }
  }, [disabled, scopeRef])

  const openLookUp = (text: string) => {
    const selection = window.getSelection()
    const scope = scopeRef.current
    if (!scope || !selection || selection.rangeCount === 0) {
      return
    }
    const range = selection.getRangeAt(0).cloneRange()
    setLookUp({
      range,
      request: {
        term: text.replace(/\s+/g, ' '),
        passage: passageAround(range, scope),
        fileName,
        documentText: getDocumentText(),
      },
    })
  }

  const actionsFor = (text: string) => [
    ...(text.length <= MAX_LOOK_UP_CHARS
      ? [{ id: 'look-up', label: 'Look up', onRun: openLookUp }]
      : []),
    ...(onComment ? [{ id: 'comment', label: 'Comment', onRun: onComment }] : []),
    { id: 'ask', label: 'Ask', onRun: onAsk },
    {
      id: 'copy',
      label: 'Copy',
      onRun: (copied: string) => {
        void navigator.clipboard?.writeText(copied)
      },
    },
  ]

  return (
    <>
      <SelectionMenu
        scopeRef={scopeRef}
        disabled={disabled || menu !== null || lookUp !== null}
        actionsFor={actionsFor}
      />
      {menu ? (
        <ContextMenu
          key={`${menu.x},${menu.y}`}
          x={menu.x}
          y={menu.y}
          onClose={closeMenu}
          items={actionsFor(menu.text).map(({ id, label, onRun }) => ({
            id,
            label: id === 'look-up' ? `Look up “${shorten(menu.text)}”` : label,
            onRun: () => onRun(menu.text),
          }))}
        />
      ) : null}
      {lookUp ? <LookUpCard {...lookUp} onClose={closeLookUp} /> : null}
    </>
  )
}
