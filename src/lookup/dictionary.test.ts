import { describe, expect, it } from 'vitest'
import { dictionaryLanguages, dictionaryTerm, lemmaOf, parseDictionary } from './dictionary'
import { wordBounds } from './wordAtPoint'

const english = { code: 'en', name: 'English' }
const bokmal = { code: 'nb', name: 'Norwegian Bokmål' }

describe('dictionaryTerm', () => {
  it('drops punctuation around a word and the possessive', () => {
    expect(dictionaryTerm(' “glitch,” ')).toBe('glitch')
    expect(dictionaryTerm('Euler’s')).toBe('Euler')
    expect(dictionaryTerm('well-ordered\n set')).toBe('well-ordered set')
  })

  it('leaves passages and numbers alone', () => {
    expect(dictionaryTerm('a sentence of more than four words')).toBeNull()
    expect(dictionaryTerm('42')).toBeNull()
  })
})

describe('dictionaryLanguages', () => {
  it('always has English, and all of Norwegian', () => {
    expect(dictionaryLanguages(['nb-NO', 'en-US'])).toEqual(['en', 'nb', 'no'])
    expect(dictionaryLanguages(['de'])).toEqual(['en', 'de'])
  })
})

describe('parseDictionary', () => {
  const result = parseDictionary(
    {
      word: 'glitch',
      entries: [
        {
          language: { code: 'sv', name: 'Swedish' },
          partOfSpeech: 'noun',
          senses: [{ definition: 'a glitch' }],
        },
        {
          language: english,
          partOfSpeech: 'noun',
          pronunciations: [{ type: 'enpr', text: 'glĭch' }, { type: 'ipa', text: '/ɡlɪtʃ/' }],
          senses: [
            {
              definition: '(countable, informal) A problem affecting function.',
              tags: ['countable', 'informal'],
              examples: ['#92;#123;1#92;#125;', 'a computer glitch'],
              translations: [
                { language: bokmal, word: 'feil' },
                { language: { code: 'no', name: 'Norwegian' }, word: 'glipp' },
                { language: { code: 'de', name: 'German' }, word: 'Panne' },
              ],
            },
            { definition: '' },
          ],
        },
      ],
      source: { url: 'javascript:alert(1)' },
    },
    ['en', 'nb'],
  )

  it('shows the reader’s languages, then translations into them', () => {
    expect(result.groups.map((group) => group.title)).toEqual([
      'English',
      'English – Norwegian',
    ])
    expect(result.groups[0].entries).toEqual([
      {
        word: 'glitch',
        pronunciation: 'ɡlɪtʃ',
        partOfSpeech: 'noun',
        senses: [
          {
            definition: 'A problem affecting function.',
            labels: 'informal',
            example: 'a computer glitch',
            formOf: '',
          },
        ],
      },
    ])
    expect(result.groups[1].entries[0].senses[0].definition).toBe('feil, glipp')
  })

  it('keeps other languages apart, and only links to web addresses', () => {
    expect(result.others.map((group) => group.title)).toEqual(['Swedish'])
    expect(result.sourceUrl).toBe('')
  })

  it('finds the word that a form belongs to', () => {
    const form = (definition: string, tags = ['form of']) =>
      lemmaOf(
        parseDictionary({ word: 'x', entries: [{ language: english, senses: [{ definition, tags }] }] }, [
          'en',
        ]),
      )
    expect(form('plural of glitch')).toBe('glitch')
    expect(form('simple past and past participle of run')).toBe('run')
    expect(form('A group of people', [])).toBeNull()
  })
})

describe('wordBounds', () => {
  it('takes in the whole word, with hyphens and apostrophes', () => {
    const text = 'Et «well-known» ord, reader’s.'
    const word = (index: number) => {
      const bounds = wordBounds(text, index)
      return bounds && text.slice(...bounds)
    }
    expect(word(5)).toBe('well-known')
    expect(word(23)).toBe('reader’s')
    expect(word(16)).toBe('ord')
    expect(wordBounds('a  b', 2)).toBeNull()
  })
})
