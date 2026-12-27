import { expect, test, type Page } from '@playwright/test'
import { doubleTap, newPoem, openTree, pause, seedVersions, takeVersion, treeRow } from './helpers'

const VERSIONS = [
  { id: 'ana', parentId: null, name: 'Ana hal', text: 'bir\niki\nüç' },
  { id: 'a', parentId: 'ana', name: 'Kısa', text: 'bir\niki' },
  { id: 'a1', parentId: 'a', name: 'Kısa, son', text: 'bir\niki buçuk' },
  { id: 'b', parentId: 'ana', name: 'Uzun', text: 'bir\niki\nüç\ndört' },
  { id: 'b1', parentId: 'b', name: 'Uzun, geri', text: 'bir\niki\nüç' },
]
const TREE = /#\/siir\/[^/]+\/agac$/
const COMPARISON = /#\/siir\/[^/]+\/agac\/[^/]+\/kiyasla\/[^/]+$/

const compare = (page: Page) => page.getByRole('button', { name: 'Kıyasla' })
const cancel = (page: Page) => page.getByRole('button', { name: 'İptal' })
const lines = (page: Page, type: 'same' | 'added' | 'removed') => page.locator(`[data-diff=${type}]`)

async function openComparing(page: Page, versions = VERSIONS): Promise<void> {
  await newPoem(page, 'Yağmur', '')
  await seedVersions(page, versions, 'a1')
  await openTree(page)
  await compare(page).click()
  await pause(page)
}

async function pick(page: Page, from: string, to: string): Promise<void> {
  await treeRow(page, from).click()
  await expect(page.getByText('Sonraki versiyonu seç.')).toBeVisible()
  await treeRow(page, to).click()
  await expect(page).toHaveURL(COMPARISON)
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('ayrı dallardaki iki versiyon kıyaslanır: ilk seçilen önceki, ikinci seçilen sonrakidir', async ({ page }) => {
  await openComparing(page)
  await expect(page.getByText('Önceki versiyonu seç.')).toBeVisible()
  await treeRow(page, 'Kısa, son').click()
  await expect(treeRow(page, 'Kısa, son')).toHaveAttribute('aria-pressed', 'true')
  await expect(treeRow(page, 'Kısa, son')).toContainText('Önceki')
  await expect(page).toHaveURL(TREE)
  await treeRow(page, 'Uzun').click()

  await expect(page).toHaveURL(COMPARISON)
  await expect(page.getByTestId('compared')).toHaveText([/Önceki\s*Kısa, son/, /Sonraki\s*Uzun/])
  await expect(lines(page, 'same')).toHaveText(['bir'])
  await expect(lines(page, 'removed')).toHaveText(['iki buçuk'])
  await expect(lines(page, 'added')).toHaveText(['iki', 'üç', 'dört'])

  await page.reload()
  await expect(lines(page, 'removed')).toHaveText(['iki buçuk'])
  await page.getByRole('link', { name: 'Ağaç' }).click()
  await expect(page).toHaveURL(TREE)

  // The other way round, the same lines change sides.
  await compare(page).click()
  await pause(page)
  await pick(page, 'Uzun', 'Kısa, son')
  await expect(lines(page, 'removed')).toHaveText(['iki', 'üç', 'dört'])
  await expect(lines(page, 'added')).toHaveText(['iki buçuk'])
})

test('metinleri aynıysa söyler', async ({ page }) => {
  await openComparing(page)
  await pick(page, 'Ana hal', 'Uzun, geri')
  await expect(page.getByText('Bu iki versiyonun metni aynı.')).toBeVisible()
  await expect(lines(page, 'same')).toHaveText(['bir', 'iki', 'üç'])
})

test('yanlış seçim geri alınır, İptal ağacı eski haline döndürür', async ({ page }) => {
  await openComparing(page)
  await treeRow(page, 'Kısa').click()
  await pause(page)
  await treeRow(page, 'Kısa').click()
  await expect(page.getByText('Önceki versiyonu seç.')).toBeVisible()
  await expect(page.locator('[aria-pressed=true]')).toHaveCount(0)
  await treeRow(page, 'Uzun').click()
  await cancel(page).click()
  await expect(cancel(page)).toHaveCount(0)
  await expect(page).toHaveURL(TREE)
  await pause(page)
  await treeRow(page, 'Kısa').click()
  await expect(page.getByRole('button', { name: 'Buradan devam et' })).toBeVisible()
})

test('geri tuşu kıyaslamadan ağaca, oradan şiire götürür', async ({ page }) => {
  await openComparing(page)
  await pick(page, 'Ana hal', 'Uzun')
  await page.goBack()
  await expect(page).toHaveURL(TREE)
  await expect(compare(page)).toBeVisible()
  await page.goBack()
  await expect(page.getByTestId('current-version')).toHaveText('Kısa, son')
})

test('tek versiyonda düğme yoktur, dalsız iki versiyonda vardır', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await openTree(page)
  await expect(compare(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Şiir', exact: true }).click()
  await page.getByLabel('Şiirin').fill('bir iki')
  await takeVersion(page, 'Uzun')
  await openTree(page)
  await expect(compare(page)).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Düzenle' })).toHaveCount(0)
})

test('olmayan versiyon ağaca götürür', async ({ page }) => {
  await openComparing(page)
  await page.goto(`${new URL(page.url()).hash}/ana/kiyasla/yok`)
  await expect(page).toHaveURL(TREE)
  await expect(treeRow(page, 'Ana hal')).toBeVisible()
})

for (const gap of [40, 250]) {
  test(`çift dokunuş seçimi geri almaz, ${gap} ms`, async ({ page }) => {
    await openComparing(page)
    await doubleTap(page, treeRow(page, 'Kısa'), gap)
    await expect(treeRow(page, 'Kısa')).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByText('Sonraki versiyonu seç.')).toBeVisible()
  })
}

test('uzun adlar ve derin dallar ekrana sığar', async ({ page }) => {
  const long = 'Çok uzun bir versiyon adı, '.repeat(4).trim()
  await openComparing(page, [
    { id: 'ana', parentId: null, name: long, text: 'bir' },
    { id: 'a1', parentId: 'ana', name: `${long} 2`, text: 'iki' },
  ])
  await expect(cancel(page)).toBeInViewport({ ratio: 1 })
  await pick(page, long, `${long} 2`)
  await expect(page.getByTestId('compared')).toHaveCount(2)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
