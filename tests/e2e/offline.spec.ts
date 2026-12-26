import { expect, test, type Page } from '@playwright/test'
import { continueFrom, newPoem, openList, openTree, pause, takeVersion, treeRow } from './helpers'

const ready = (page: Page) => page.evaluate(() => navigator.serviceWorker.ready.then(() => {}))

test('internetsiz açılır ve versiyon alır', async ({ page, context }) => {
  await page.goto('./')
  await ready(page)
  await context.setOffline(true)
  await page.reload()
  await newPoem(page, 'Çevrimdışı', 'bir')
  await takeVersion(page, 'Ana hal')
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
  // Both fonts, also the letters that are in their second file.
  const loaded = await page.evaluate(async () => {
    const faces = await Promise.all([document.fonts.load('1em Alegreya', 'ağ'), document.fonts.load('500 1em "Alegreya Sans"', 'ağ')])
    return faces.map((found) => found.map((face) => face.status))
  })
  expect(loaded).toEqual([
    ['loaded', 'loaded'],
    ['loaded', 'loaded'],
  ])
})

test('kendi adresi dışına istek yapmaz', async ({ page, context, baseURL }) => {
  const foreignRequests: string[] = []
  const own = new URL(baseURL!).origin
  context.on('request', (request) => {
    const url = new URL(request.url())
    if (url.protocol !== 'blob:' && url.protocol !== 'data:' && url.origin !== own) foreignRequests.push(url.href)
  })
  await page.goto('./')
  await ready(page)
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await page.getByLabel('Şiirin').fill('bir iki')
  await takeVersion(page, 'Uzun hal')
  await continueFrom(page, 'Ana hal')
  await openTree(page)
  await treeRow(page, 'Uzun hal').click()
  await expect(page.getByRole('button', { name: 'Buradan devam et' })).toBeVisible()
  await page.getByRole('link', { name: 'Ağaç' }).click()
  await pause(page) // The next link is on the same spot.
  await page.getByRole('link', { name: 'Şiir', exact: true }).click()
  await pause(page)
  await openList(page)
  await page.getByRole('region', { name: 'Yedek' }).getByRole('link', { name: 'Yedek al' }).click()
  await page.getByRole('button', { name: 'Hepsini ekle' }).click()
  const download = page.waitForEvent('download')
  await page.getByRole('button', { name: '1 şiiri yedekle' }).click()
  await download
  await openList(page)
  await page.reload()
  await expect(page.getByTestId('poem-item')).toHaveCount(1)
  expect(foreignRequests).toEqual([])
})

test('ana ekrana eklenebilir: bildirim dosyası ve simgeler tamam', async ({ page, request }) => {
  await page.goto('./')
  const address = await page.locator('link[rel=manifest]').evaluate((link: HTMLLinkElement) => link.href)
  const manifest = await (await request.get(address)).json()
  expect(manifest).toMatchObject({
    name: 'PoemTrace',
    short_name: 'PoemTrace',
    lang: 'tr',
    display: 'standalone',
    start_url: './',
    scope: './',
    theme_color: '#17202c',
    background_color: '#17202c',
  })
  expect(manifest.description).toContain('Şiir')
  expect(manifest.icons.map((icon: { sizes: string; purpose?: string }) => `${icon.sizes} ${icon.purpose ?? 'any'}`)).toEqual([
    '192x192 any',
    '512x512 any',
    '512x512 maskable',
  ])

  const icons = [
    ...manifest.icons.map((icon: { src: string; sizes: string }) => ({ url: new URL(icon.src, address).href, size: icon.sizes })),
    { url: await page.locator('link[rel=apple-touch-icon]').evaluate((link: HTMLLinkElement) => link.href), size: '180x180' },
  ]
  for (const { url, size } of icons) {
    const actual = await page.evaluate(async (source) => {
      const image = new Image()
      image.src = source
      await image.decode()
      return `${image.naturalWidth}x${image.naturalHeight}`
    }, url)
    expect(actual, url).toBe(size)
  }
})

for (const [scheme, color] of [
  ['light', '#f1f4f5'],
  ['dark', '#17202c'],
] as const) {
  test(`tarayıcı çubuğu sayfanın rengindedir, ${scheme}`, async ({ page }) => {
    await page.emulateMedia({ colorScheme: scheme })
    await page.goto('./')
    const bar = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLMetaElement>('meta[name=theme-color]')]
        .filter((meta) => matchMedia(meta.media).matches)
        .map((meta) => meta.content),
    )
    expect(bar).toEqual([color])
    const background = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--page'))
    expect(background).toBe(color)
  })
}

for (const answer of ['evet', 'hayır', 'hata', 'yok'] as const) {
  test(`kalıcı saklama açılışta bir kez istenir, sonuç ne olursa olsun sessiz: ${answer}`, async ({ page }) => {
    const errors: string[] = []
    page.on('pageerror', (error) => errors.push(error.message))
    await page.addInitScript((answer) => {
      let asked = 0
      const persist = async () => {
        asked++
        if (answer === 'hata') throw new DOMException('No', 'SecurityError')
        return answer === 'evet'
      }
      Object.defineProperty(StorageManager.prototype, 'persist', {
        value: answer === 'yok' ? undefined : persist,
        configurable: true,
      })
      Object.defineProperty(window, 'asked', { get: () => asked })
    }, answer)
    await page.goto('./')
    await newPoem(page, 'Yağmur', 'bir')
    await openList(page)
    expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(answer === 'yok' ? 0 : 1)
    await expect(page.getByRole('alert')).toHaveCount(0)
    expect(errors).toEqual([])
  })
}

test('telefonun alt çubuğu ve açılış ekranı koyu sayfanın rengindedir', async ({ page }) => {
  await page.emulateMedia({ colorScheme: 'dark' })
  await page.goto('./')
  const href = (await page.locator('link[rel="manifest"]').getAttribute('href'))!
  const manifest = await (await page.request.get(new URL(href, page.url()).href)).json()
  const [r, g, b] = [1, 3, 5].map((at) => parseInt(manifest.theme_color.slice(at, at + 2), 16))
  await expect(page.locator('body')).toHaveCSS('background-color', `rgb(${r}, ${g}, ${b})`)
  expect(manifest.background_color).toBe(manifest.theme_color)
})
