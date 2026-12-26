import { docx, expect, file, home, test, xlsx } from './fixtures'

const guide = file(
  'guide.md',
  `# Guide\n\n[jump](#the-end)\n\n${'Some words to fill the page.\n\n'.repeat(80)}## The end\n\nLast words.\n`,
)

test('an imported document survives a refresh, and the back button', async ({ app, open }) => {
  await open(guide)
  await expect(app.locator('h2#the-end')).toBeAttached()

  await app.getByRole('link', { name: 'jump' }).click()
  await expect(app.locator('h2#the-end')).toBeInViewport()
  await app.goBack()
  await expect(app.locator('h2#the-end')).toBeAttached()

  await app.reload()
  await expect(app.locator('h2#the-end')).toBeAttached()

  await app.goBack()
  await expect(app.getByRole('button', { name: 'Import' })).toBeVisible()
  await expect(app.getByText('Guide').first()).toBeVisible()
})

test('HTML in markdown cannot run or read the API key', async ({ app, open }) => {
  await app.evaluate(() => localStorage.setItem('mdv-claude-api-key', 'sk-secret'))
  await open(
    file(
      'evil.md',
      `# Evil\n\n<iframe srcdoc="<script>parent.stolen = parent.localStorage.getItem('mdv-claude-api-key')</script>"></iframe>\n\n<img src=x onerror="window.stolen = 1">\n\n<kbd>K</kbd>\n`,
    ),
  )
  await expect(app.locator('kbd', { hasText: 'K' })).toBeVisible()
  await expect(app.locator('iframe')).toHaveCount(0)
  expect(await app.evaluate(() => 'stolen' in window)).toBe(false)
})

test('Word and Excel files open', async ({ app, open }) => {
  await open(await docx('letter.docx', ['Dear reader', 'Best regards']))
  await expect(app.getByText('Best regards')).toBeVisible()
  await home(app)

  await open(xlsx('numbers.xlsx', [['name', 'count'], ['apples', 12]]))
  await expect(app.locator('.csv-table td', { hasText: 'apples' })).toBeVisible()
})

test('a damaged file gets a message, and the app goes on', async ({ app, open }) => {
  await open(file('broken.docx', 'PK not really a zip'))
  await expect(app.getByText('Unable to load document')).toBeVisible()
  await home(app)
  await open(guide)
  await expect(app.locator('h2#the-end')).toBeAttached()
})

test('a comment on markdown stays', async ({ app, open }) => {
  await open(guide)
  await app.getByText('Some words').first().selectText()
  await app.getByText('Some words').first().dispatchEvent('mouseup')
  await app.getByRole('button', { name: 'Comment', exact: true }).last().click()
  await app.locator('.comment-compose-input').fill('My note')
  await app.locator('.comment-primary-button').click()
  await expect(app.locator('mark.comment-highlight').first()).toBeVisible()

  await app.reload()
  await app.getByRole('button', { name: /comments/i }).first().click()
  await expect(app.locator('.comment-card-body')).toHaveText('My note')
})
