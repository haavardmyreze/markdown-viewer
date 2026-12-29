import type { ClaudeConfig } from './assistantConfig'

// Called straight from the browser, which the API allows when asked to by
// header. The key and the document go to Anthropic and nowhere else.
const CLAUDE_API = 'https://api.anthropic.com/v1'
const ANTHROPIC_VERSION = '2023-06-01'
/** Includes the model's thinking, which comes out of the same allowance. */
const MAX_TOKENS = 16_000

export type ClaudeChatMessage = {
  role: 'user' | 'assistant'
  content: string
}

type StreamHandlers = {
  onToken: (token: string) => void
  signal?: AbortSignal
  /** How much thought to give it. The model's own default when left out. */
  effort?: 'low' | 'medium' | 'high'
}

export type ClaudeReply = {
  /** The answer ran into the length limit. */
  truncated: boolean
}

export class ClaudeApiError extends Error {
  readonly type: string

  constructor(type: string, message: string) {
    super(message)
    this.name = 'ClaudeApiError'
    this.type = type
  }
}

type ErrorBody = { error?: { type?: string; message?: string } }

async function responseError(response: Response) {
  const text = await response.text().catch(() => '')
  try {
    const { error } = JSON.parse(text) as ErrorBody
    if (error?.message) {
      return new ClaudeApiError(error.type ?? '', error.message)
    }
  } catch {
    // not JSON
  }
  return new ClaudeApiError('', `The Claude API returned an error (${response.status}).`)
}

export function claudeErrorMessage(error: unknown) {
  if (error instanceof DOMException && error.name === 'AbortError') {
    return 'Request cancelled.'
  }

  if (error instanceof TypeError) {
    return 'Could not reach the Claude API. Check your connection, and that nothing is blocking api.anthropic.com.'
  }

  if (error instanceof ClaudeApiError) {
    switch (error.type) {
      case 'authentication_error':
        return 'Invalid API key. Check your key at console.anthropic.com and try again.'
      case 'not_found_error':
        return 'That Claude model is not available for this API key. Pick another in connection settings.'
      case 'rate_limit_error':
        return 'Too many requests for this API key right now. Wait a moment and try again.'
      case 'overloaded_error':
        return 'Claude is overloaded right now. Try again in a moment.'
    }
  }

  return error instanceof Error ? error.message : 'Something went wrong talking to Claude.'
}

function requestHeaders(apiKey: string) {
  return {
    'x-api-key': apiKey,
    'anthropic-version': ANTHROPIC_VERSION,
    'anthropic-dangerous-direct-browser-access': 'true',
  }
}

/** Ids of the models this key can use. Fails when the key is not valid. */
export async function listClaudeModels(config: ClaudeConfig): Promise<string[]> {
  const apiKey = config.apiKey.trim()
  if (!apiKey) {
    throw new Error('Enter your Anthropic API key.')
  }

  const response = await fetch(`${CLAUDE_API}/models?limit=1000`, {
    headers: requestHeaders(apiKey),
  })
  if (!response.ok) {
    throw await responseError(response)
  }

  const { data = [] } = (await response.json()) as { data?: { id?: string }[] }
  return data.flatMap((model) => (model.id ? [model.id] : []))
}

type StreamEvent = ErrorBody & {
  type?: string
  delta?: { type?: string; text?: string; stop_reason?: string | null }
}

async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamEvent> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''

  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) {
        return
      }

      buffer += decoder.decode(value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''

      // Each event is one `data:` line, and its JSON repeats the event name.
      for (const line of lines) {
        if (line.startsWith('data:')) {
          yield JSON.parse(line.slice(5)) as StreamEvent
        }
      }
    }
  } finally {
    reader.cancel().catch(() => {})
  }
}

export async function streamClaudeChat(
  config: ClaudeConfig,
  systemPrompt: string,
  messages: ClaudeChatMessage[],
  handlers: StreamHandlers,
): Promise<ClaudeReply> {
  const apiKey = config.apiKey.trim()
  if (!apiKey) {
    throw new Error('Enter your Anthropic API key in connection settings.')
  }

  const response = await fetch(`${CLAUDE_API}/messages`, {
    method: 'POST',
    headers: { ...requestHeaders(apiKey), 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: config.model,
      max_tokens: MAX_TOKENS,
      stream: true,
      // The document is in here; caching it makes follow-ups cheap and quick.
      system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
      messages,
      ...(handlers.effort ? { output_config: { effort: handlers.effort } } : {}),
    }),
    signal: handlers.signal,
  })

  if (!response.ok) {
    throw await responseError(response)
  }
  if (!response.body) {
    throw new Error('Claude returned an empty response.')
  }

  let stopReason: string | null = null
  for await (const event of readEvents(response.body)) {
    if (event.type === 'error') {
      throw new ClaudeApiError(event.error?.type ?? '', event.error?.message ?? 'Claude stopped with an error.')
    }
    if (event.type === 'content_block_delta' && event.delta?.type === 'text_delta') {
      handlers.onToken(event.delta.text ?? '')
    }
    if (event.type === 'message_delta') {
      stopReason = event.delta?.stop_reason ?? stopReason
    }
  }

  if (stopReason === null) {
    throw new Error('The connection was lost before the answer was complete.')
  }
  if (stopReason === 'refusal') {
    throw new Error('Claude declined to answer this question.')
  }

  return { truncated: stopReason === 'max_tokens' }
}
