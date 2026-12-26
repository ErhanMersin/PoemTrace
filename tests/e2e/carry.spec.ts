import { expect, test, type Page } from '@playwright/test'
import {
  continueFrom,
  depths,
  doubleTap,
  failWrites,
  newPoem,
  openTree,
  pause,
  previewText,
  restoreWrites,
  seedVersions,
  takeVersion,
  treeRow,
} from './helpers'

const CARRY = /#\/siir\/[^/]+\/agac\/[^/]+\/uygula$/
const PREVIEW = /#\/siir\/[^/]+\/agac\/[^/]+$/

const target = (page: Page, name: string) =>
  page.getByTestId('carry-target').filter({ has: page.getByText(name, { exact: true }) })
const misfit = (page: Page, name: string) =>
  page.getByTestId('carry-misfit').filter({ has: page.getByText(name, { exact: true }) })
const box = (page: Page, name: string) => target(page, name).getByRole('checkbox')
const take = (page: Page) => page.locator('.top-bar').getByRole('button')
const carryLink = (page: Page) => page.getByRole('link', { name: 'Başka versiyonlara da uygula' })

const version = (id: string, parentId: string | null, name: string, text: string) => ({ id, parentId, name, text })

/** "gece" became "akşam" in one branch; the others are to follow. */
const VERSIONS = [
  version('ana', null, 'Ana hal', 'Gece indi şehre\nsustu herkes\n\nson dize'),
  version('k2', 'ana', '2. kıta', 'Gece indi şehre\nsustu herkes\n\nbambaşka'),
  version('k3', 'k2', '2. kıta, kısa', 'yeni giriş\n\nGece indi şehre\nsustu herkes'),
  version('son', 'ana', 'Farklı son', 'Gece, indi şehre\nsustu herkes'),
  version('iki', 'ana', 'İkili', 'Gece indi şehre\n\nGece indi şehre'),
  version('ak', 'ana', 'akşam', 'Akşam indi şehre\nsustu herkes\n\nson dize'),
]

async function openCarry(page: Page, name = 'akşam'): Promise<void> {
  await openTree(page)
  await treeRow(page, name).click()
  await carryLink(page).click()
  await expect(page.getByRole('heading', { name: 'Başka versiyonlara uygula' })).toBeVisible()
  await pause(page)
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('değişiklik seçilen versiyonlara uygulanır, her biri yeni versiyon olur', async ({ page }) => {
  await newPoem(page, 'Akşam', '')
  await seedVersions(page, VERSIONS, 'ak')
  await openCarry(page)
  await expect(page).toHaveURL(CARRY)

  const change = page.getByRole('region', { name: 'Değişiklik' })
  await expect(change.locator('[data-diff=removed]')).toHaveText(['Gece indi şehre'])
  await expect(change.locator('[data-diff=added]')).toHaveText(['Akşam indi şehre'])

  await expect(page.getByTestId('carry-target')).toHaveCount(2)
  await expect(box(page, '2. kıta')).not.toBeChecked()
  await expect(target(page, '2. kıta')).toContainText('Altında başka versiyon var')
  await expect(box(page, '2. kıta, kısa')).toBeChecked()
  await expect(misfit(page, 'Farklı son')).toContainText('Değişen yer burada yok')
  await expect(misfit(page, 'İkili')).toContainText('Yeri belli değil')
  await expect(page.getByText('Ana hal')).toHaveCount(0)
  await expect(take(page)).toHaveText('1 versiyon al')

  const kısa = target(page, '2. kıta, kısa')
  await expect(kısa.locator('[data-diff=added]')).toHaveText(['Akşam indi şehre'])
  await expect(kısa.locator('[data-diff=same]')).toHaveText(['yeni giriş', '', 'sustu herkes'])
  await expect(kısa.getByRole('button')).toHaveCount(0)
  const ikinci = target(page, '2. kıta')
  await expect(ikinci.locator('[data-diff=added]')).toHaveText(['Akşam indi şehre'])
  await expect(ikinci.locator('[data-diff=same]')).toHaveText(['sustu herkes'])
  await ikinci.getByRole('button', { name: 'Tamamı' }).click()
  await expect(ikinci.locator('[data-diff=same]')).toHaveText(['sustu herkes', '', 'bambaşka'])
  await ikinci.getByRole('button', { name: 'Kısalt' }).click()
  await expect(ikinci.locator('[data-diff=same]')).toHaveText(['sustu herkes'])

  await box(page, '2. kıta').check()
  await expect(page.getByLabel('Değişikliğin adı')).toHaveValue('akşam')
  await page.getByLabel('Değişikliğin adı').fill(' gece yerine akşam ')
  await expect(take(page)).toHaveText('2 versiyon al')
  await take(page).click()
  await expect(page.getByRole('heading', { name: '2 yeni versiyon alındı' })).toBeFocused()
  await pause(page)
  await page.getByRole('button', { name: 'Ağacı gör' }).click()

  await expect(page.getByTestId('tree-row')).toHaveCount(8)
  await expect(treeRow(page, 'akşam')).toContainText('Buradasın')
  expect(await depths(page)).toEqual([0, 1, 2, 2, 2, 1, 1, 1])
  await treeRow(page, '2. kıta, kısa · gece yerine akşam').click()
  expect(await previewText(page)).toBe('yeni giriş\n\nAkşam indi şehre\nsustu herkes')
  await page.goBack()
  await treeRow(page, '2. kıta, kısa').click()
  expect(await previewText(page)).toBe('yeni giriş\n\nGece indi şehre\nsustu herkes')
})

test('değişikliğin bir kısmı uyuyorsa ne olacağı ve ne olmayacağı görünür', async ({ page }) => {
  await newPoem(page, 'Akşam', '')
  await seedVersions(
    page,
    [
      version('ana', null, 'Ana hal', 'bir\niki\nüç\ndört'),
      version('x', 'ana', 'Başka', 'bir\niki\nbaşka\ndört'),
      version('cok', 'ana', 'çok', 'BİR\niki\nÜÇ\ndört'),
    ],
    'cok',
  )
  await openCarry(page, 'çok')
  const row = target(page, 'Başka')
  await expect(box(page, 'Başka')).not.toBeChecked()
  await expect(row).toContainText('2 değişiklikten 1 tanesi uyuyor')
  const result = row.getByTestId('carry-result')
  await expect(result.locator('[data-diff=removed]')).toHaveText(['bir'])
  await expect(result.locator('[data-diff=added]')).toHaveText(['BİR'])
  const leftOut = row.getByTestId('carry-left-out')
  await expect(leftOut).toContainText('uygulanmayacak')
  await expect(leftOut.locator('[data-diff]')).toHaveText(['üç', 'ÜÇ'])

  await box(page, 'Başka').check()
  await take(page).click()
  await pause(page)
  await page.getByRole('button', { name: 'Ağacı gör' }).click()
  await treeRow(page, 'Başka · çok').click()
  expect(await previewText(page)).toBe('BİR\niki\nbaşka\ndört')
})

test('ikinci kez açınca alınmış olanlar yeniden sunulmaz, geri tuşu önizlemeye döner', async ({ page }) => {
  await newPoem(page, 'Akşam', '')
  await seedVersions(page, VERSIONS, 'ak')
  await openCarry(page)
  await take(page).click()
  await expect(page.getByRole('heading', { name: '1 yeni versiyon alındı' })).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(PREVIEW)
  await carryLink(page).click()
  await expect(misfit(page, '2. kıta, kısa')).toContainText('Bu hali zaten altında var')
  await expect(misfit(page, '2. kıta, kısa · akşam')).toContainText('Bu değişiklik zaten var')
  await expect(take(page)).toHaveText('Versiyon al')
  await expect(take(page)).toHaveAttribute('aria-disabled', 'true')
  await pause(page)
  await page.getByRole('link', { name: 'Versiyon', exact: true }).click()
  await expect(page).toHaveURL(PREVIEW)
})

test('yazılmakta olan taslak durur ve yeni versiyona girmez', async ({ page }) => {
  await newPoem(page, 'Akşam', 'gece\nbir')
  await takeVersion(page, 'Ana hal')
  await page.getByLabel('Şiirin').fill('gece\niki')
  await takeVersion(page, 'İki')
  await page.getByLabel('Şiirin').fill('gece\niki, yarım')
  await continueFrom(page, 'Ana hal')
  await page.getByLabel('Şiirin').fill('akşam\nbir')
  await takeVersion(page, 'akşam')
  await openCarry(page)
  await expect(target(page, 'İki')).toContainText('Taslağı var')
  await take(page).click()
  await pause(page)
  await page.getByRole('button', { name: 'Ağacı gör' }).click()
  await expect(treeRow(page, 'İki')).toContainText('Taslak var')
  await treeRow(page, 'İki · akşam').click()
  expect(await previewText(page)).toBe('akşam\niki')
  await page.goBack()
  await treeRow(page, 'İki').click()
  await page.getByRole('button', { name: 'Buradan devam et' }).click()
  await expect(page.getByLabel('Şiirin')).toHaveValue('gece\niki, yarım')
})

test('kaydedilemezse hiçbiri alınmaz, yeniden denenebilir', async ({ page }) => {
  await newPoem(page, 'Akşam', '')
  await seedVersions(page, VERSIONS, 'ak')
  await openCarry(page)
  await box(page, '2. kıta').check()
  await failWrites(page, 'versions')
  await take(page).click()
  await expect(page.getByRole('alert')).toContainText('hiçbir versiyon alınmadı')
  await expect(box(page, '2. kıta')).toBeChecked()
  await restoreWrites(page)
  await take(page).click()
  await expect(page.getByRole('heading', { name: '2 yeni versiyon alındı' })).toBeVisible()
  await expect(page.getByRole('alert')).toHaveCount(0)
})

test('adsız ya da seçimsiz alınmaz', async ({ page }) => {
  await newPoem(page, 'Akşam', '')
  await seedVersions(page, VERSIONS, 'ak')
  await openCarry(page)
  await page.getByLabel('Değişikliğin adı').fill('  ')
  await expect(take(page)).toHaveAttribute('aria-disabled', 'true')
  await take(page).click({ force: true })
  await page.getByLabel('Değişikliğin adı').fill('x')
  await box(page, '2. kıta, kısa').uncheck()
  await expect(take(page)).toHaveAttribute('aria-disabled', 'true')
  await take(page).click({ force: true })
  await pause(page)
  await expect(page.getByRole('heading', { name: 'Başka versiyonlara uygula' })).toBeVisible()
})

test('çift dokunuş bir kez alır ve sonucu geçmez', async ({ page }) => {
  await newPoem(page, 'Akşam', '')
  await seedVersions(page, VERSIONS, 'ak')
  for (const gap of [40, 250]) {
    await openCarry(page)
    if (gap === 250) await box(page, '2. kıta').check()
    await doubleTap(page, take(page), gap)
    await expect(page.getByRole('heading', { name: '1 yeni versiyon alındı' })).toBeVisible()
    await page.getByRole('button', { name: 'Ağacı gör' }).click()
    await expect(page.getByTestId('tree-row')).toHaveCount(gap === 40 ? 7 : 8)
    await page.getByRole('link', { name: 'Şiir', exact: true }).click()
    await pause(page)
  }
})

test('taşınacak değişiklik ya da başka versiyon yoksa düğme çıkmaz', async ({ page }) => {
  await newPoem(page, 'Akşam', 'bir')
  await takeVersion(page, 'Ana hal')
  await page.getByLabel('Şiirin').fill('iki')
  await takeVersion(page, 'İki')
  await openTree(page)
  for (const name of ['Ana hal', 'İki']) {
    await treeRow(page, name).click()
    await expect(page.getByRole('heading', { name })).toBeVisible()
    await expect(carryLink(page)).toHaveCount(0)
    await page.goBack()
  }
  await treeRow(page, 'Ana hal').click()
  await expect(page).toHaveURL(PREVIEW)
  await page.evaluate(() => (location.hash += '/uygula'))
  await expect(page).toHaveURL(PREVIEW)
  await expect(page.getByRole('heading', { name: 'Ana hal' })).toBeVisible()
})

test('uzun adlarla 360 pikselde taşmaz, dokunma hedefleri yeterli', async ({ page }) => {
  const long = 'çokuzunbirversiyonadı'.repeat(5)
  await newPoem(page, 'Akşam', '')
  await seedVersions(page, VERSIONS.map((v) => ({ ...v, name: `${v.name} ${long}` })), 'ak')
  await openCarry(page, `akşam ${long}`)
  await page.getByRole('button', { name: 'Tamamı' }).first().click()
  expect(
    await page.evaluate(() =>
      [document.documentElement, ...document.querySelectorAll('.preview-body')].every((el) => el.scrollWidth <= el.clientWidth),
    ),
  ).toBe(true)
  await expect(take(page)).toBeInViewport({ ratio: 1 })
  const heights = await page
    .locator('.carry button, .carry a, .carry label:has(input), .carry .text-input')
    .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().height))
  expect(heights.length).toBeGreaterThan(5)
  expect(Math.min(...heights)).toBeGreaterThanOrEqual(44)
})
