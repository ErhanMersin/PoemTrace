import { expect, test, type BrowserContext, type Page } from '@playwright/test'
import { AFTER_CLOSE, doubleTap, failWrites, newPoem, openList, takeVersion } from './helpers'

const elsewhere = (page: Page) => page.getByText('PoemTrace başka bir pencerede açık.')

async function openSecond(context: BrowserContext): Promise<Page> {
  const second = await context.newPage()
  await second.goto('./')
  await expect(elsewhere(second)).toBeVisible()
  return second
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('ikinci pencere bekler, birincisi kapanınca kendiliğinden sürer', async ({ page, context }) => {
  await newPoem(page, 'Yağmur', 'bir')
  const second = await openSecond(context)
  await expect(second.getByText('Şiirlerin güvende. Burada devam etmek için “Burada kullan”a dokun.')).toBeVisible()
  await expect(second.getByRole('button', { name: 'Yeni şiir' })).toHaveCount(0)
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir')

  await page.close()
  await second.getByRole('link', { name: 'Yağmur' }).click()
  await expect(second.getByLabel('Şiirin')).toHaveValue('bir')
})

test('Burada kullan yeri alır, geri alan pencere güncel hali görür', async ({ page, context }) => {
  await newPoem(page, 'Yağmur', 'bir')
  const second = await openSecond(context)
  await second.getByRole('button', { name: 'Burada kullan' }).click()
  await expect(elsewhere(page)).toBeVisible()
  await expect(page.getByLabel('Şiirin')).toHaveCount(0)

  await second.getByRole('link', { name: 'Yağmur' }).click()
  await takeVersion(second, 'Ana hal')
  await page.getByRole('button', { name: 'Burada kullan' }).click()
  await expect(elsewhere(second)).toBeVisible()
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
  await page.getByLabel('Şiirin').fill('bir\n\nyeni kıta')

  // The window that lost its place waits again, and goes on with what was stored.
  await page.close()
  await expect(second.getByLabel('Şiirin')).toHaveValue('bir\n\nyeni kıta', AFTER_CLOSE)
})

test('Burada kullan çift dokunuşta alttaki şiiri açmaz', async ({ page, context }) => {
  await newPoem(page, 'Yağmur', 'bir')
  const second = await openSecond(context)
  await doubleTap(second, second.getByRole('button', { name: 'Burada kullan' }), 250, 60)
  await expect(second.getByTestId('poem-item')).toHaveCount(1)
})

test('kaydedemeyen pencerenin metnini yerine geçen saklar, başka kayıtlar onu silmez', async ({ page, context }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await failWrites(page, 'drafts')
  await page.getByLabel('Şiirin').fill('bir iki')
  await expect(page.getByText('Kaydedilemedi')).toBeVisible()

  const second = await openSecond(context)
  await second.getByRole('button', { name: 'Burada kullan' }).click()
  await newPoem(second, 'Kar', 'üç')
  await page.close()
  await openList(second)
  await second.getByRole('link', { name: 'Yağmur' }).click()
  await expect(second.getByLabel('Şiirin')).toHaveValue('bir iki')
})

test('uykudayken yerini kaptıran pencere uyanınca yeni metni bozmaz', async ({ page, context }) => {
  await newPoem(page, 'Yağmur', '')
  await page.getByLabel('Şiirin').pressSequentially('eski')
  const first = await context.newCDPSession(page)
  await first.send('Page.setWebLifecycleState', { state: 'frozen' })

  const second = await openSecond(context)
  await second.getByRole('button', { name: 'Burada kullan' }).click()
  await second.getByRole('link', { name: 'Yağmur' }).click()
  await second.getByLabel('Şiirin').fill('eski ve yeni')
  await first.send('Page.setWebLifecycleState', { state: 'active' })
  await expect(elsewhere(page)).toBeVisible()
  await second.close()
  await expect(page.getByLabel('Şiirin')).toHaveValue('eski ve yeni', AFTER_CLOSE)
})

test('kilit desteği yoksa uygulama yine çalışır', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(navigator, 'locks', { value: undefined }))
  await page.reload()
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
})
