export type ClaudeConfig = {
  apiKey: string
  model: string
}

export type AssistantSettings = {
  claude: ClaudeConfig
}

/** The first one is the default. */
export const CLAUDE_MODELS = [
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 — fast, cheapest' },
  { id: 'claude-sonnet-5-6', label: 'Claude Sonnet 5.6' },
  { id: 'claude-opus-5-6', label: 'Claude Opus 5.6 — most thorough' },
] as const

const API_KEY = 'mdv-claude-api-key'
const MODEL_KEY = 'mdv-claude-model'

/** A stored model that is no longer offered falls back to the default. */
function knownModel(id: string | null) {
  return CLAUDE_MODELS.find((model) => model.id === id)?.id ?? CLAUDE_MODELS[0].id
}

export function loadAssistantSettings(): AssistantSettings {
  try {
    return {
      claude: {
        apiKey: localStorage.getItem(API_KEY) ?? '',
        model: knownModel(localStorage.getItem(MODEL_KEY)),
      },
    }
  } catch {
    return { claude: { apiKey: '', model: CLAUDE_MODELS[0].id } }
  }
}

export function persistAssistantSettings({ claude }: AssistantSettings) {
  try {
    localStorage.setItem(API_KEY, claude.apiKey.trim())
    localStorage.setItem(MODEL_KEY, claude.model)
  } catch {
    // ignore persistence errors
  }
}
