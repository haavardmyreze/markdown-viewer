import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import {
  CLAUDE_MODELS,
  loadAssistantSettings,
  persistAssistantSettings,
  type AssistantSettings,
  type ClaudeConfig,
} from './assistantConfig'
import { AssistantMarkdown } from './AssistantMarkdown'
import { claudeErrorMessage, listClaudeModels, streamClaudeChat } from './claude'
import { ContextMeter } from './ContextMeter'
import {
  CLAUDE_MAX_CONTEXT_CHARS,
  computeContextUsage,
  fitChatHistoryToBudget,
  messageChars,
} from './contextBudget'
import {
  buildQuestion,
  buildSystemPrompt,
  getDocumentContextInfo,
} from './documentChunks'
import { type SectionRef } from './headings'
import {
  extractReferencedSections,
  formatSectionLinkGuide,
  MAX_ASSISTANT_FOOTER_SECTIONS,
} from './sectionLinks'

type DocAssistantProps = {
  open: boolean
  onClose: () => void
  markdown: string
  fileName: string
  sections: SectionRef[]
  onNavigateToSection: (id: string) => void
  /**
   * Text to place in the input (e.g. a quoted selection), once per tick.
   * `autoSend` submits it immediately (used for a fully-formed query, e.g.
   * from the command palette) instead of leaving it for the user to finish
   * and send themselves (e.g. a quoted passage awaiting a question).
   */
  prefill?: { text: string; tick: number; autoSend?: boolean } | null
}

type AssistantMessage = {
  role: 'user' | 'assistant'
  content: string
  relatedSections?: SectionRef[]
  truncated?: boolean
}

function DocAssistant({
  open,
  onClose,
  markdown,
  fileName,
  sections,
  onNavigateToSection,
  prefill,
}: DocAssistantProps) {
  const [messages, setMessages] = useState<AssistantMessage[]>([])
  const [input, setInput] = useState('')
  const lastPrefillTickRef = useRef(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [settings, setSettings] = useState<AssistantSettings>(() => loadAssistantSettings())
  const [connectionState, setConnectionState] = useState<
    'idle' | 'checking' | 'ok' | 'error'
  >('idle')
  const [showSetup, setShowSetup] = useState(false)

  const contextMaxChars = CLAUDE_MAX_CONTEXT_CHARS

  const contextInfo = useMemo(() => getDocumentContextInfo(markdown), [markdown])
  // Only built while the panel is open: for a book it is a lot of text.
  const systemPrompt = useMemo(
    () => (open ? buildSystemPrompt(fileName, markdown, formatSectionLinkGuide(sections)) : ''),
    [open, fileName, markdown, sections],
  )

  const messagesEndRef = useRef<HTMLDivElement | null>(null)

  // Drop prefilled text into the input — a quoted passage from the
  // selection menu waits for the user to finish and send it; a fully-formed
  // query from the command palette sends immediately (autoSend), so asking
  // there is one click instead of two.
  useEffect(() => {
    if (!open || !prefill || prefill.tick === lastPrefillTickRef.current) {
      return
    }
    lastPrefillTickRef.current = prefill.tick
    setInput(prefill.text)
    if (prefill.autoSend) {
      void runQuery(prefill.text)
    }
    // Only a new prefill may send; runQuery changes with every message.
    // oxlint-disable-next-line react-hooks/exhaustive-deps
  }, [open, prefill])
  const messagesRef = useRef<HTMLDivElement | null>(null)
  const panelRef = useRef<HTMLElement | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const assistantReady = connectionState === 'ok' && Boolean(settings.claude.apiKey.trim())

  useEffect(() => () => abortRef.current?.abort(), [])

  useEffect(() => {
    if (!open) {
      abortRef.current?.abort()
      setLoading(false)
      return
    }

    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [open, messages, loading])

  useEffect(() => {
    if (!open) {
      return
    }

    const panel = panelRef.current
    const messagesEl = messagesRef.current
    if (!panel || !messagesEl) {
      return
    }

    const onWheel = (event: WheelEvent) => {
      const target = event.target as HTMLElement | null
      const field = target?.closest('textarea, input, select') as HTMLElement | null

      if (field && field.scrollHeight > field.clientHeight) {
        const atTop = field.scrollTop <= 0
        const atBottom = field.scrollTop + field.clientHeight >= field.scrollHeight - 1
        const scrollingUp = event.deltaY < 0
        const scrollingDown = event.deltaY > 0

        if ((scrollingUp && !atTop) || (scrollingDown && !atBottom)) {
          return
        }
      }

      event.preventDefault()
      event.stopPropagation()
      messagesEl.scrollTop += event.deltaY
    }

    panel.addEventListener('wheel', onWheel, { passive: false })
    return () => panel.removeEventListener('wheel', onWheel)
  }, [open])

  useEffect(() => {
    if (!open) {
      return
    }

    const needsSetup = connectionState === 'error' || !settings.claude.apiKey.trim()

    if (needsSetup) {
      setShowSetup(true)
    }
  }, [open, connectionState, settings.claude.apiKey])

  useEffect(() => {
    if (!open) {
      return
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    document.addEventListener('keydown', onKeyDown)
    return () => document.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  const persistSettings = (next: AssistantSettings) => {
    setSettings(next)
    persistAssistantSettings(next)
  }

  const updateClaude = (claude: ClaudeConfig) => {
    persistSettings({ ...settings, claude })
  }

  const testConnection = useCallback(async (claude: ClaudeConfig) => {
    setError('')
    if (!claude.apiKey.trim()) {
      setConnectionState('idle')
      return
    }

    setConnectionState('checking')
    try {
      const available = await listClaudeModels(claude)
      if (!available.includes(claude.model)) {
        throw new Error(
          'The chosen model is not available for this API key. Pick another in connection settings.',
        )
      }
      setConnectionState('ok')
    } catch (connectionError) {
      setConnectionState('error')
      setError(claudeErrorMessage(connectionError))
    }
  }, [])

  // On opening, and when a setting has been changed: not on every keystroke
  // in the key field.
  const settingsRef = useRef(settings)
  settingsRef.current = settings
  useEffect(() => {
    if (open) {
      void testConnection(settingsRef.current.claude)
    }
  }, [open, testConnection])

  const contextUsage = useMemo(() => {
    const history = messages.filter((message) => message.content.trim())
    return computeContextUsage(
      {
        systemChars: systemPrompt.length,
        history,
        draftQuestion: input,
      },
      contextMaxChars,
    )
  }, [contextMaxChars, systemPrompt, input, messages])

  const appendAssistantToken = (assistantText: string) => {
    setMessages((current) => {
      const next = [...current]
      const last = next[next.length - 1]
      next[next.length - 1] = {
        ...last,
        role: 'assistant',
        content: assistantText,
      }
      return next
    })
  }

  const runQuery = async (rawQuestion: string) => {
    const question = rawQuestion.trim()
    if (!question || loading) {
      return
    }

    if (!settings.claude.apiKey.trim()) {
      setError('Enter your Anthropic API key in connection settings.')
      setShowSetup(true)
      return
    }

    const previousQuestion = messages.findLast((message) => message.role === 'user')?.content
    const sentQuestion = buildQuestion(markdown, question, previousQuestion)

    const requestUsage = computeContextUsage(
      {
        systemChars: systemPrompt.length,
        // Older messages make way when space runs out.
        history: [],
        draftQuestion: sentQuestion,
      },
      contextMaxChars,
    )
    if (requestUsage.isOverBudget) {
      setError(
        'This question would exceed the context window. Shorten your message or start fresh on a smaller topic.',
      )
      return
    }

    setInput('')
    setError('')
    setLoading(true)

    const userMessage: AssistantMessage = { role: 'user', content: question }
    setMessages((current) => [...current, userMessage])

    const controller = new AbortController()
    abortRef.current = controller

    let assistantText = ''
    setMessages((current) => [
      ...current,
      { role: 'assistant', content: '' },
    ])

    const reservedChars = messageChars(systemPrompt) + messageChars(sentQuestion)
    const { messages: priorMessages } = fitChatHistoryToBudget(
      messages.filter((message) => message.content.trim()),
      reservedChars,
      contextMaxChars,
    )

    const chatHistory = priorMessages.map((message) => ({
      role: message.role,
      content: message.content,
    }))

    try {
      const { truncated } = await streamClaudeChat(
        settings.claude,
        systemPrompt,
        [...chatHistory, { role: 'user', content: sentQuestion }],
        {
          signal: controller.signal,
          onToken: (token) => {
            assistantText += token
            appendAssistantToken(assistantText)
          },
        },
      )

      const relatedSections = extractReferencedSections(assistantText, sections).slice(
        0,
        MAX_ASSISTANT_FOOTER_SECTIONS,
      )

      setMessages((current) => {
        const next = [...current]
        const last = next[next.length - 1]
        if (last?.role === 'assistant') {
          next[next.length - 1] = {
            ...last,
            relatedSections,
            truncated,
          }
        }
        return next
      })
    } catch (sendError) {
      setMessages((current) => {
        if (
          current.length > 0 &&
          current[current.length - 1].role === 'assistant' &&
          !current[current.length - 1].content
        ) {
          return current.slice(0, -1)
        }
        return current
      })
      setError(claudeErrorMessage(sendError))
    } finally {
      if (abortRef.current === controller) {
        setLoading(false)
        abortRef.current = null
      }
    }
  }

  const sendMessage = (event: FormEvent) => {
    event.preventDefault()
    void runQuery(input)
  }

  if (!open) {
    return null
  }

  const connectionLabel =
    connectionState === 'checking'
      ? 'Checking connection…'
      : connectionState === 'ok'
        ? 'Connected'
        : connectionState === 'error'
          ? 'Not connected'
          : 'Connection not checked'

  const checkingLabel = 'Checking Claude connection…'

  const setupPlaceholder = 'Add your API key above to start asking questions…'

  return (
    <aside
      ref={panelRef}
      className="assistant-panel"
      role="dialog"
      aria-label="Document assistant"
    >
      <header className="assistant-header">
        <h2 className="assistant-title">Document assistant</h2>
        <div className="assistant-header-actions">
          <button
            type="button"
            className={
              showSetup
                ? 'icon-button assistant-conn-button active'
                : 'icon-button assistant-conn-button'
            }
            aria-label="Connection settings"
            aria-expanded={showSetup}
            onClick={() => setShowSetup((value) => !value)}
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 22v-5" />
              <path d="M9 8V2" />
              <path d="M15 8V2" />
              <path d="M6 12H2" />
              <path d="M22 12h-4" />
              <path d="M12 6a2 2 0 0 0-2 2v2a6 6 0 0 0 6 6 6 6 0 0 0 6-6v-2a2 2 0 0 0-2-2z" />
            </svg>
            <span
              className={
                assistantReady
                  ? 'assistant-conn-dot assistant-conn-dot-ok'
                  : connectionState === 'error'
                    ? 'assistant-conn-dot assistant-conn-dot-error'
                    : 'assistant-conn-dot'
              }
            />
          </button>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="M18 6L6 18" />
              <path d="M6 6l12 12" />
            </svg>
          </button>
        </div>
      </header>

      {showSetup ? (
        <div className="assistant-setup-popover">
          <p className="assistant-setup-status">{connectionLabel}</p>

          <label className="assistant-field">
            <span>API key</span>
            <input
              type="password"
              value={settings.claude.apiKey}
              onChange={(event) =>
                updateClaude({ ...settings.claude, apiKey: event.target.value })
              }
              onBlur={() => void testConnection(settings.claude)}
              placeholder="sk-ant-…"
              autoComplete="off"
            />
          </label>
          <label className="assistant-field">
            <span>Model</span>
            <select
              value={settings.claude.model}
              onChange={(event) => {
                const claude = { ...settings.claude, model: event.target.value }
                updateClaude(claude)
                void testConnection(claude)
              }}
            >
              {CLAUDE_MODELS.map((model) => (
                <option key={model.id} value={model.id}>
                  {model.label}
                </option>
              ))}
            </select>
          </label>
          <button type="button" className="assistant-test" onClick={() => void testConnection(settings.claude)}>
            Test connection
          </button>
          <p className="assistant-hint">
            Get an API key from{' '}
            <a href="https://console.anthropic.com/" target="_blank" rel="noopener noreferrer">
              console.anthropic.com
            </a>
            . It is kept in this browser. Your questions and the document&apos;s text go
            straight to Anthropic and are billed to that key.
          </p>

          <div className="assistant-context-info">
            <span className="assistant-context-label">Document context</span>
            <p className="assistant-context-summary">{contextInfo.summary}</p>
            <p className="assistant-context-detail">{contextInfo.detail}</p>
          </div>
        </div>
      ) : null}

      <div className="assistant-messages" ref={messagesRef}>
        {!assistantReady && connectionState !== 'checking' ? (
          <div className="assistant-setup-guide">
            <h3>Connect Claude to get started</h3>
            <p>
              Use Anthropic&apos;s Claude API for cloud-powered answers about this document.
              Your API key stays in the browser on this machine.
            </p>
            <ol className="assistant-setup-steps">
              <li>
                <strong>Get an API key</strong>
                <span>
                  Sign in at{' '}
                  <a
                    href="https://console.anthropic.com/"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    console.anthropic.com
                  </a>{' '}
                  and create an API key.
                </span>
              </li>
              <li>
                <strong>Add your key</strong>
                <span>
                  Click the connection icon, paste your API key and pick a model.
                </span>
              </li>
            </ol>
            {connectionState === 'error' && error ? (
              <p className="assistant-error">{error}</p>
            ) : null}
            <button type="button" className="assistant-test" onClick={() => void testConnection(settings.claude)}>
              Test connection
            </button>
          </div>
        ) : connectionState === 'checking' && messages.length === 0 ? (
          <p className="assistant-empty">{checkingLabel}</p>
        ) : messages.length === 0 ? (
          <div className="assistant-empty">
            <p>Ask anything about this document.</p>
            <div className="assistant-suggestions">
              {[
                'What is this document about?',
                'Summarize the key points',
                'What are the main topics?',
              ].map((suggestion) => (
                <button
                  key={suggestion}
                  type="button"
                  className="assistant-suggestion"
                  disabled={loading}
                  onClick={() => setInput(suggestion)}
                >
                  {suggestion}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((message, index) => (
            <div
              key={`${message.role}-${index}`}
              className={
                message.role === 'user'
                  ? 'assistant-message assistant-message-user'
                  : 'assistant-message assistant-message-assistant'
              }
            >
              {message.role === 'assistant' ? (
                <div className="assistant-message-body">
                  {message.content ? (
                    <AssistantMarkdown
                      content={message.content}
                      sections={sections}
                      onNavigateToSection={onNavigateToSection}
                    />
                  ) : loading && index === messages.length - 1 ? (
                    <span className="assistant-typing">Thinking…</span>
                  ) : null}
                </div>
              ) : (
                message.content
              )}

              {message.truncated ? (
                <p className="assistant-empty">
                  The answer reached its length limit. Ask Claude to continue.
                </p>
              ) : null}

              {message.role === 'assistant' &&
              message.relatedSections &&
              message.relatedSections.length > 0 &&
              message.content ? (
                <div className="assistant-section-links">
                  <span className="assistant-section-links-label">
                    {message.relatedSections.length === 1 ? 'Go to section' : 'Go to sections'}
                  </span>
                  {message.relatedSections.map((section) => (
                    <button
                      key={section.id}
                      type="button"
                      className="assistant-section-link"
                      onClick={() => onNavigateToSection(section.id)}
                    >
                      {section.text}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          ))
        )}
        <div ref={messagesEndRef} />
      </div>

      {error && assistantReady ? <p className="assistant-error">{error}</p> : null}

      <form className="assistant-form" onSubmit={sendMessage}>
        <textarea
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={
            assistantReady ? 'Ask about this document…' : setupPlaceholder
          }
          rows={3}
          disabled={loading || !assistantReady}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey) {
              event.preventDefault()
              void sendMessage(event)
            }
          }}
        />
        <div className="assistant-form-actions">
          {assistantReady ? <ContextMeter percent={contextUsage.percent} /> : null}
          <button
            type="submit"
            className="assistant-send"
            disabled={
              loading ||
              !input.trim() ||
              !assistantReady
            }
          >
            {loading ? 'Thinking…' : 'Send'}
          </button>
        </div>
      </form>
    </aside>
  )
}

export default DocAssistant
