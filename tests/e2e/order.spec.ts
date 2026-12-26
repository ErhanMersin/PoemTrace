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
const handle = (page: Page, name: string) => page.getByRole('button', { name: `Taşı: ${name}`, exact: true })
const ROW = 48

const middle = async (page: Page, name: string) => {
  const box = (await handle(page, name).boundingBox())!
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 }
}

/** Takes the branch by its handle and holds it so far below its place (above, if negative). */
async function hold(page: Page, name: string, by: number): Promise<void> {
  const { x, y } = await middle(page, name)
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(x, y + by, { steps: 6 })
  await frames(page)
}

const frames = (page: Page) =>
  page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))))

/** The same with a real finger, which would scroll the list if it could. */
async function dragByFinger(page: Page, name: string, by: number): Promise<void> {
  const { x, y } = await middle(page, name)
  const session = await page.context().newCDPSession(page)
  const touch = (type: 'touchStart' | 'touchMove' | 'touchEnd', at?: number) =>
    session.send('Input.dispatchTouchEvent', { type, touchPoints: at === undefined ? [] : [{ x, y: at }] })
  await touch('touchStart', y)
  for (let i = 1; i <= 8; i++) await touch('touchMove', y + (by * i) / 8)
  await frames(page)
  await touch('touchEnd')
  await session.detach()
}

const finish = async (page: Page) => {
  await page.getByRole('button', { name: 'Bitti' }).click()
  await expect(edit(page)).toBeVisible()
}
const edit = (page: Page) => page.getByRole('button', { name: 'Düzenle' })

async function openEditing(page: Page, versions = VERSIONS): Promise<void> {
  await newPoem(page, 'Yağmur', '')
  await seedVersions(page, versions, 'a1')
  await openTree(page)
  await edit(page).click()
  await pause(page)
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('dal altındakilerle taşınır, sıra iki ağaçta da kalır', async ({ page }) => {
  await openEditing(page)
  await expect(names(page)).toHaveText(['Ana hal', 'Kısa', 'Kısa, son', 'Uzun', 'Karlı'])
  // Nothing to change places with.
  await expect(handle(page, 'Ana hal')).toHaveCount(0)
  await expect(handle(page, 'Kısa, son')).toHaveCount(0)

  await dragByFinger(page, 'Kısa', ROW * 0.8)
  await expect(names(page)).toHaveText(['Ana hal', 'Uzun', 'Kısa', 'Kısa, son', 'Karlı'])
  await pause(page)
  await dragByFinger(page, 'Karlı', -ROW * 3)
  await expect(names(page)).toHaveText(['Ana hal', 'Karlı', 'Uzun', 'Kısa', 'Kısa, son'])

  await finish(page)
  await expect(page.getByRole('button', { name: /Taşı/ })).toHaveCount(0)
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

test('sürüklerken ötekiler yer açar, dal parmakla gider ama kardeşlerinden öteye geçmez', async ({ page }) => {
  await openEditing(page)
  const before = await middle(page, 'Kısa')
  const child = page.getByTestId('tree-row').filter({ hasText: 'Kısa, son' })
  const childBefore = (await child.boundingBox())!.y
  await hold(page, 'Kısa', 20)
  await expect(names(page)).toHaveText(['Ana hal', 'Kısa', 'Kısa, son', 'Uzun', 'Karlı'])
  expect((await middle(page, 'Kısa')).y).toBeCloseTo(before.y + 20, 0)
  expect((await child.boundingBox())!.y).toBeCloseTo(childBefore + 20, 0)

  await page.mouse.move(before.x, before.y + 40)
  await expect(names(page)).toHaveText(['Ana hal', 'Uzun', 'Kısa', 'Kısa, son', 'Karlı'])
  expect((await middle(page, 'Kısa')).y).toBeCloseTo(before.y + 40, 0)
  await page.mouse.move(before.x, before.y + 400)
  await expect(names(page)).toHaveText(['Ana hal', 'Uzun', 'Karlı', 'Kısa', 'Kısa, son'])
  expect((await middle(page, 'Kısa')).y).toBeCloseTo(before.y + 2 * ROW, 0)
  await page.mouse.move(before.x, before.y - 400)
  await expect(names(page)).toHaveText(['Ana hal', 'Kısa', 'Kısa, son', 'Uzun', 'Karlı'])
  expect((await middle(page, 'Kısa')).y).toBeCloseTo(before.y, 0)
  await page.mouse.up()
  await finish(page)
  await page.reload()
  await expect(names(page)).toHaveText(['Ana hal', 'Kısa', 'Kısa, son', 'Uzun', 'Karlı'])
})

test('Esc ve kesilen dokunuş vazgeçer, işarete yalnızca dokunmak taşımaz', async ({ page }) => {
  await openEditing(page)
  const stored = ['Ana hal', 'Kısa', 'Kısa, son', 'Uzun', 'Karlı']
  await hold(page, 'Karlı', -200)
  await expect(names(page)).toHaveText(['Ana hal', 'Karlı', 'Kısa', 'Kısa, son', 'Uzun'])
  await page.keyboard.press('Escape')
  await expect(names(page)).toHaveText(stored)
  await page.mouse.up()

  await hold(page, 'Karlı', -200)
  await page.locator('.tree').dispatchEvent('pointercancel')
  await expect(names(page)).toHaveText(stored)
  await page.mouse.up()

  await handle(page, 'Uzun').click()
  await handle(page, 'Uzun').dblclick()
  await expect(names(page)).toHaveText(stored)
  await finish(page)
  await page.reload()
  await expect(names(page)).toHaveText(stored)
})

test('klavyeyle de taşınır, odak dalda kalır', async ({ page }) => {
  await openEditing(page)
  await handle(page, 'Karlı').focus()
  await page.keyboard.press('ArrowUp')
  await expect(names(page)).toHaveText(['Ana hal', 'Kısa', 'Kısa, son', 'Karlı', 'Uzun'])
  await expect(handle(page, 'Karlı')).toBeFocused()
  await pause(page)
  await page.keyboard.press('ArrowUp')
  await expect(names(page)).toHaveText(['Ana hal', 'Karlı', 'Kısa', 'Kısa, son', 'Uzun'])
  await expect(handle(page, 'Karlı')).toBeFocused()
  await pause(page)
  await page.keyboard.press('ArrowUp')
  await expect(names(page)).toHaveText(['Ana hal', 'Karlı', 'Kısa', 'Kısa, son', 'Uzun'])
})

test('kenarda tutunca uzun ağaç kendiliğinden kayar', async ({ page }) => {
  const many = Array.from({ length: 40 }, (_, i) => ({ id: `d${i}`, parentId: 'ana', name: `Dal ${i}`, text: 'x' }))
  await openEditing(page, [VERSIONS[0]!, { id: 'a1', parentId: 'ana', name: 'Kısa', text: 'a' }, ...many])
  const { x } = await middle(page, 'Kısa')
  await hold(page, 'Kısa', 60)
  await page.mouse.move(x, 775)
  await expect(names(page).last()).toHaveText('Kısa', { timeout: 10_000 })
  await expect(names(page).last()).toBeInViewport({ ratio: 1 })
  await page.mouse.up()
  await finish(page)
  await page.reload()
  await expect(names(page).last()).toHaveText('Kısa')
})

test('kaydedilemezse söyler, taşınanlar durur ve yeniden denenir', async ({ page }) => {
  await openEditing(page)
  const wanted = ['Ana hal', 'Uzun', 'Kısa', 'Kısa, son', 'Karlı']
  await dragByFinger(page, 'Uzun', -ROW * 2)
  await failWrites(page, 'versions')
  await page.getByRole('button', { name: 'Bitti' }).click()
  await expect(page.getByRole('alert')).toContainText('Sıra kaydedilemedi')
  await expect(names(page)).toHaveText(wanted)
  await restoreWrites(page)
  await finish(page)
  await expect(page.getByRole('alert')).toHaveCount(0)
  await page.reload()
  await expect(names(page)).toHaveText(wanted)
})

test('İptal bütün taşımaları geri alır, önce kaydedilmiş sıraya döner', async ({ page }) => {
  await openEditing(page)
  await dragByFinger(page, 'Uzun', -ROW * 2)
  await finish(page)
  await pause(page)
  const stored = ['Ana hal', 'Uzun', 'Kısa', 'Kısa, son', 'Karlı']
  await edit(page).click()
  await pause(page)
  await dragByFinger(page, 'Karlı', -ROW * 4)
  await pause(page)
  await dragByFinger(page, 'Uzun', ROW * 3)
  await expect(names(page)).toHaveText(['Ana hal', 'Karlı', 'Kısa', 'Kısa, son', 'Uzun'])
  await page.getByRole('button', { name: 'İptal' }).click()
  await expect(names(page)).toHaveText(stored)
  await expect(edit(page)).toBeVisible()
  await expect(page.getByRole('button', { name: /Taşı/ })).toHaveCount(0)
  await pause(page)

  // Nothing of it comes back with the next editing.
  await edit(page).click()
  await pause(page)
  await expect(names(page)).toHaveText(stored)
  await finish(page)
  await page.reload()
  await expect(names(page)).toHaveText(stored)
})

test('Bitti denmeden çıkılırsa sıra değişmez', async ({ page }) => {
  await openEditing(page)
  await dragByFinger(page, 'Uzun', -ROW * 2)
  await expect(names(page)).toHaveText(['Ana hal', 'Uzun', 'Kısa', 'Kısa, son', 'Karlı'])
  await page.getByRole('link', { name: 'Şiir', exact: true }).click()
  await openTree(page)
  await expect(names(page)).toHaveText(['Ana hal', 'Kısa', 'Kısa, son', 'Uzun', 'Karlı'])
})

test('derin ve uzun adlı ağaçta işaretler ekranda kalır, dokunma hedefleri yeterli', async ({ page }) => {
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
  await pause(page)
  const buttons = await page.locator('.tree-handle').evaluateAll((all) =>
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

for (const gap of [40, 250]) {
  test(`Düzenle'ye çift dokunuş açık kalır, İptal'e çift dokunuş kapalı, ${gap} ms`, async ({ page }) => {
    await newPoem(page, 'Yağmur', '')
    await seedVersions(page, VERSIONS, 'a1')
    await openTree(page)
    await pause(page)
    await doubleTap(page, edit(page), gap)
    await pause(page)
    const cancel = page.getByRole('button', { name: 'İptal' })
    await expect(cancel).toBeVisible()
    await doubleTap(page, cancel, gap)
    await pause(page)
    await expect(edit(page)).toBeVisible()
    await expect(page).toHaveURL(/\/agac$/)
  })
}
