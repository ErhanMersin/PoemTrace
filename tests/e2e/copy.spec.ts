import { expect, test, type Page } from '@playwright/test'
import { newPoem, openTree, takeVersion, treeRow } from './helpers'

/** Stanzas apart by one blank line or two, an indented line, and a blank line at each end. */
const FIRST = 'a1\na2\n\nb1\nb2\n\nc1\nc2\nson'
const SECOND = '\na1\na2\n\nB1\nb2\n\n\n  c1\nc2\n'

test.use({ permissions: ['clipboard-read', 'clipboard-write'] })

/** The preview of the second version, with added and removed lines in it. */
test.beforeEach(async ({ page }) => {
  await page.goto('./')
  await newPoem(page, 'Yağmur', FIRST)
  await takeVersion(page, 'Ana hal')
  await page.getByLabel('Şiirin').fill(SECOND)
  await takeVersion(page, 'Yeni hal')
  await openTree(page)
  await treeRow(page, 'Yeni hal').click()
  await expect(page.locator('[data-diff=removed]').first()).toBeAttached()
})

/** Selects from the start of one line of the preview to the end of another, as a long press and drag do. */
async function copy(page: Page, from: string, to: string): Promise<string> {
  await page.evaluate(
    ([from, to]) => {
      const line = (text: string) =>
        [...document.querySelectorAll('[data-diff]')].find((found) => found.textContent === text)!.firstChild!
      getSelection()!.setBaseAndExtent(line(from!), 0, line(to!), to!.length)
    },
    [from, to],
  )
  return copied(page)
}

async function copied(page: Page): Promise<string> {
  await page.evaluate(() => navigator.clipboard.writeText(''))
  await page.keyboard.press('Control+c')
  // Windows ends the lines of its clipboard with CR LF.
  return page.evaluate(async () => (await navigator.clipboard.readText()).replaceAll('\r\n', '\n'))
}

test('seçilen bütün metin panoya versiyonun kendi metni olarak gider ve aynen yapıştırılır', async ({ page }) => {
  await page.locator('.version-text').evaluate((text) => getSelection()!.selectAllChildren(text))
  expect(await copied(page)).toBe(SECOND)

  await page.getByRole('button', { name: 'Buradan devam et' }).click()
  const field = page.getByLabel('Şiirin')
  await field.fill('')
  await field.focus()
  await page.keyboard.press('Control+v')
  await expect(field).toHaveValue(SECOND)
})

test('ortadan bir kıta kopyalanır', async ({ page }) => {
  expect(await copy(page, 'B1', 'b2')).toBe('B1\nb2')
})

test('çıkan satırların üzerinden geçen seçim onları almaz', async ({ page }) => {
  expect(await copy(page, 'a2', '  c1')).toBe('a2\n\nB1\nb2\n\n\n  c1')
})

test('ekran okuyucu eklenen ve çıkan satırları duyar', async ({ page }) => {
  const heard = await page.locator('.version-text').ariaSnapshot()
  expect(heard).toContain('Eklenen satır: B1')
  expect(heard).toContain('Çıkan satır: b1')
})
