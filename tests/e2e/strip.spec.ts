import { expect, test, type Page } from '@playwright/test'
import { doubleTap, failWrites, newPoem, openList, openTree, pause, restoreWrites, seedVersions, takeVersion, treeRow } from './helpers'

const strip = (page: Page) => page.getByRole('navigation', { name: 'Versiyonlar' })
const node = (page: Page, name: string) => strip(page).getByRole('button', { name, exact: true })
const field = (page: Page) => page.getByLabel('Şiirin')
const currentName = (page: Page) => page.getByTestId('current-version')

const version = (id: string, parentId: string | null, name: string, text = name) => ({ id, parentId, name, text })
const VERSIONS = [
  version('ana', null, 'Ana hal'),
  version('a', 'ana', 'Kısa'),
  version('a1', 'a', 'Kısa, yağmurlu'),
  version('a2', 'a', 'Kısa, karlı'),
  version('b', 'ana', 'Uzun'),
  version('b1', 'b', 'Uzun, son'),
]

/** How far the current dot is from the middle of the strip. */
const offCentre = (page: Page) =>
  strip(page).evaluate((element) => {
    const outer = element.getBoundingClientRect()
    const dot = element.querySelector('[aria-current]')!.getBoundingClientRect()
    return Math.abs(dot.left + dot.width / 2 - (outer.left + outer.width / 2))
  })

async function open(page: Page, versions = VERSIONS, currentId = 'a1'): Promise<void> {
  await newPoem(page, 'Yağmur', '')
  await expect(strip(page)).toHaveCount(0)
  await seedVersions(page, versions, currentId)
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('ağaç soldan sağa akar, bulunulan versiyon işaretli ve ortadadır', async ({ page }) => {
  await open(page)
  await expect(page.getByTestId('strip-node')).toHaveCount(6)
  await expect(strip(page).locator('[aria-current=true]')).toHaveAccessibleName('Kısa, yağmurlu')
  expect(await offCentre(page)).toBeLessThan(1)

  const at = async (name: string) => {
    const box = (await node(page, name).boundingBox())!
    return [Math.round(box.x), Math.round(box.y)] as const
  }
  const [x, y] = await at('Ana hal')
  expect(await at('Kısa')).toEqual([x + 48, y])
  expect(await at('Kısa, yağmurlu')).toEqual([x + 96, y])
  expect(await at('Kısa, karlı')).toEqual([x + 96, y + 44])
  expect(await at('Uzun')).toEqual([x + 48, y + 88])
  expect(await at('Uzun, son')).toEqual([x + 96, y + 88])
})

test('noktaya dokunmak yerinde o versiyona geçirir ve ortalar', async ({ page }) => {
  await open(page)
  const entries = await page.evaluate(() => navigation.entries().length)
  for (const name of ['Uzun, son', 'Ana hal', 'Kısa, karlı']) {
    await node(page, name).click()
    await expect(currentName(page)).toHaveText(name)
    await expect(field(page)).toHaveValue(name)
    await expect(node(page, name)).toHaveAttribute('aria-current', 'true')
    await expect(strip(page).locator('[aria-current]')).toHaveCount(1)
    await expect.poll(() => offCentre(page)).toBeLessThan(1)
    await pause(page)
  }
  await expect(page.getByRole('button', { name: 'Buradan devam et' })).toHaveCount(0)
  expect(await page.evaluate(() => navigation.entries().length)).toBe(entries)

  await page.reload()
  await expect(currentName(page)).toHaveText('Kısa, karlı')
  await openTree(page)
  await expect(treeRow(page, 'Kısa, karlı')).toContainText('Buradasın')
})

test('yarım kalan yazı kendi versiyonunda bekler', async ({ page }) => {
  await open(page)
  await field(page).fill('Kısa, yağmurlu, yarım')
  await expect(strip(page).getByRole('button', { name: 'Kısa, yağmurlu, taslak var' })).toHaveAttribute('data-state', 'draft')
  await node(page, 'Uzun').click()
  await expect(field(page)).toHaveValue('Uzun')
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toHaveAttribute('aria-disabled', 'true')
  const draft = strip(page).getByRole('button', { name: 'Kısa, yağmurlu, taslak var' })
  await expect(draft).toHaveAttribute('data-state', 'draft')
  await field(page).fill('Uzun, bu da yarım')
  await pause(page)
  await draft.click()
  await expect(field(page)).toHaveValue('Kısa, yağmurlu, yarım')
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toHaveAttribute('aria-disabled', 'false')
  await expect(strip(page).getByRole('button', { name: 'Uzun, taslak var' })).toBeVisible()
})

test('geçilen versiyonda yazılıp alınan versiyon onun altına girer', async ({ page }) => {
  await open(page)
  await node(page, 'Uzun').click()
  await expect(field(page)).toHaveValue('Uzun')
  await field(page).fill('Uzun ve yeni')
  await takeVersion(page, 'Yeni dal')
  await expect(page.getByTestId('strip-node')).toHaveCount(7)
  await expect(node(page, 'Yeni dal')).toHaveAttribute('aria-current', 'true')
  await expect(node(page, 'Uzun')).toHaveAttribute('data-state', 'saved')
  await expect.poll(() => offCentre(page)).toBeLessThan(1)
  await expect(field(page)).toHaveValue('Uzun ve yeni')
  await node(page, 'Uzun').click()
  await expect(field(page)).toHaveValue('Uzun')
  await openTree(page)
  await expect(page.getByTestId('tree-row')).toHaveText([/Ana hal/, /^Kısa/, /yağmurlu/, /karlı/, /^Uzun/, /Uzun, son/, /Yeni dal/])
})

test('ilk versiyonla gelir, yazılan metne dokunmaz', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await expect(strip(page)).toHaveCount(0)
  await takeVersion(page, 'Ana hal')
  await expect(node(page, 'Ana hal')).toHaveAttribute('aria-current', 'true')
  expect(await offCentre(page)).toBeLessThan(1)
  await expect(field(page)).toHaveValue('bir')
})

test('geçiş hemen ardından yazılanı ve hızlı dokunuşları karıştırmaz', async ({ page }) => {
  await open(page)
  // All in one go, before anything could be stored.
  await page.evaluate(() => {
    const area = document.querySelector<HTMLTextAreaElement>('.poem-field')!
    area.value = 'son anda yazılan'
    area.dispatchEvent(new InputEvent('input', { bubbles: true }))
    const press = (name: string) => document.querySelector<HTMLButtonElement>(`.strip-node[aria-label="${name}"]`)!.click()
    press('Uzun')
    press('Ana hal')
    press('Kısa')
  })
  await expect(currentName(page)).toHaveText('Kısa')
  await pause(page)
  await expect(field(page)).toHaveValue('Kısa')
  await expect(strip(page).locator('[data-state=draft]')).toHaveCount(1)
  await strip(page).getByRole('button', { name: 'Kısa, yağmurlu, taslak var' }).click()
  await expect(field(page)).toHaveValue('son anda yazılan')
})

for (const gap of [40, 250]) {
  test(`çift dokunuş altına kayan başka noktaya geçirmez, ${gap} ms`, async ({ page }) => {
    await open(page, VERSIONS, 'ana')
    await doubleTap(page, node(page, 'Kısa'), gap)
    await expect(currentName(page)).toHaveText('Kısa')
  })
}

test('geçilemezse söyler, yazı yerinde kalır', async ({ page }) => {
  await open(page)
  await field(page).fill('yarım')
  await page.getByLabel('Başlık').click()
  await failWrites(page, 'positions')
  await node(page, 'Uzun').click()
  await expect(page.getByRole('alert')).toContainText('geçilemedi')
  await expect(field(page)).toHaveValue('yarım')
  await expect(currentName(page)).toHaveText('Kısa, yağmurlu')
  await restoreWrites(page)
  await node(page, 'Uzun').click()
  await expect(field(page)).toHaveValue('Uzun')
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('geçince şiirin aynı yeri görünür', async ({ page }) => {
  const long = Array.from({ length: 80 }, (_, i) => `dize ${i}`).join('\n')
  await open(page, [version('ana', null, 'Ana hal', long), version('a', 'ana', 'Kısa', `${long}\nson`)], 'ana')
  await field(page).evaluate((el) => (el.scrollTop = 700))
  await node(page, 'Kısa').click()
  await expect(currentName(page)).toHaveText('Kısa')
  expect(await field(page).evaluate((el) => el.scrollTop)).toBe(700)
})

test('çok dalda üç satır görünür, klavye açılınca yalnızca bulunulan satır', async ({ page }) => {
  const branches = Array.from({ length: 12 }, (_, i) => version(`d${i}`, 'ana', `Dal ${i}`))
  await open(page, [version('ana', null, 'Ana hal'), ...branches], 'd7')
  const height = async () => (await strip(page).boundingBox())!.height
  expect(await height()).toBe(132)
  await expect(node(page, 'Dal 7')).toBeInViewport({ ratio: 1 })
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
  const small = await page
    .getByTestId('strip-node')
    .evaluateAll((all) => all.filter((el) => el.clientWidth < 44 || el.clientHeight < 44).length)
  expect(small).toBe(0)

  await page.setViewportSize({ width: 360, height: 420 })
  await expect.poll(height).toBe(44)
  const inside = () =>
    strip(page).evaluate((element) => {
      const outer = element.getBoundingClientRect()
      const dot = element.querySelector('[aria-current]')!.getBoundingClientRect()
      return Math.abs(dot.top - outer.top)
    })
  await expect.poll(inside).toBeLessThan(1)
  expect((await field(page).boundingBox())!.height).toBeGreaterThan(200)
})

test('yüzlerce versiyonda yazmak ve geçmek akıcıdır', async ({ page }) => {
  const chain = Array.from({ length: 600 }, (_, i) => version(`${i}`, i ? `${i - 1}` : null, `v${i}`))
  await open(page, chain, '599')
  await expect(page.getByTestId('strip-node')).toHaveCount(600)
  expect(await offCentre(page)).toBeLessThan(1)
  const slowest = await field(page).evaluate(async (area) => {
    let worst = 0
    for (let i = 0; i < 20; i++) {
      ;(area as HTMLTextAreaElement).value += 'a'
      const start = performance.now()
      area.dispatchEvent(new InputEvent('input', { bubbles: true }))
      await Promise.resolve()
      worst = Math.max(worst, performance.now() - start)
      await new Promise(requestAnimationFrame)
    }
    return worst
  })
  expect(slowest).toBeLessThan(100)
  await node(page, 'v598').click()
  await expect(field(page)).toHaveValue('v598')
  await openList(page)
  await expect(page.getByTestId('poem-item')).toHaveCount(1)
})
