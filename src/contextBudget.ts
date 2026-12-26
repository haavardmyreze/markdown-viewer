/** Document, conversation and question together: about 150,000 tokens. */
export const CLAUDE_MAX_CONTEXT_CHARS = 500_000

const MESSAGE_OVERHEAD_CHARS = 24

export function formatCharCount(chars: number) {
  if (chars < 1000) {
    return `${chars} characters`
  }
  const thousands = chars / 1000
  if (thousands >= 10) {
    return `${Math.round(thousands)}k characters`
  }
  return `${thousands.toFixed(1).replace(/\.0$/, '')}k characters`
}

export function messageChars(content: string) {
  return content.length + MESSAGE_OVERHEAD_CHARS
}

export function totalMessageChars(messages: { content: string }[]) {
  return messages.reduce((sum, message) => sum + messageChars(message.content), 0)
}

export function fitChatHistoryToBudget<T extends { content: string }>(
  history: T[],
  reservedChars: number,
  maxChars: number = CLAUDE_MAX_CONTEXT_CHARS,
) {
  const budget = Math.max(0, maxChars - reservedChars)
  const kept: T[] = []
  let used = 0

  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index]
    const size = messageChars(message.content)
    if (used + size > budget) {
      // Older ones go too: a conversation with a hole in it misleads.
      break
    }
    kept.unshift(message)
    used += size
  }

  // A conversation starts with a question.
  while ((kept[0] as { role?: string } | undefined)?.role === 'assistant') {
    used -= messageChars(kept.shift()!.content)
  }

  return {
    messages: kept,
    dropped: history.length - kept.length,
    usedChars: used,
    budgetChars: budget,
  }
}

export function computeContextUsage(
  parts: {
    systemChars: number
    history: { content: string }[]
    draftQuestion: string
  },
  maxChars: number = CLAUDE_MAX_CONTEXT_CHARS,
) {
  const systemChars = parts.systemChars + MESSAGE_OVERHEAD_CHARS
  const historyChars = totalMessageChars(parts.history)
  const draft = parts.draftQuestion.trim()
  const questionChars = draft ? messageChars(draft) : 0
  const used = systemChars + historyChars + questionChars
  const percent = Math.min(100, (used / maxChars) * 100)

  return {
    used,
    max: maxChars,
    percent,
    systemChars,
    historyChars,
    questionChars,
    isOverBudget: used > maxChars,
  }
}
