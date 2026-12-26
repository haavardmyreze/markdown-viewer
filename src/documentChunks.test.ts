import { describe, expect, it } from 'vitest'
import { fitChatHistoryToBudget } from './contextBudget'
import {
  buildQuestion,
  buildSystemPrompt,
  excerptsForQuestion,
  FULL_DOCUMENT_CHAR_LIMIT,
} from './documentChunks'

const filler = 'Ordinary sentences about nothing in particular. '.repeat(20)
const book = Array.from({ length: 500 }, (_, index) =>
  index === 437 ? `The pigeonhole principle says two share a hole. ${filler}` : `${filler} ${index}`,
).join('\n\n')

describe('what the assistant reads', () => {
  it('sends a short document whole', () => {
    expect(buildSystemPrompt('a.md', 'All of it')).toContain('All of it')
    expect(buildQuestion('All of it', 'Why?')).toBe('Why?')
  })

  it('sends matching passages of a long one', () => {
    expect(book.length).toBeGreaterThan(FULL_DOCUMENT_CHAR_LIMIT)
    expect(buildSystemPrompt('b.pdf', book).length).toBeLessThan(5000)
    const question = buildQuestion(book, 'What is the pigeonhole principle?')
    expect(question).toContain('two share a hole')
    expect(question.length).toBeLessThan(100_000)
  })

  it('uses the previous question for a follow-up', () => {
    expect(buildQuestion(book, 'And why?', 'the pigeonhole principle')).toContain('share a hole')
  })

  it('samples the whole document when there is nothing to look for', () => {
    const excerpt = excerptsForQuestion(book, 'What is this about?')
    expect(excerpt).toMatch(/ 4\d\d/)
  })
})

describe('fitChatHistoryToBudget', () => {
  it('keeps an unbroken tail that starts with a question', () => {
    const history = ['user', 'assistant', 'user', 'assistant', 'user'].map((role) => ({
      role,
      content: 'x'.repeat(76),
    }))
    const { messages, dropped } = fitChatHistoryToBudget(history, 0, 250)
    expect(messages.map(({ role }) => role)).toEqual(['user'])
    expect(dropped).toBe(4)
  })
})
