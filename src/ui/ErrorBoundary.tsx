import { Component, type ReactNode } from 'react'

type ErrorBoundaryProps = {
  onHome: () => void
  children: ReactNode
}

/** Keeps one document that cannot be shown from taking the app down. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, { error: unknown }> {
  state: { error: unknown } = { error: null }

  static getDerivedStateFromError(error: unknown) {
    return { error }
  }

  render() {
    if (this.state.error === null) {
      return this.props.children
    }

    const { error } = this.state
    return (
      <div className="reader-root">
        <div className="pdf-loading-shell" role="alert">
          <p>This document could not be shown.</p>
          <p className="reader-error-detail">
            {error instanceof Error ? error.message : String(error)}
          </p>
          <button type="button" className="home-add-button" onClick={this.props.onHome}>
            Back to library
          </button>
        </div>
      </div>
    )
  }
}
