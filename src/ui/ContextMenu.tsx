import { type KeyboardEvent, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useDismissablePopover } from './usePopover'

export type ContextMenuItem = { id: string; label: string; onRun: () => void }

type ContextMenuProps = {
  x: number
  y: number
  items: ContextMenuItem[]
  onClose: () => void
}

/** A menu where the pointer is, kept inside the window. */
export function ContextMenu({ x, y, items, onClose }: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null)
  const [position, setPosition] = useState({ left: x, top: y })
  useDismissablePopover(menuRef, true, onClose)

  useLayoutEffect(() => {
    const menu = menuRef.current!
    const { offsetWidth, offsetHeight } = menu
    setPosition({
      left: Math.max(8, Math.min(x, window.innerWidth - offsetWidth - 8)),
      top: y + offsetHeight + 8 > window.innerHeight ? Math.max(8, y - offsetHeight) : y,
    })
    menu.focus({ preventScroll: true })
  }, [x, y])

  useEffect(() => {
    window.addEventListener('scroll', onClose, { capture: true, passive: true })
    window.addEventListener('wheel', onClose, { passive: true })
    window.addEventListener('resize', onClose)
    window.addEventListener('blur', onClose)
    return () => {
      window.removeEventListener('scroll', onClose, { capture: true })
      window.removeEventListener('wheel', onClose)
      window.removeEventListener('resize', onClose)
      window.removeEventListener('blur', onClose)
    }
  }, [onClose])

  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (event.key === 'Tab') {
      onClose()
    } else if (step) {
      event.preventDefault()
      event.stopPropagation()
      const buttons = [...menuRef.current!.querySelectorAll('button')]
      const at = buttons.indexOf(document.activeElement as HTMLButtonElement)
      const next = at === -1 && step === -1 ? buttons.length - 1 : at + step
      buttons[(next + buttons.length) % buttons.length].focus()
    }
  }

  return (
    <div
      ref={menuRef}
      className="context-menu"
      role="menu"
      tabIndex={-1}
      style={position}
      onKeyDown={onKeyDown}
      onContextMenu={(event) => event.preventDefault()}
    >
      {items.map((item) => (
        <button
          key={item.id}
          type="button"
          role="menuitem"
          // Keeps the selection the menu is about.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => {
            onClose()
            item.onRun()
          }}
        >
          {item.label}
        </button>
      ))}
    </div>
  )
}
