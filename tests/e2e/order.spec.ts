import { expect, test, type Page } from '@playwright/test'
import { doubleTap, failWrites, newPoem, openTree, pause, restoreWrites, seedVersions, takeVersion } from './helpers'

const VERSIONS = [
  { id: 'ana', parentId: null, name: 'Ana hal', text: 'ana' },
  { id: 'a', parentId: 'ana', name: 'Kısa', text: 'a' },
  { id: 'a1', parentId: 'a', name: 'Kısa, son', text: 'a1' },
  { id: 'b', parentId: 'ana', name: 'Uzun', text: 'b' },
  { id: 'c', parentId: 'ana', name: 'Karlı', text: 'c' },
]

const names = (page: Page) => page.getByTestId('tree-row').locator('.tree-name')
const up = (page: Page, name: string) => page.getByRole('button', { name: `Yukarı taşı: ${name}`, exact: true })
const down = (page: Page, name: string) => page.getByRole('button', { name: `Aşağı taşı: ${name}`, exact: true })
const edit = (page: Page) => page.getByRole('button', { name: 'Düzenle' })

async function openEditing(page: Page, versions = VERSIONS): Promise<void> {
  await newPoem(page, 'Yağmur', '')
  await seedVersions(page, versions, 'a1')
  await openTree(page)
  await edit(page).click()
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('dal altındakilerle taşınır, sıra iki ağaçta da kalır', async ({ page }) => {
  await openEditing(page)
  await expect(names(page)).toHaveText(['Ana hal', 'Kısa', 'Kısa, son', 'Uzun', 'Karlı'])
  await expect(page.getByRole('button', { name: /taşı: Ana hal|taşı: Kısa, son/ })).toHaveCount(0)
  await expect(up(page, 'Kısa')).toHaveAttribute('aria-disabled', 'true')
  await expect(down(page, 'Karlı')).toHaveAttribute('aria-disabled', 'true')

  await down(page, 'Kısa').click()
  await expect(names(page)).toHaveText(['Ana hal', 'Uzun', 'Kısa', 'Kısa, son', 'Karlı'])
  await expect(down(page, 'Kısa')).toBeFocused()
  await pause(page)
  await up(page, 'Karlı').click()
  await expect(names(page)).toHaveText(['Ana hal', 'Uzun', 'Karlı', 'Kısa', 'Kısa, son'])
  await pause(page)
  await up(page, 'Karlı').click()
  await expect(names(page)).toHaveText(['Ana hal', 'Karlı', 'Uzun', 'Kısa', 'Kısa, son'])

  await page.getByRole('button', { name: 'Bitti' }).click()
  await expect(page.getByRole('button', { name: /taşı/ })).toHaveCount(0)
  await pause(page)
  await page.getByRole('link', { name: 'Şiir', exact: true }).click()
  const node = (name: string) => page.getByRole('navigation', { name: 'Versiyonlar' }).getByRole('button', { name, exact: true })
  const top = async (name: string) => (await node(name).boundingBox())!.y
  expect(await top('Karlı')).toBe(await top('Ana hal'))
  expect(await top('Uzun')).toBe((await top('Ana hal')) + 44)
  expect(await top('Kısa, son')).toBe((await top('Ana hal')) + 88)

  await page.reload()
  await openTree(page)
  await expect(names(page)).toHaveText(['Ana hal', 'Karlı', 'Uzun', 'Kısa', 'Kısa, son'])
  await expect(page.getByTestId('tree-row').filter({ hasText: 'Kısa, son' })).toContainText('Buradasın')
})

test('düzenlerken satıra dokunmak ekrandan çıkarmaz, bitince yine açar', async ({ page }) => {
  await openEditing(page)
  await page.getByTestId('tree-row').filter({ hasText: 'Uzun' }).click()
  await pause(page)
  await expect(page).toHaveURL(/\/agac$/)
  await page.getByRole('button', { name: 'Bitti' }).click()
  await page.getByTestId('tree-row').filter({ hasText: 'Uzun' }).click()
  await expect(page.getByRole('heading', { name: 'Uzun' })).toBeVisible()
})

test('dalı olmayan ağaçta Düzenle yoktur', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await page.getByLabel('Şiirin').fill('iki')
  await takeVersion(page, 'İki')
  await openTree(page)
  await expect(edit(page)).toHaveCount(0)
})

for (const gap of [40, 250]) {
  test(`çift dokunuş yerine gelen başka dalı taşımaz, ${gap} ms`, async ({ page }) => {
    await openEditing(page, VERSIONS.filter(({ id }) => id !== 'a1').concat({ id: 'a1', parentId: 'b', name: 'Alt', text: 'x' }))
    await doubleTap(page, up(page, 'Karlı'), gap)
    // Either once or, where the second tap was in time for the same row, twice: never another branch.
    const order = await names(page).allTextContents()
    expect(order.filter((name) => name !== 'Karlı')).toEqual(['Ana hal', 'Kısa', 'Uzun', 'Alt'])
  })
}

test('kaydedilemezse söyler ve sıra değişmez', async ({ page }) => {
  await openEditing(page)
  await failWrites(page, 'versions')
  await up(page, 'Uzun').click()
  await expect(page.getByRole('alert')).toContainText('Sıra değiştirilemedi')
  await expect(names(page)).toHaveText(['Ana hal', 'Kısa', 'Kısa, son', 'Uzun', 'Karlı'])
  await restoreWrites(page)
  await up(page, 'Uzun').click()
  await expect(names(page)).toHaveText(['Ana hal', 'Uzun', 'Kısa', 'Kısa, son', 'Karlı'])
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('derin ve uzun adlı ağaçta oklar ekranda kalır, dokunma hedefleri yeterli', async ({ page }) => {
  const deep = Array.from({ length: 24 }, (_, i) => ({
    id: `${i}`,
    parentId: i ? `${Math.floor((i - 1) / 2) * 2}` : null,
    name: `uzunbirversiyonadı ${i} `.repeat(3).trim(),
    text: `${i}`,
  }))
  await newPoem(page, 'Yağmur', '')
  await seedVersions(page, deep, '0')
  await openTree(page)
  await edit(page).click()
  const buttons = await page.locator('.tree-moves button').evaluateAll((all) =>
    all.map((el) => {
      const { left, right, width, height } = el.getBoundingClientRect()
      return { inside: left >= 0 && right <= innerWidth + 0.5, enough: width >= 44 && height >= 44 }
    }),
  )
  expect(buttons.length).toBeGreaterThan(20)
  expect(buttons.every(({ inside, enough }) => inside && enough)).toBe(true)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test('Düzenle çizginin altında sağda durur, ağaç kayınca da görünür', async ({ page }) => {
  const many = Array.from({ length: 30 }, (_, i) => ({ id: `d${i}`, parentId: 'ana', name: `Dal ${i}`, text: 'x' }))
  await openEditing(page, [VERSIONS[0]!, { id: 'a1', parentId: 'ana', name: 'Kısa', text: 'a' }, ...many])
  const button = page.getByRole('button', { name: 'Bitti' })
  const line = (await page.getByRole('heading', { name: 'Yağmur' }).boundingBox())!
  const box = (await button.boundingBox())!
  expect(box.y).toBeGreaterThanOrEqual(line.y + line.height)
  expect(box.x).toBeGreaterThan(180)
  expect((await names(page).first().boundingBox())!.y).toBeGreaterThanOrEqual(box.y + box.height)
  await names(page).last().scrollIntoViewIfNeeded()
  await expect(names(page).last()).toBeInViewport()
  expect(await button.boundingBox()).toEqual(box)
})
