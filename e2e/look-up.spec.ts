import type { Page } from '@playwright/test'
import { box, docx, expect, file, pdf, test } from './fixtures'

const ENTRY = {
  word: 'glitch',
  entries: [
    {
      language: { code: 'en', name: 'English' },
      partOfSpeech: 'noun',
      pronunciations: [{ type: 'ipa', text: '/ɡlɪtʃ/' }],
      senses: [
        {
          definition: '(informal) A problem affecting function.',
          tags: ['informal'],
          examples: ['They are still trying to work out all the glitches.'],
        },
        { definition: 'A sudden voltage spike.' },
        { definition: 'A third sense.' },
      ],
    },
  ],
  source: { url: 'https://en.wiktionary.org/wiki/glitch' },
}

/** Stands in for the dictionary and for Claude, and keeps what they were sent. */
async function services(page: Page) {
  const asked: string[] = []
  const prompts: string[] = []
  await page.route('https://freedictionaryapi.com/**', (route) => {
    asked.push(new URL(route.request().url()).pathname.split('/').pop()!)
    return asked.at(-1) === 'glitch'
      ? route.fulfill({ json: ENTRY })
      : route.fulfill({ json: { word: asked.at(-1), entries: [] } })
  })
  await page.route('https://api.anthropic.com/**', (route) => {
    const { system, messages } = route.request().postDataJSON()
    prompts.push(`${system[0].text}\n${messages[0].content}`)
    const events = [
      { type: 'content_block_delta', delta: { type: 'text_delta', text: 'Here it is a flash of blur.' } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' } },
    ]
    return route.fulfill({
      contentType: 'text/event-stream',
      body: events.map((event) => `data: ${JSON.stringify(event)}\n\n`).join(''),
    })
  })
  return { asked, prompts }
}

/** Right-clicks a word where it is drawn. */
async function rightClickWord(page: Page, word: string) {
  await expect(page.locator('.doc-col')).toContainText(word)
  const point = await page.evaluate((wanted) => {
    const walker = document.createTreeWalker(
      document.querySelector('.doc-col')!,
      NodeFilter.SHOW_TEXT,
    )
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const at = (node as Text).data.indexOf(wanted)
      if (at !== -1) {
        const range = document.createRange()
        range.setStart(node, at)
        range.setEnd(node, at + wanted.length)
        const rect = range.getBoundingClientRect()
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 }
      }
    }
    throw new Error(`No “${wanted}” on the page`)
  }, word)
  await page.mouse.click(point.x, point.y, { button: 'right' })
}

const TEXT = '# Notes\n\nThe bar has a **visual** Glitch when it returns.\n'

test('looks a word up from the right-click menu', async ({ app, open }) => {
  const { asked, prompts } = await services(app)
  await open(file('notes.md', TEXT))
  await rightClickWord(app, 'Glitch')
  await app.getByRole('menuitem', { name: 'Look up “Glitch”' }).click()

  const card = app.getByRole('dialog', { name: 'Look up “Glitch”' })
  await expect(card).toContainText('A problem affecting function.')
  await expect(card).not.toContainText('A third sense.')
  await card.getByRole('button', { name: 'more', exact: true }).click()
  await expect(card).toContainText('A third sense.')
  expect(asked).toEqual(['glitch'])

  // Without a key there is no word of Claude.
  await expect(card).not.toContainText('In this document')
  expect(prompts).toEqual([])

  await app.keyboard.press('Escape')
  await expect(card).toBeHidden()
})

test('Claude explains the term in its context when there is a key', async ({ app, open }) => {
  const { prompts } = await services(app)
  await app.evaluate(() => localStorage.setItem('mdv-claude-api-key', 'test'))
  await open(file('notes.md', TEXT))
  await rightClickWord(app, 'visual')
  await app.getByRole('menuitem', { name: /Look up/ }).click()

  const card = app.getByRole('dialog')
  await expect(card).toContainText('No entry for “visual”.')
  await expect(card).toContainText('Here it is a flash of blur.')
  expect(prompts).toHaveLength(1)
  expect(prompts[0]).toContain('The bar has a «visual» Glitch when it returns.')
})

test('looks up text in a PDF and in a Word document', async ({ app, open }) => {
  const { prompts } = await services(app)
  await app.evaluate(() => localStorage.setItem('mdv-claude-api-key', 'test'))
  await open(pdf('a.pdf', [{ width: 612, height: 792, text: 'One glitch here' }]))
  await expect(app.locator('.pdf-text-layer span').first()).toBeAttached()
  await rightClickWord(app, 'glitch')
  await app.getByRole('menuitem', { name: 'Look up “glitch”' }).click()
  const card = app.getByRole('dialog')
  await expect(card).toContainText('A problem affecting function.')

  // Claude gets the document, not only the line.
  await expect.poll(() => prompts.length).toBe(1)
  expect(prompts[0]).toContain('[Page 1](#pdf-page-1)')

  // A click elsewhere puts it away.
  await app.mouse.click(5, 400)
  await expect(card).toBeHidden()

  await app.goto('/')
  await open(await docx('b.docx', ['Another glitch there']))
  await expect(app.getByText('Another glitch there')).toBeVisible()
  await rightClickWord(app, 'glitch')
  await app.getByRole('menuitem', { name: 'Look up “glitch”' }).click()
  await expect(card).toContainText('A problem affecting function.')
})

test('the card stays inside the window and follows its word', async ({ app, open }) => {
  await services(app)
  const filler = 'Some words to scroll.\n\n'.repeat(60)
  await open(file('long.md', `# Long\n\n${'Line.\n\n'.repeat(14)}The glitch.\n\n${filler}`))
  await rightClickWord(app, 'glitch')
  await app.getByRole('menuitem', { name: /Look up/ }).click()
  const card = app.getByRole('dialog')
  await expect(card).toContainText('A problem affecting function.')
  const before = await box(card)
  expect(before.y).toBeGreaterThanOrEqual(0)
  expect(before.y + before.height).toBeLessThanOrEqual(app.viewportSize()!.height)

  await app.evaluate(() => window.scrollBy(0, 40))
  await expect.poll(async () => (await box(card)).y).toBeLessThan(before.y)
  await app.evaluate(() => window.scrollBy(0, 2000))
  await expect(card).toBeHidden()
})
