import { flushSync } from 'react-dom'

export type PendingViewTransition = {
  finished: Promise<void>
}

/**
 * Run a state change inside a View Transition (soft cross-fade) when the
 * browser supports it and the user hasn't asked for reduced motion. Returns
 * the transition's `finished` promise so callers can key transient
 * `view-transition-name` cleanup off it (see App.tsx's navigate) — a name
 * that lingers on a large/scrollable element would make every *later*,
 * unrelated transition (theme switch, going back) pay to re-snapshot it.
 */
export function withViewTransition(
  apply: () => void,
  /** Runs once `apply` is on screen, before the browser captures the new view. */
  onApplied?: () => void,
): PendingViewTransition | undefined {
  const reducedMotion =
    window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false

  const doc = document as Document & {
    startViewTransition?: (
      callback: () => void,
    ) => PendingViewTransition & { ready: Promise<void> }
  }

  if (!reducedMotion && typeof doc.startViewTransition === 'function') {
    const transition = doc.startViewTransition(() => {
      flushSync(apply)
      onApplied?.()
    })
    // Rejects when a newer transition takes over, which needs no handling.
    transition.ready.catch(() => {})
    return transition
  }

  apply()
  return undefined
}
