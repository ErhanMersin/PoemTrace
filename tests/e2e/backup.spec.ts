import { expect, test, type Download, type Page } from '@playwright/test'
import { continueFrom, doubleTap, failWrites, newPoem, openList, pause, restoreWrites, takeVersion } from './helpers'

const FILE_NAME = /^poemtrace-yedek-\d{4}-\d{2}-\d{2}\.json$/
const DRAFTS = '1 şiirde versiyon alınmamış taslak var, yedeğe girmez.'
const DONE = "Yedek indirildi. Telefonun dışında da bir yerde sakla, örneğin Google Drive'da."
const NOT_OURS = 'Bu dosya bir PoemTrace yedeği değil.'

const panel = (page: Page) => page.getByRole('region', { name: 'Yedek' })
const exportButton = (page: Page) => panel(page).getByRole('button', { name: 'Yedek al' })
const picker = (page: Page) => page.getByLabel('Yedekten yükle')
const reminder = (page: Page) => page.getByTestId('backup-reminder')
const items = (page: Page) => page.getByTestId('poem-item')

async function backUp(page: Page): Promise<Download> {
  const download = page.waitForEvent('download')
  await exportButton(page).click()
  return download
}

/** A file made in the page. Its content is text, or that many zero bytes. */
const choose = (page: Page, content: string | number | number[]) =>
  picker(page).evaluate((input: HTMLInputElement, content) => {
    const part = typeof content === 'string' ? content : new Uint8Array(content as number)
    const files = new DataTransfer()
    files.items.add(new File([part], 'yedek.json'))
    input.files = files.files
    input.dispatchEvent(new Event('change', { bubbles: true }))
  }, content)

/** From the list: a poem with one version, back on the list. */
async function onePoem(page: Page): Promise<void> {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await openList(page)
}

/** From the editor: writes a text over the current version and names it. */
async function write(page: Page, text: string, name: string): Promise<void> {
  await page.getByLabel('Şiirin').fill(text)
  await takeVersion(page, name)
}

/** Stores many poems of one version each, and shows the list. */
async function seedPoems(page: Page, count: number): Promise<void> {
  await expect(picker(page)).toBeAttached()
  await page.evaluate(async (count) => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('poemtrace')
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction(['poems', 'versions'], 'readwrite')
    for (let i = 1; i <= count; i++) {
      tx.objectStore('poems').add({ id: `p${i}`, title: `Şiir ${i}`, titleUpdatedAt: i, createdAt: i })
      const version = { id: `v${i}`, poemId: `p${i}`, parentId: null, name: 'Ana hal', text: 'bir' }
      tx.objectStore('versions').add({ ...version, nameUpdatedAt: i, createdAt: i })
    }
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  }, count)
  await page.reload()
  await expect(items(page)).toHaveCount(count)
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('yedek başka cihazda ağacı kurar', async ({ page, browser }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await write(page, 'bir iki', 'Uzun hal')
  await continueFrom(page, 'Ana hal')
  await write(page, 'bir üç', 'Kısa hal')
  await openList(page)
  const download = await backUp(page)
  expect(download.suggestedFilename()).toMatch(FILE_NAME)
  await expect(page.getByRole('status')).toHaveText(DONE)

  const context = await browser.newContext()
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.getByText('Burada henüz şiir yok')).toBeVisible()
  await picker(other).setInputFiles(await download.path())
  await expect(other.getByRole('status')).toHaveText('1 şiir, 3 versiyon eklendi.')
  await expect(items(other)).toContainText('Yağmur')
  await expect(other.getByTestId('version-count')).toHaveText('3 versiyon')
  await other.getByRole('link', { name: 'Yağmur' }).click()
  await other.getByRole('link', { name: 'Ağaç' }).click()
  await expect(other.getByTestId('tree-row')).toHaveCount(3)
  await context.close()
})

test('iki cihazda devam edilen şiir iki dal olur, taslak durur, aynı dosya çoğaltmaz', async ({ page, browser }) => {
  await onePoem(page)
  const context = await browser.newContext()
  const other = await context.newPage()
  await other.goto('./')
  await picker(other).setInputFiles(await (await backUp(page)).path())
  await expect(items(other)).toHaveCount(1)

  await page.getByRole('link', { name: 'Yağmur' }).click()
  await write(page, 'bir telefonda', 'Telefon')
  await openList(page)
  // The same spot as the download before.
  await pause(page)
  const fromPhone = await (await backUp(page)).path()

  await other.getByRole('link', { name: 'Yağmur' }).click()
  await write(other, 'bir masada', 'Bilgisayar')
  await other.getByLabel('Şiirin').fill('bir masada yarım')
  await openList(other)
  await picker(other).setInputFiles(fromPhone)
  await expect(other.getByRole('status')).toHaveText('0 şiir, 1 versiyon eklendi.')
  await picker(other).setInputFiles(fromPhone)
  await expect(other.getByRole('status')).toHaveText('Her şey zaten güncel.')
  await expect(other.getByTestId('version-count')).toHaveText('3 versiyon')

  await other.getByRole('link', { name: 'Yağmur' }).click()
  await expect(other.getByLabel('Şiirin')).toHaveValue('bir masada yarım')
  await other.getByRole('link', { name: 'Ağaç' }).click()
  await expect(other.getByTestId('tree-row')).toHaveCount(3)
  await expect(other.getByTestId('tree-row').filter({ hasText: 'Telefon' })).toBeVisible()
  await expect(other.getByTestId('tree-row').filter({ hasText: 'Bilgisayar' })).toBeVisible()
  await context.close()
})

test('bozuk dosya hata verir, şiirler durur, aynı dosya yeniden seçilebilir', async ({ page }) => {
  await onePoem(page)
  await choose(page, 'merhaba')
  await expect(page.getByRole('alert')).toHaveText(NOT_OURS)
  await expect(items(page)).toHaveCount(1)
  await expect(picker(page)).toHaveValue('')

  await choose(page, '{"app":"poemtrace","schema":1}')
  await expect(page.getByRole('alert')).toHaveText('Yedek dosyası bozuk, hiçbir şey yüklenmedi.')
  await expect(items(page)).toHaveCount(1)
})

test('metin olmayan ve çok büyük dosya mesajla biter', async ({ page }) => {
  await onePoem(page)
  await choose(page, 4096)
  await expect(page.getByRole('alert')).toHaveText(NOT_OURS)

  await choose(page, 60 * 1024 * 1024)
  await expect(page.getByRole('alert')).toHaveText('Dosya çok büyük, yüklenemedi. Hiçbir şey değişmedi.')
  await expect(items(page)).toHaveCount(1)
})

test('yükleme kaydedilemezse bunu söyler, aynı dosya yeniden seçilince yüklenir', async ({ page, browser }) => {
  await onePoem(page)
  const file = await (await backUp(page)).path()
  const context = await browser.newContext()
  const other = await context.newPage()
  await other.goto('./')
  await expect(picker(other)).toBeAttached()
  await failWrites(other, 'versions')
  await picker(other).setInputFiles(file)
  await expect(other.getByRole('alert')).toHaveText('Yedek yüklenemedi. Hiçbir şey değişmedi.')
  await expect(items(other)).toHaveCount(0)
  await expect(picker(other)).toHaveValue('')

  await restoreWrites(other)
  await picker(other).setInputFiles(file)
  await expect(other.getByRole('status')).toHaveText('1 şiir, 1 versiyon eklendi.')
  await expect(other.getByRole('alert')).toHaveCount(0)
  await expect(items(other)).toContainText('Yağmur')
  await context.close()
})

test('taslak varsa yedek alırken söylenir', async ({ page }) => {
  await onePoem(page)
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await page.getByLabel('Şiirin').fill('bir iki')
  await openList(page)
  await backUp(page)
  await expect(page.getByRole('status')).toHaveText(`${DONE} ${DRAFTS}`)
})

test('saklanamayan metin de taslak sayılır', async ({ page }) => {
  await onePoem(page)
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await failWrites(page, 'drafts')
  await page.getByLabel('Şiirin').fill('bir iki')
  await expect(page.getByText('Kaydedilemedi')).toBeVisible()
  await openList(page)
  await backUp(page)
  await expect(page.getByRole('status')).toContainText(DRAFTS)
})

test('versiyon yoksa dosya inmez', async ({ page }) => {
  const downloads: Download[] = []
  page.on('download', (download) => downloads.push(download))
  await exportButton(page).click()
  await expect(page.getByRole('status')).toHaveText('Yedeklenecek versiyon yok.')
  await newPoem(page, 'Yağmur', 'bir')
  await openList(page)
  await exportButton(page).click()
  await expect(page.getByRole('status')).toHaveText(`Yedeklenecek versiyon yok. ${DRAFTS}`)
  expect(downloads).toHaveLength(0)
})

test('hatırlatma 5. versiyonda çıkar, yedekten sonra kaybolur', async ({ page }) => {
  await newPoem(page, 'Yağmur', '1')
  for (let i = 1; i <= 4; i++) await write(page, `${i}`, `Hal ${i}`)
  await openList(page)
  await expect(exportButton(page)).toBeVisible()
  await expect(reminder(page)).toHaveCount(0)
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await write(page, '5', 'Hal 5')
  await openList(page)
  await expect(reminder(page)).toContainText('Son yedekten beri 5 yeni versiyon var.')

  const download = page.waitForEvent('download')
  await reminder(page).getByRole('button', { name: 'Yedek al' }).click()
  await download
  await expect(reminder(page)).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText(DONE)
  await page.reload()
  await expect(exportButton(page)).toBeVisible()
  await expect(reminder(page)).toHaveCount(0)
})

test('çok şiirde hatırlatma ve sonuç kaydırmadan görünür', async ({ page }) => {
  await seedPoems(page, 20)
  await expect(reminder(page)).toBeInViewport({ ratio: 1 })
  const download = page.waitForEvent('download')
  await reminder(page).getByRole('button', { name: 'Yedek al' }).click()
  await download
  await expect(page.getByRole('status')).toBeInViewport({ ratio: 1 })
})

test('yedek alınamazsa uyarır, hatırlatma durur', async ({ page }) => {
  await seedPoems(page, 5)
  const downloads: Download[] = []
  page.on('download', (download) => downloads.push(download))
  await page.evaluate(() => {
    const { getAll } = IDBObjectStore.prototype
    IDBObjectStore.prototype.getAll = () => {
      throw new DOMException('Broken', 'UnknownError')
    }
    Object.assign(window, { restoreReads: () => (IDBObjectStore.prototype.getAll = getAll) })
  })
  await exportButton(page).click()
  await expect(page.getByRole('alert')).toHaveText('Yedek alınamadı. Yeniden dene.')
  await expect(reminder(page)).toBeVisible()
  expect(downloads).toHaveLength(0)

  await page.evaluate(() => (window as unknown as { restoreReads(): void }).restoreReads())
  await page.reload()
  await expect(reminder(page)).toContainText('5 yeni versiyon')
})

test('yedek tarihi yazılamazsa dosya yine iner, hatırlatma kalır', async ({ page }) => {
  await seedPoems(page, 5)
  await failWrites(page, 'meta')
  await backUp(page)
  await expect(page.getByRole('status')).toHaveText(DONE)
  await expect(reminder(page)).toBeVisible()
  await restoreWrites(page)
  await pause(page)
  await backUp(page)
  await expect(reminder(page)).toHaveCount(0)
})

test.describe('saat dilimi', () => {
  test.use({ timezoneId: 'Europe/Istanbul' })

  test('dosya adında yerel tarih vardır', async ({ page }) => {
    await onePoem(page)
    await page.clock.setFixedTime(new Date('2027-03-01T22:30:00Z'))
    expect((await backUp(page)).suggestedFilename()).toBe('poemtrace-yedek-2027-03-02.json')
  })
})

for (const gap of [40, 250]) {
  test(`çift dokunuş tek dosya indirir, başka bir şeye basmaz, ${gap} ms`, async ({ page }) => {
    await seedPoems(page, 5)
    const downloads: Download[] = []
    page.on('download', (download) => downloads.push(download))
    await doubleTap(page, exportButton(page), gap)
    await expect.poll(() => downloads.length).toBe(1)
    await page.reload()
    await dueAgain(page)
    // Here the button goes with the reminder, and a poem comes under the finger.
    downloads.length = 0
    await doubleTap(page, reminder(page).getByRole('button', { name: 'Yedek al' }), gap)
    await expect(reminder(page)).toHaveCount(0)
    expect(downloads).toHaveLength(1)
    await expect(items(page)).toHaveCount(5)
  })
}

/** Forgets the last backup, so that the reminder is due again. */
async function dueAgain(page: Page): Promise<void> {
  await expect(picker(page)).toBeAttached()
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('poemtrace')
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction('meta', 'readwrite')
    tx.objectStore('meta').clear()
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  })
  await page.reload()
  await expect(reminder(page)).toBeVisible()
}

test('dosya seçici klavyeyle açılır', async ({ page }) => {
  await onePoem(page)
  await exportButton(page).focus()
  await page.keyboard.press('Tab')
  await expect(picker(page)).toBeFocused()
  const chooser = page.waitForEvent('filechooser')
  // A round trip: Enter would otherwise be there before the test listens for the chooser.
  await expect(picker(page)).toBeFocused()
  await page.keyboard.press('Enter')
  await chooser
  await expect(picker(page)).not.toHaveAttribute('accept')
})

test('yedek bölümü 360 pikselde taşmaz, dokunma hedefleri yeterli', async ({ page }) => {
  await seedPoems(page, 5)
  await backUp(page)
  await choose(page, 'x')
  await expect(page.getByRole('alert')).toBeVisible()
  const size = await page.locator('.poem-list').evaluate((el) => [el.scrollWidth, el.clientWidth, innerWidth])
  expect(size).toEqual([360, 360, 360])
  for (const target of [exportButton(page), picker(page)]) {
    const box = (await target.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
})
