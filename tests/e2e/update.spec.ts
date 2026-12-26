import { expect, test, type Locator, type Page } from '@playwright/test'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, relative, resolve, sep } from 'node:path'
import { build } from 'vite'
import { failWrites, finishReading, newPoem, openList, slowReading, SNOW_BACKUP, takeVersion } from './helpers'
import { serve } from './site'

/** What the webServer of the config has built. */
const FIRST = resolve('dist')
const elsewhere = (page: Page) => page.getByText('PoemTrace başka bir pencerede açık.')
const offer = (page: Page) => page.getByText('Yeni sürüm hazır')
const renew = (page: Page) => page.getByRole('button', { name: 'Yenile' })
const field = (page: Page) => page.getByLabel('Şiirin')

let second: string
let site: Awaited<ReturnType<typeof serve>>

/** A real next version: its page and its script differ, and so does its service worker. */
test.beforeAll(async () => {
  second = await mkdtemp(join(tmpdir(), 'poemtrace-'))
  await build({
    logLevel: 'warn',
    build: { outDir: second, emptyOutDir: true },
    plugins: [
      {
        name: 'next-version',
        transformIndexHtml: () => [{ tag: 'meta', attrs: { name: 'next-version' }, injectTo: 'head' }],
        renderChunk: (code) => `${code}\nwindow.nextVersion = true`,
      },
    ],
  })
})
test.afterAll(() => rm(second, { recursive: true, force: true }))

test.beforeEach(async () => {
  site = await serve(FIRST)
})
test.afterEach(() => site.stop())

/** Opens the app and waits until its service worker serves this window. */
async function open(page: Page): Promise<void> {
  await page.goto(site.url)
  await page.waitForFunction(() => navigator.serviceWorker.controller)
}

/** A poem on screen with a version and unfinished text over it. */
async function write(page: Page): Promise<void> {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await field(page).fill('bir iki')
}

const mark = (page: Page) => page.evaluate(() => void Object.assign(window, { sameDocument: true }))
const sameDocument = (page: Page) => page.evaluate(() => 'sameDocument' in window)
const isNext = (page: Page) => page.evaluate(() => 'nextVersion' in window)
const waiting = (page: Page) =>
  page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())!.waiting)

/** The next version is published and the browser looks for it. */
async function publishNext(page: Page): Promise<void> {
  site.publish(second)
  await page.evaluate(async () => void (await (await navigator.serviceWorker.getRegistration())!.update()))
}

/** A tap on "Yenile" by someone who has seen the bar: right after it appears, taps are not taken. */
async function tapRenew(page: Page): Promise<void> {
  await expect(offer(page)).toBeVisible()
  await page.waitForTimeout(600)
  await renew(page).click()
}

async function expectNext(page: Page): Promise<void> {
  await expect(page.locator('meta[name=next-version]')).toBeAttached()
  expect(await isNext(page)).toBe(true)
}

async function expectApart(one: Locator, other: Locator): Promise<void> {
  const a = (await one.boundingBox())!
  const b = (await other.boundingBox())!
  expect(a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true)
}

test('alt klasörde bütün dosyalar saklanır, sunucu yokken açılır, bekleyen pencere de', async ({ page, context }) => {
  await open(page)
  await write(page)

  const files = (await readdir(FIRST, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => relative(FIRST, join(entry.parentPath, entry.name)).split(sep).join('/'))
    .filter((name) => !/^(sw|workbox-[\w-]+)\.js$/.test(name))
  const stored = await page.evaluate(async () => {
    const urls: string[] = []
    for (const name of await caches.keys()) {
      for (const request of await (await caches.open(name)).keys()) urls.push(request.url.split('?')[0]!)
    }
    return urls
  })
  expect(stored.sort()).toEqual(files.map((name) => new URL(name, site.url).href).sort())
  expect(files.filter((name) => name.endsWith('.woff2'))).toHaveLength(4)
  expect(site.missing).toEqual([])

  await site.stop()
  await context.setOffline(true)
  await page.reload()
  await expect(field(page)).toHaveValue('bir iki')

  const waitingWindow = await context.newPage()
  await waitingWindow.goto(site.url)
  await expect(elsewhere(waitingWindow)).toBeVisible()
  await page.close()
  await waitingWindow.getByRole('link', { name: 'Yağmur' }).click()
  await expect(field(waitingWindow)).toHaveValue('bir iki')
})

test('yeni sürüm sorar, kendiliğinden yenilemez, Yenile metni ve yeri korur', async ({ page, context }) => {
  await open(page)
  await write(page)
  await expect(offer(page)).toHaveCount(0)
  await mark(page)
  const address = page.url()

  await publishNext(page)
  await expect(offer(page)).toBeVisible()
  await expectApart(renew(page), page.getByRole('button', { name: 'Versiyon al' }))
  await expectApart(renew(page), field(page))
  expect((await renew(page).boundingBox())!.height).toBeGreaterThanOrEqual(44)
  await page.waitForTimeout(1000)
  expect(await sameDocument(page)).toBe(true)
  expect(await waiting(page)).toBe(true)

  // Reloaded without Yenile while the app stays open: still the old version, still asking.
  await page.reload()
  await expect(offer(page)).toBeVisible()
  expect(await isNext(page)).toBe(false)

  await field(page).fill('bir iki üç')
  await tapRenew(page)
  await expectNext(page)
  await expect(field(page)).toHaveValue('bir iki üç')
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
  expect(page.url()).toBe(address)
  await expect(offer(page)).toHaveCount(0)

  await site.stop()
  await context.setOffline(true)
  await page.reload()
  await expectNext(page)
  await expect(field(page)).toHaveValue('bir iki üç')
})

test('Yenile süren kaydı bekler, sonra yeni sürüme geçer', async ({ page }) => {
  await open(page)
  await write(page)
  await publishNext(page)
  await expect(offer(page)).toBeVisible()
  await mark(page)
  // Drafts cannot be written for as long as this other write to their store goes on.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('poemtrace')
      request.onsuccess = () => resolve(request.result)
    })
    const store = db.transaction('drafts', 'readwrite').objectStore('drafts')
    let release = false
    const hold = () => {
      if (!release) store.count().onsuccess = hold
    }
    hold()
    Object.assign(window, { release: () => (release = true) })
  })
  await field(page).fill('bir iki üç')
  await tapRenew(page)
  await page.waitForTimeout(1000)
  expect(await sameDocument(page)).toBe(true)
  expect(await waiting(page)).toBe(true)

  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await expectNext(page)
  await expect(field(page)).toHaveValue('bir iki üç')
})

test('kaydedilemeyen metin varken Yenile sayfayı yenilemez', async ({ page }) => {
  await open(page)
  await write(page)
  await publishNext(page)
  await expect(offer(page)).toBeVisible()
  await mark(page)
  await failWrites(page, 'drafts')
  await field(page).fill('bir iki üç')
  await tapRenew(page)
  await page.waitForTimeout(1000)
  expect(await sameDocument(page)).toBe(true)
  expect(await waiting(page)).toBe(true)
  await expect(field(page)).toHaveValue('bir iki üç')
  await expect(page.getByText('Kaydedilemedi')).toBeVisible()
  await expect(renew(page)).toHaveAttribute('aria-disabled', 'false')
})

test('bekleyen pencere varken Yenile şiirleri bu pencerede tutar, öteki kendiliğinden yenilenmez', async ({
  page,
  context,
}) => {
  await open(page)
  await write(page)
  const other = await context.newPage()
  await other.goto(site.url)
  await expect(elsewhere(other)).toBeVisible()
  await mark(other)

  await publishNext(page)
  await tapRenew(page)
  await expectNext(page)
  await expect(field(page)).toHaveValue('bir iki')
  // Longer than a waiting window takes to get the poems once they are free.
  await page.waitForTimeout(1500)
  await expect(field(page)).toHaveValue('bir iki')
  await expect(elsewhere(other)).toBeVisible()
  expect(await sameDocument(other)).toBe(true)

  // It still runs the old version, and says so once it has the poems.
  await page.close()
  await other.getByRole('link', { name: 'Yağmur' }).click()
  await expect(field(other)).toHaveValue('bir iki')
  await expect(offer(other)).toBeVisible()
  expect(await sameDocument(other)).toBe(true)
  await tapRenew(other)
  await expectNext(other)
  await expect(field(other)).toHaveValue('bir iki')
})

test('açık kalan uygulama öne gelince en çok saatte bir yeni sürüme bakar, internetsizken sessiz', async ({
  page,
  context,
}) => {
  const errors: string[] = []
  page.on('pageerror', (error) => errors.push(error.message))
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()))
  await page.addInitScript(() => {
    const { update } = ServiceWorkerRegistration.prototype
    let checks = 0
    ServiceWorkerRegistration.prototype.update = function () {
      checks++
      return update.call(this)
    }
    Object.defineProperty(window, 'checks', { get: () => checks })
  })
  await page.clock.install()
  await open(page)
  await newPoem(page, 'Yağmur', 'bir')
  const checks = () => page.evaluate(() => (window as unknown as { checks: number }).checks)
  const comeBack = () => page.evaluate(() => void document.dispatchEvent(new Event('visibilitychange')))

  await comeBack()
  await page.clock.fastForward('59:00')
  await comeBack()
  expect(await checks()).toBe(0)

  await context.setOffline(true)
  site.cut(true)
  await page.clock.fastForward('02:00')
  await comeBack()
  await comeBack()
  expect(await checks()).toBe(1)
  await expect.poll(() => site.dropped).toBeGreaterThan(0)
  await page.waitForTimeout(500)
  await expect(offer(page)).toHaveCount(0)
  await expect(page.getByRole('alert')).toHaveCount(0)

  await context.setOffline(false)
  site.cut(false)
  site.publish(second)
  await page.clock.fastForward('01:00:00')
  await comeBack()
  expect(await checks()).toBe(2)
  await expect(offer(page)).toBeVisible()
  expect(errors).toEqual([])
})

test('tümüyle kapatılıp açılan uygulama Yenile olmadan yeni sürümle gelir', async ({ page, context }) => {
  await open(page)
  await write(page)
  await publishNext(page)
  await expect(offer(page)).toBeVisible()
  const address = page.url()
  await page.close()

  const reopened = await context.newPage()
  await reopened.goto(address)
  await expectNext(reopened)
  await expect(field(reopened)).toHaveValue('bir iki')
  await expect(offer(reopened)).toHaveCount(0)
})

test('şiirler açılamayan sürümde de Yenile çıkar ve düzelten sürüme geçirir', async ({ page }) => {
  // A release that cannot open the poems; the next one can.
  await page.addInitScript(() => {
    const { open } = IDBFactory.prototype
    IDBFactory.prototype.open = function (name, version) {
      if (localStorage.getItem('broken') && !document.querySelector('meta[name=next-version]')) {
        throw new DOMException('Broken', 'UnknownError')
      }
      return open.call(this, name, version)
    }
  })
  await open(page)
  await write(page)
  await openList(page)
  await page.evaluate(() => localStorage.setItem('broken', 'yes'))
  await page.reload()
  const failure = page.getByRole('heading', { name: 'Şiirler açılamadı' })
  await expect(failure).toBeVisible()

  await publishNext(page)
  await expect(offer(page)).toBeVisible()
  await expectApart(renew(page), page.locator('.notice'))
  await tapRenew(page)
  await expectNext(page)
  await expect(page.getByTestId('poem-item')).toContainText('Yağmur')
  await expect(failure).toHaveCount(0)
})

test('bekleyen pencere Burada kullan ile yeni sürümü de alabilir', async ({ page, context }) => {
  await open(page)
  await write(page)
  const other = await context.newPage()
  await other.goto(site.url)
  await expect(elsewhere(other)).toBeVisible()
  await publishNext(page)

  await other.getByRole('button', { name: 'Burada kullan' }).click()
  await tapRenew(other)
  await expectNext(other)
  await expect(other.getByTestId('poem-item')).toContainText('Yağmur')
})

test('süren yedek yüklemesi bitmeden Yenile sayfayı yenilemez', async ({ page }) => {
  await open(page)
  await write(page)
  await openList(page)
  await publishNext(page)
  await expect(offer(page)).toBeVisible()
  await mark(page)
  // The import cannot write for as long as this other write to the same store goes on.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('poemtrace')
      request.onsuccess = () => resolve(request.result)
    })
    const store = db.transaction('versions', 'readwrite').objectStore('versions')
    let release = false
    const hold = () => {
      if (!release) store.count().onsuccess = hold
    }
    hold()
    Object.assign(window, { release: () => (release = true) })
  })
  const backup = {
    app: 'poemtrace',
    schema: 1,
    exportedAt: 1,
    poems: [{ id: 'p', title: 'Kar', titleUpdatedAt: 1, createdAt: 1 }],
    versions: [{ id: 'v', poemId: 'p', parentId: null, name: 'Ana hal', nameUpdatedAt: 1, text: 'kar', createdAt: 1 }],
  }
  await page.getByLabel('Yedekten yükle').setInputFiles({
    name: 'yedek.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(backup)),
  })
  await tapRenew(page)
  await page.waitForTimeout(1000)
  expect(await sameDocument(page)).toBe(true)
  expect(await waiting(page)).toBe(true)

  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await expectNext(page)
  await expect(page.getByTestId('poem-item')).toHaveCount(2)
})

test('yeni çıkan çubuk, yapılmakta olan dokunuşu almaz', async ({ page }) => {
  await open(page)
  await write(page)
  await mark(page)
  // A tap that lands on "Yenile" the moment it appears, as one begun before it would.
  await page.evaluate(() => {
    new MutationObserver((_, observer) => {
      const button = [...document.querySelectorAll('button')].find((found) => found.textContent === 'Yenile')
      if (!button) return
      observer.disconnect()
      button.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 1 }))
    }).observe(document, { childList: true, subtree: true })
  })
  await publishNext(page)
  await expect(offer(page)).toBeVisible()
  await page.waitForTimeout(1000)
  expect(await sameDocument(page)).toBe(true)
  expect(await waiting(page)).toBe(true)

  await tapRenew(page)
  await expectNext(page)
})

/** From the list: chooses a backup whose reading ends only at finishReading(). */
async function chooseSlowFile(page: Page): Promise<void> {
  await slowReading(page)
  await page.getByLabel('Yedekten yükle').setInputFiles({
    name: 'yedek.json',
    mimeType: 'application/json',
    buffer: Buffer.from(SNOW_BACKUP),
  })
}

test('Yenile okunmakta olan yedeği bekler, başka ekranlar beklemez', async ({ page }) => {
  await open(page)
  await write(page)
  await openList(page)
  await publishNext(page)
  await expect(offer(page)).toBeVisible()
  await mark(page)
  await chooseSlowFile(page)
  await tapRenew(page)
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await field(page).fill('bir iki üç')
  await page.waitForTimeout(1000)
  expect(await sameDocument(page)).toBe(true)
  expect(await waiting(page)).toBe(true)

  await finishReading(page)
  await expectNext(page)
  await expect(field(page)).toHaveValue('bir iki üç')
  await openList(page)
  await expect(page.getByTestId('poem-item')).toHaveCount(2)
})

test('okunması bitmeyen dosya Yenile düğmesini sonsuza dek kilitlemez, hatası görünür kalır', async ({ page }) => {
  await page.clock.install()
  await open(page)
  await write(page)
  await openList(page)
  await publishNext(page)
  await expect(offer(page)).toBeVisible()
  await mark(page)
  await chooseSlowFile(page)
  await page.clock.fastForward(1_000)
  await renew(page).click()
  await expect(renew(page)).toHaveAttribute('aria-disabled', 'true')

  await page.clock.fastForward(61_000)
  await expect(page.getByRole('alert')).toContainText('Dosya okunamadı, çok uzun sürdü.')
  await expect(renew(page)).toHaveAttribute('aria-disabled', 'false')
  expect(await sameDocument(page)).toBe(true)

  await renew(page).click()
  await expectNext(page)
})
