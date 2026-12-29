// Definitions from Wiktionary, through freedictionaryapi.com. Only the word
// that is looked up is sent.

import { foldText } from '../text/foldText'

const DICTIONARY_API = 'https://freedictionaryapi.com/api/v1/entries/all'
/** Longer than this is a passage, not a term a dictionary would have. */
const MAX_WORDS = 4

export type DictionarySense = {
  definition: string
  /** "informal, video games" and the like. */
  labels: string
  example: string
  /** Only says which word this is a form of. */
  formOf: string
}

export type DictionaryEntry = {
  word: string
  pronunciation: string
  partOfSpeech: string
  senses: DictionarySense[]
}

export type DictionaryGroup = {
  code: string
  title: string
  entries: DictionaryEntry[]
}

export type DictionaryResult = {
  /** In the reader's languages. */
  groups: DictionaryGroup[]
  /** The same spelling in other languages. */
  others: DictionaryGroup[]
  sourceUrl: string
}

type ApiLanguage = { code?: string; name?: string }

type ApiSense = {
  definition?: string
  tags?: string[]
  examples?: string[]
  translations?: { language?: ApiLanguage; word?: string }[]
}

export type ApiResponse = {
  word?: string
  entries?: {
    language?: ApiLanguage
    partOfSpeech?: string
    pronunciations?: { type?: string; text?: string }[]
    senses?: ApiSense[]
  }[]
  source?: { url?: string }
}

/** Grammar notes that say nothing about what a word means. */
const HIDDEN_LABELS = new Set(['countable', 'uncountable', 'transitive', 'intransitive'])
/** What is left of formulas and tables that did not survive the trip. */
const GARBLED = /#\d+;|\{\||\\[a-z]/i

/** Language codes to show, given the browser's: always with English. */
export function dictionaryLanguages(browserLanguages: readonly string[]) {
  const codes = browserLanguages.map((language) => language.toLowerCase().split('-')[0])
  return [
    ...new Set([
      'en',
      // Bokmål goes by both codes.
      ...codes.flatMap((code) => (code === 'nb' || code === 'no' ? ['nb', 'no'] : [code])),
    ]),
  ]
}

/** The word to ask for, or null when the text is more than a term. */
export function dictionaryTerm(text: string) {
  const term = text
    .replace(/\u00ad/g, '')
    .replace(/’/g, "'")
    .replace(/\s+/g, ' ')
    .replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '')
    .replace(/'s$/i, '')
  return /\p{L}/u.test(term) && term.split(' ').length <= MAX_WORDS ? term : null
}

function toSense(sense: ApiSense): DictionarySense {
  const text = sense.definition?.trim() ?? ''
  // The labels come first: "(countable, informal) A problem …"
  const [, labels = '', definition = text] = /^\(([^()]+)\)\s+(.+)$/s.exec(text) ?? []
  return {
    definition: GARBLED.test(definition) ? '' : definition,
    labels: labels
      .split(', ')
      .filter((label) => !HIDDEN_LABELS.has(label))
      .join(', '),
    example: sense.examples?.find((example) => !GARBLED.test(example))?.trim() ?? '',
    // "plural of glitch"
    formOf: sense.tags?.includes('form of')
      ? (/ of ([\p{L}'-]+)[.:;]?$/u.exec(definition)?.[1] ?? '')
      : '',
  }
}

export function parseDictionary(response: ApiResponse, languages: string[]): DictionaryResult {
  const groups = new Map<string, DictionaryGroup>()
  const translations = new Map<string, DictionaryGroup>()
  const word = response.word ?? ''

  for (const entry of response.entries ?? []) {
    const code = entry.language?.code ?? ''
    const title = entry.language?.name ?? code
    const senses = (entry.senses ?? []).map(toSense).filter((sense) => sense.definition)
    if (senses.length === 0) {
      continue
    }

    const ipa = entry.pronunciations?.find((item) => item.type === 'ipa' && item.text)?.text ?? ''
    const base = {
      word,
      pronunciation: ipa.replace(/^[/[]|[/\]]$/g, ''),
      partOfSpeech: entry.partOfSpeech ?? '',
    }
    if (!groups.has(code)) {
      groups.set(code, { code, title, entries: [] })
    }
    groups.get(code)!.entries.push({ ...base, senses })

    // What it is called in the reader's other languages.
    const perLanguage = new Map<string, { title: string; senses: DictionarySense[] }>()
    for (const sense of entry.senses ?? []) {
      const words = new Map<string, { title: string; words: Set<string> }>()
      for (const { language, word: translated } of sense.translations ?? []) {
        const to = language?.code === 'no' ? 'nb' : (language?.code ?? '')
        if (translated && to !== code && languages.includes(to)) {
          const title = to === 'nb' ? 'Norwegian' : (language?.name ?? to)
          const found = words.get(to) ?? { title, words: new Set() }
          found.words.add(translated)
          words.set(to, found)
        }
      }
      for (const [to, found] of words) {
        const target = perLanguage.get(to) ?? { title: found.title, senses: [] }
        const definition = [...found.words].join(', ')
        if (!target.senses.some((known) => known.definition === definition)) {
          target.senses.push({ definition, labels: '', example: '', formOf: '' })
        }
        perLanguage.set(to, target)
      }
    }
    for (const [to, found] of perLanguage) {
      const key = `${code}-${to}`
      if (!translations.has(key)) {
        translations.set(key, { code: key, title: `${title} – ${found.title}`, entries: [] })
      }
      translations.get(key)!.entries.push({ ...base, senses: found.senses })
    }
  }

  return {
    groups: [
      ...languages.flatMap((code) => groups.get(code) ?? []),
      ...translations.values(),
    ],
    others: [...groups.values()].filter(({ code }) => !languages.includes(code)),
    sourceUrl: /^https:\/\//.test(response.source?.url ?? '') ? response.source!.url! : '',
  }
}

/** The word this one is only a form of, such as a plural. */
export function lemmaOf({ groups }: DictionaryResult) {
  const senses = groups.flatMap((group) => group.entries.flatMap((entry) => entry.senses))
  return senses.length > 0 && senses.every((sense) => sense.formOf) ? senses[0].formOf : null
}

async function fetchEntries(term: string, languages: string[]): Promise<DictionaryResult | null> {
  const response = await fetch(
    `${DICTIONARY_API}/${encodeURIComponent(term)}?translations=true`,
    { referrerPolicy: 'no-referrer' },
  )
  if (response.status === 404) {
    return null
  }
  if (!response.ok) {
    throw new Error(
      response.status === 429
        ? 'Too many look-ups right now. Try again in a while.'
        : `The dictionary returned an error (${response.status}).`,
    )
  }
  const result = parseDictionary((await response.json()) as ApiResponse, languages)
  return result.groups.length + result.others.length > 0 ? result : null
}

async function find(term: string, languages: string[]) {
  // A capital is more often the start of a sentence than part of the word.
  const lower = term.toLowerCase()
  const first = await fetchEntries(lower, languages)
  const found =
    lower !== term && !first?.groups.length
      ? ((await fetchEntries(term, languages)) ?? first)
      : first
  const lemma = found && lemmaOf(found)
  if (lemma && foldText(lemma).text !== foldText(term).text) {
    return (await fetchEntries(lemma, languages).catch(() => null)) ?? found
  }
  return found
}

const known = new Map<string, Promise<DictionaryResult | null>>()

/** Null when the dictionary does not have the term. */
export function lookUpTerm(term: string): Promise<DictionaryResult | null> {
  const cached = known.get(term)
  if (cached) {
    return cached
  }
  const result = find(term, dictionaryLanguages(navigator.languages))
  known.set(term, result)
  result.catch(() => known.delete(term))
  return result
}

export function dictionaryErrorMessage(error: unknown) {
  return error instanceof TypeError || !(error instanceof Error)
    ? 'Could not reach the dictionary. Check your connection.'
    : error.message
}
