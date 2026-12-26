import { expect, test, type Download, type Page } from '@playwright/test'
import {
  continueFrom,
  depths,
  doubleTap,
  failWrites,
  finishReading,
  newPoem,
  openList,
  openTree,
  pause,
  previewText,
  restoreWrites,
  slowReading,
  SNOW_BACKUP,
  takeVersion,
  treeRow,
} from './helpers'

const FILE_NAME = /^poemtrace-yedek-\d{4}-\d{2}-\d{2}-\d{4}\.json$/
const DRAFTS = '1 şiirde versiyon alınmamış taslak var, yedeğe girmez.'
const SAVED = "Yedek kaydedildi. Dosyayı telefonun dışında da bir yerde sakla, örneğin Google Drive'da."
const started = (name: string) =>
  `Yedek indiriliyor: ${name}. İndirilenler klasöründe dosyayı görünce “Dosya indi”ye dokun.`
const NOT_OURS = 'Bu dosya bir PoemTrace yedeği değil.'
const UNREADABLE = 'Bu dosya okunamadı: PoemTrace yedeği değil ya da eksik inmiş. Hiçbir şey değişmedi.'

const panel = (page: Page) => page.getByRole('region', { name: 'Yedek' })
const exportButton = (page: Page) => panel(page).getByRole('button', { name: 'Yedek al' })
const picker = (page: Page) => page.getByLabel('Yedekten yükle')
const reminder = (page: Page) => page.getByTestId('backup-reminder')
const items = (page: Page) => page.getByTestId('poem-item')
const arrived = (page: Page) => page.getByRole('button', { name: 'Dosya indi' })
const dismiss = (page: Page) => page.getByRole('button', { name: 'Kapat' })

async function backUp(page: Page): Promise<Download> {
  const download = page.waitForEvent('download')
  await exportButton(page).click()
  const file = await download
  await expect(page.getByRole('status')).toContainText(`Yedek indiriliyor: ${file.suggestedFilename()}.`)
  return file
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

/** Every stored version with its parent's name and its text. */
const storedTree = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('poemtrace')
      request.onsuccess = () => resolve(request.result)
    })
    const request = db.transaction('versions').objectStore('versions').getAll()
    await new Promise((resolve) => (request.onsuccess = resolve))
    db.close()
    const versions = request.result as { id: string; parentId: string | null; name: string; text: string }[]
    return versions
      .map(({ parentId, name, text }) => ({ name, parent: versions.find((v) => v.id === parentId)?.name ?? null, text }))
      .sort((a, b) => a.name.localeCompare(b.name, 'tr'))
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
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await openTree(page)
  const names = await page.getByTestId('tree-row').locator('.tree-name').allTextContents()
  const indents = await depths(page)

  const context = await browser.newContext()
  const other = await context.newPage()
  await other.goto('./')
  await expect(other.getByText('Burada henüz şiir yok')).toBeVisible()
  await picker(other).setInputFiles(await download.path())
  await expect(other.getByRole('status')).toHaveText('1 şiir, 3 versiyon eklendi.')
  await expect(items(other)).toContainText('Yağmur')
  await expect(other.getByTestId('version-count')).toHaveText('3 versiyon')
  await other.getByRole('link', { name: 'Yağmur' }).click()
  await openTree(other)
  await expect(other.getByTestId('tree-row').locator('.tree-name')).toHaveText(names)
  expect(await depths(other)).toEqual(indents)
  expect(await storedTree(other)).toEqual([
    { name: 'Ana hal', parent: null, text: 'bir' },
    { name: 'Kısa hal', parent: 'Ana hal', text: 'bir üç' },
    { name: 'Uzun hal', parent: 'Ana hal', text: 'bir iki' },
  ])
  await treeRow(other, 'Uzun hal').click()
  expect(await previewText(other)).toBe('bir iki')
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
  await expect(page.getByRole('alert')).toHaveText(UNREADABLE)
  await expect(items(page)).toHaveCount(1)
  await expect(picker(page)).toHaveValue('')

  await choose(page, '{"app":"poemtrace","schema":1}')
  await expect(page.getByRole('alert')).toHaveText('Yedek dosyası bozuk, hiçbir şey yüklenmedi.')
  await expect(items(page)).toHaveCount(1)
})

test('metin olmayan ve çok büyük dosya mesajla biter', async ({ page }) => {
  await onePoem(page)
  await choose(page, 4096)
  await expect(page.getByRole('alert')).toHaveText(UNREADABLE)

  await choose(page, '{"a":1}')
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
  await expect(page.getByRole('status')).toContainText(`“Dosya indi”ye dokun. ${DRAFTS}`)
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

test('hatırlatma 5. versiyonda çıkar, dosya indi denince kaybolur', async ({ page }) => {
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
  const name = (await download).suggestedFilename()
  await expect(page.getByRole('status')).toHaveText(started(name))
  await expect(reminder(page)).toBeVisible()
  await arrived(page).click()
  await expect(reminder(page)).toHaveCount(0)
  await expect(page.getByRole('status')).toHaveText(SAVED)
  await expect(arrived(page)).toHaveCount(0)
  await page.reload()
  await expect(exportButton(page)).toBeVisible()
  await expect(reminder(page)).toHaveCount(0)
})

test('dosya indi denmeden hiçbir şey yedeklendi sayılmaz', async ({ page }) => {
  await seedPoems(page, 5)
  await backUp(page)
  await expect(reminder(page)).toBeVisible()
  await page.getByRole('link', { name: 'Şiir 1' }).click()
  await openList(page)
  await expect(reminder(page)).toContainText('5 yeni versiyon')
  await expect(arrived(page)).toHaveCount(0)
  await page.reload()
  await expect(reminder(page)).toContainText('5 yeni versiyon')
})

test('yeni Yedek al bekleyen sorunun yerini alır', async ({ page }) => {
  await seedPoems(page, 5)
  await backUp(page)
  await pause(page)
  await backUp(page)
  await expect(arrived(page)).toHaveCount(1)
})

test('indirmeyle onay arasında alınan versiyon yedeklenmemiş sayılır', async ({ page }) => {
  await seedPoems(page, 5)
  await backUp(page)
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('poemtrace')
      request.onsuccess = () => resolve(request.result)
    })
    const tx = db.transaction('versions', 'readwrite')
    for (let i = 1; i <= 6; i++) {
      const version = { id: `sonra${i}`, poemId: 'p1', parentId: 'v1', name: `Sonra ${i}`, text: 'iki' }
      tx.objectStore('versions').add({ ...version, nameUpdatedAt: Date.now(), createdAt: Date.now() })
    }
    await new Promise((resolve) => (tx.oncomplete = resolve))
    db.close()
  })
  await arrived(page).click()
  await expect(page.getByRole('status')).toHaveText(SAVED)
  await expect(reminder(page)).toContainText('6 yeni versiyon')
})

test('taslaklar sayılamasa da dosya iner', async ({ page }) => {
  await seedPoems(page, 5)
  await page.evaluate(() => {
    IDBObjectStore.prototype.get = () => {
      throw new DOMException('Broken', 'UnknownError')
    }
  })
  await backUp(page)
  await expect(page.getByRole('status')).toContainText('Taslaklar sayılamadı. Versiyon alınmamış taslak yedeğe girmez.')
  await expect(arrived(page)).toBeVisible()
})

test('sonuç kapatılır, ikinci dokunuş altındaki şiiri açmaz', async ({ page }) => {
  await seedPoems(page, 20)
  await backUp(page)
  const box = (await dismiss(page).boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  await pause(page)
  // What the second tap of a double tap would reach, once the result is gone.
  await page.evaluate(() => {
    const reached: string[] = []
    Object.assign(window, { reached })
    addEventListener('click', (event) => reached.push((event.target as Element).textContent!.trim()))
  })
  await doubleTap(page, dismiss(page), 100)
  expect(await page.evaluate(() => (window as unknown as { reached: string[] }).reached)).toEqual(['Kapat'])
  await expect(page.getByRole('status')).toHaveText('')
  await expect(dismiss(page)).toHaveCount(0)
  await expect(arrived(page)).toHaveCount(0)
  await expect(items(page)).toHaveCount(20)
  await expect(reminder(page)).toBeVisible()
})

test('hatırlatma şiirlerle birlikte görünür', async ({ page }) => {
  await seedPoems(page, 5)
  await page.addInitScript(() => {
    const observer = new MutationObserver(() => {
      if (!document.querySelector('[data-testid=poem-item]')) return
      Object.assign(window, { together: !!document.querySelector('[data-testid=backup-reminder]') })
      observer.disconnect()
    })
    observer.observe(document, { childList: true, subtree: true })
  })
  await page.reload()
  await expect(items(page)).toHaveCount(5)
  expect(await page.evaluate(() => (window as unknown as { together: boolean }).together)).toBe(true)
})

test('yeni versiyonlar sayılamazsa liste yine görünür', async ({ page }) => {
  await seedPoems(page, 5)
  await page.addInitScript(() => {
    const { objectStore } = IDBTransaction.prototype
    IDBTransaction.prototype.objectStore = function (name) {
      if (name === 'meta') throw new DOMException('Broken', 'UnknownError')
      return objectStore.call(this, name)
    }
  })
  await page.reload()
  await expect(items(page)).toHaveCount(5)
  await expect(reminder(page)).toHaveCount(0)
})

test('boştaki yedek düğmeleri etkin görünür, meşgulken belli olur', async ({ page }) => {
  const look = () => exportButton(page).evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).opacity])
  const ink = await page.evaluate(() => getComputedStyle(document.body).color)
  expect(await look()).toEqual([ink, '1'])
  await exportButton(page).evaluate((el) => el.setAttribute('aria-disabled', 'true'))
  expect((await look())[1]).toBe('0.45')
})

test('çok şiirde hatırlatma ve sonuç kaydırmadan görünür', async ({ page }) => {
  await seedPoems(page, 20)
  await expect(reminder(page)).toBeInViewport({ ratio: 1 })
  const download = page.waitForEvent('download')
  await reminder(page).getByRole('button', { name: 'Yedek al' }).click()
  await download
  await expect(page.getByRole('status')).toBeInViewport({ ratio: 1 })
  await expect(arrived(page)).toBeInViewport({ ratio: 1 })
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

test('yedek tarihi yazılamazsa uyarır, hatırlatma kalır', async ({ page }) => {
  await seedPoems(page, 5)
  await backUp(page)
  await failWrites(page, 'meta')
  await arrived(page).click()
  await expect(page.getByRole('alert')).toHaveText('Yedek alındığı kaydedilemedi. Yeniden “Yedek al”a dokun.')
  await expect(reminder(page)).toBeVisible()
  await restoreWrites(page)
  await pause(page)
  await backUp(page)
  await arrived(page).click()
  await expect(reminder(page)).toHaveCount(0)
})

test.describe('saat dilimi', () => {
  test.use({ timezoneId: 'Europe/Istanbul' })

  test('dosya adında yerel tarih ve saat vardır', async ({ page }) => {
    await onePoem(page)
    await page.clock.setFixedTime(new Date('2027-03-01T22:30:00Z'))
    expect((await backUp(page)).suggestedFilename()).toBe('poemtrace-yedek-2027-03-02-0130.json')
  })
})

for (const gap of [40, 250]) {
  test(`çift dokunuş tek dosya indirir, başka bir şeye basmaz, ${gap} ms`, async ({ page }) => {
    await seedPoems(page, 20)
    const downloads: Download[] = []
    page.on('download', (download) => downloads.push(download))
    await doubleTap(page, reminder(page).getByRole('button', { name: 'Yedek al' }), gap)
    await expect.poll(() => downloads.length).toBe(1)
    await expect(arrived(page)).toBeVisible()

    // The question opens over the foot of the list, where this button is.
    await exportButton(page).scrollIntoViewIfNeeded()
    await dismiss(page).click()
    await pause(page)
    await doubleTap(page, exportButton(page), gap)
    await expect.poll(() => downloads.length).toBe(2)
    await expect(arrived(page)).toBeVisible()
    await expect(reminder(page)).toBeAttached()
    await expect(items(page)).toHaveCount(20)

    // The reminder goes, and the list moves up under the finger.
    await doubleTap(page, arrived(page), gap)
    await expect(reminder(page)).toHaveCount(0)
    await expect(items(page)).toHaveCount(20)
  })
}

test('yavaş telefonda “Dosya indi”nin ikinci dokunuşu altındakine basmaz', async ({ page }) => {
  await seedPoems(page, 20)
  await backUp(page)
  await pause(page)
  // Writing the backup time waits for as long as this other write to the same store goes on.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve) => {
      const request = indexedDB.open('poemtrace')
      request.onsuccess = () => resolve(request.result)
    })
    const store = db.transaction('meta', 'readwrite').objectStore('meta')
    let release = false
    const hold = () => {
      if (!release) store.count().onsuccess = hold
    }
    hold()
    const reached: string[] = []
    addEventListener('click', (event) => reached.push((event.target as Element).textContent!.trim()))
    Object.assign(window, { reached, release: () => (release = true) })
  })
  await doubleTap(page, arrived(page), 100)
  expect(await page.evaluate(() => (window as unknown as { reached: string[] }).reached)).toEqual(['Dosya indi'])
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await page.evaluate(() => (window as unknown as { release(): void }).release())
  await expect(page.getByRole('status')).toHaveText(SAVED)
})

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
  expect(await page.locator('.poem-list').evaluate((el) => el.scrollWidth)).toBe(360)
  await choose(page, 'x')
  await expect(page.getByRole('alert')).toBeVisible()
  const size = await page.locator('.poem-list').evaluate((el) => [el.scrollWidth, el.clientWidth, innerWidth])
  expect(size).toEqual([360, 360, 360])
  for (const target of [exportButton(page), picker(page)]) {
    const box = (await target.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
})

test('yedek okunurken şiir açılır, yazılan saklanır, listeye dönünce yüklenen de gelir', async ({ page }) => {
  await onePoem(page)
  await slowReading(page)
  await choose(page, SNOW_BACKUP)
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await page.getByLabel('Şiirin').fill('bir iki')
  await openList(page)
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir iki')
  await openList(page)
  await expect(items(page)).toHaveCount(1)

  await finishReading(page)
  await expect(items(page)).toHaveCount(2)
  await page.reload()
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir iki')
})

test('okunması bitmeyen dosya bir dakika sonra hata verir, sonradan yüklenmez', async ({ page }) => {
  await page.clock.install()
  await page.reload()
  await onePoem(page)
  await slowReading(page)
  await choose(page, SNOW_BACKUP)
  await page.clock.fastForward(50_000)
  await expect(picker(page)).toHaveAttribute('aria-disabled', 'true')
  await page.clock.fastForward(11_000)
  await expect(page.getByRole('alert')).toHaveText('Dosya okunamadı, çok uzun sürdü. Hiçbir şey değişmedi. Yeniden dene.')
  await expect(picker(page)).toHaveAttribute('aria-disabled', 'false')

  await finishReading(page)
  await page.reload()
  await expect(items(page)).toHaveCount(1)
})
