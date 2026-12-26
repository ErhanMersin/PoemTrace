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

const FILE_NAME = /^poemtrace-1-yedek-\d{4}-\d{2}-\d{2}-\d{4}\.json$/
const DRAFTS = '1 şiirde versiyon alınmamış taslak var, yedeğe girmez.'
const SAVED = "Yedek kaydedildi. Dosyayı telefonun dışında da bir yerde sakla, örneğin Google Drive'da."
const started = (name: string) =>
  `Yedek indiriliyor: ${name}. İndirilenler klasöründe dosyayı görünce “Dosya indi”ye dokun.`
const NOT_OURS = 'Bu dosya bir PoemTrace yedeği değil.'
const UNREADABLE = 'Bu dosya okunamadı: PoemTrace yedeği değil ya da eksik inmiş. Hiçbir şey değişmedi.'

const panel = (page: Page) => page.getByRole('region', { name: 'Yedek' })
const exportButton = (page: Page) => panel(page).getByRole('link', { name: 'Yedek al' })
const picker = (page: Page) => page.getByLabel('Yedekten yükle')
const reminder = (page: Page) => page.getByTestId('backup-reminder')
const items = (page: Page) => page.getByTestId('poem-item')
const arrived = (page: Page) => page.getByRole('button', { name: 'Dosya indi' })
const dismiss = (page: Page) => page.getByRole('button', { name: 'Kapat' })

const addAll = (page: Page) => page.getByRole('button', { name: 'Hepsini ekle' })
const save = (page: Page) => page.getByRole('button', { name: /^\d+ şiiri yedekle$/ })
const choices = (page: Page) => page.getByTestId('backup-item')

/** From the list to the screen where the poems are chosen, and all of them. */
async function chooseAll(page: Page): Promise<void> {
  await exportButton(page).click()
  await addAll(page).click()
  await expect(save(page)).toBeEnabled()
}

/** From the list. Ends with the question whether the file arrived. */
async function backUp(page: Page): Promise<Download> {
  await chooseAll(page)
  const download = page.waitForEvent('download')
  await save(page).click()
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
  await openList(page)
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

test('dosyaya yalnızca eklenen şiirler girer, adında sayısı yazar', async ({ page, browser }) => {
  await seedPoems(page, 4)
  await exportButton(page).click()
  await expect(page.getByRole('button', { name: 'Şiir eklenmedi' })).toHaveAttribute('aria-disabled', 'true')
  const add = (name: string) => page.getByRole('button', { name: `Ekle: ${name}`, exact: true })
  const remove = (name: string) => page.getByRole('button', { name: `Çıkar: ${name}`, exact: true })
  await add('Şiir 2').click()
  await add('Şiir 3').click()
  await add('Şiir 4').click()
  await expect(save(page)).toHaveText('3 şiiri yedekle')
  await remove('Şiir 3').click()
  await expect(add('Şiir 3')).toBeVisible()
  await expect(save(page)).toHaveText('2 şiiri yedekle')

  const download = page.waitForEvent('download')
  await save(page).click()
  const file = await download
  expect(file.suggestedFilename()).toMatch(/^poemtrace-2-yedek-\d{4}-\d{2}-\d{2}-\d{4}\.json$/)
  const context = await browser.newContext()
  const other = await context.newPage()
  await other.goto('./')
  await picker(other).setInputFiles(await file.path())
  await expect(other.getByRole('status')).toHaveText('2 şiir, 2 versiyon eklendi.')
  await expect(items(other).locator('.poem-title')).toHaveText(['Şiir 4', 'Şiir 2'])
  await context.close()
})

test('Hepsini ekle, sonra Hepsini çıkar; versiyonu olmayan eklenemez', async ({ page }) => {
  await seedPoems(page, 3)
  await newPoem(page, 'Yarım', 'bir')
  await openList(page)
  await exportButton(page).click()
  await expect(choices(page)).toHaveCount(4)
  await expect(choices(page).filter({ hasText: 'Yarım' })).toContainText('Versiyonu yok, yedeğe girmez')
  await expect(page.getByRole('button', { name: 'Ekle: Yarım' })).toHaveCount(0)
  await addAll(page).click()
  await expect(save(page)).toHaveText('3 şiiri yedekle')
  await expect(page.getByRole('button', { name: /^Çıkar: / })).toHaveCount(3)
  await page.getByRole('button', { name: 'Hepsini çıkar' }).click()
  await expect(save(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: /^Ekle: / })).toHaveCount(3)
  await page.goBack()
  await expect(items(page)).toHaveCount(4)
})

test('aynı isimli şiir sonuna (1) eklenip ayrı gelir, eldeki şiir ve taslağı değişmez', async ({ page }) => {
  await onePoem(page)
  const file = await (await backUp(page)).path()
  await openList(page)
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await write(page, 'bir iki', 'Sonraki')
  await page.getByLabel('Şiirin').fill('bir iki yarım')
  await openList(page)

  await picker(page).setInputFiles(file)
  const about = 'Aynı isimden zaten olduğu için 1 şiirin adının sonuna sayı eklendi.'
  await expect(page.getByRole('status')).toHaveText(`1 şiir, 1 versiyon eklendi. ${about}`)
  await expect(items(page).locator('.poem-title')).toHaveText(['Yağmur', 'Yağmur (1)'])
  await picker(page).setInputFiles(file)
  await expect(items(page)).toHaveCount(3)
  await expect(items(page).filter({ hasText: 'Yağmur (2)' })).toHaveCount(1)
  await expect(items(page).first()).toContainText('2 versiyon')

  await items(page).first().getByRole('link').click()
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir iki yarım')
  await openList(page)
  await page.getByRole('link', { name: 'Yağmur (1)' }).click()
  await expect(page.getByLabel('Başlık')).toHaveValue('Yağmur (1)')
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir')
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

test('versiyon yoksa yedeklenecek bir şey yoktur', async ({ page }) => {
  const nothing = page.getByText('Yedeklenecek versiyon yok. Önce bir şiirde versiyon al.')
  await exportButton(page).click()
  await expect(nothing).toBeVisible()
  await openList(page)
  await newPoem(page, 'Yağmur', 'bir')
  await openList(page)
  await exportButton(page).click()
  await expect(nothing).toBeVisible()
  await expect(choices(page)).toHaveCount(1)
  await expect(addAll(page)).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Şiir eklenmedi' })).toHaveCount(0)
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
  await expect(reminder(page)).toContainText('Yedeği alınmamış 5 versiyon var.')

  await reminder(page).getByRole('link', { name: 'Yedek al' }).click()
  await expect(choices(page)).toContainText('Yedeği yok')
  await addAll(page).click()
  const download = page.waitForEvent('download')
  await save(page).click()
  const name = (await download).suggestedFilename()
  await expect(page.getByRole('status')).toHaveText(started(name))
  await pause(page)
  await arrived(page).click()
  await expect(page.getByRole('status')).toHaveText(SAVED)
  await expect(arrived(page)).toHaveCount(0)
  await expect(choices(page)).not.toContainText('yede')
  await pause(page)
  await dismiss(page).click()
  await expect(items(page)).toHaveCount(1)
  await expect(reminder(page)).toHaveCount(0)
  await page.reload()
  await expect(exportButton(page)).toBeVisible()
  await expect(reminder(page)).toHaveCount(0)
})

test('yedeği alınmayan şiirin versiyonları hatırlatılmaya devam eder', async ({ page }) => {
  await seedPoems(page, 7)
  await exportButton(page).click()
  await page.getByRole('button', { name: 'Ekle: Şiir 1' }).click()
  await save(page).click()
  await pause(page)
  await arrived(page).click()
  await expect(page.getByRole('status')).toHaveText(SAVED)
  await expect(choices(page).filter({ hasText: 'Yedeği yok' })).toHaveCount(6)
  await openList(page)
  await expect(reminder(page)).toContainText('6 versiyon')
})

test('dosya indi denmeden hiçbir şey yedeklendi sayılmaz', async ({ page }) => {
  await seedPoems(page, 5)
  await backUp(page)
  await openList(page)
  await expect(reminder(page)).toContainText('5 versiyon')
  await exportButton(page).click()
  await expect(arrived(page)).toHaveCount(0)
  await expect(choices(page).filter({ hasText: 'Yedeği yok' })).toHaveCount(5)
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
  await pause(page)
  await arrived(page).click()
  await expect(page.getByRole('status')).toHaveText(SAVED)
  await expect(choices(page).filter({ hasText: '6 tanesi yedekte değil' })).toHaveCount(1)
  await openList(page)
  await expect(reminder(page)).toContainText('6 versiyon')
})

test('taslaklar sayılamasa da dosya iner', async ({ page }) => {
  await seedPoems(page, 5)
  await chooseAll(page)
  await page.evaluate(() => {
    IDBObjectStore.prototype.get = () => {
      throw new DOMException('Broken', 'UnknownError')
    }
  })
  const download = page.waitForEvent('download')
  await save(page).click()
  await download
  await expect(page.getByRole('status')).toContainText('Taslaklar sayılamadı. Versiyon alınmamış taslak yedeğe girmez.')
  await expect(arrived(page)).toBeVisible()
})

test('sonuç kapatılınca seçim durur, ikinci dokunuş altındakine basmaz', async ({ page }) => {
  await seedPoems(page, 20)
  await backUp(page)
  const box = (await dismiss(page).boundingBox())!
  expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  await pause(page)
  await page.evaluate(() => {
    const reached: string[] = []
    Object.assign(window, { reached })
    addEventListener('click', (event) => reached.push((event.target as Element).textContent!.trim()))
  })
  await doubleTap(page, dismiss(page), 100)
  expect(await page.evaluate(() => (window as unknown as { reached: string[] }).reached)).toEqual(['Kapat'])
  await expect(page.getByRole('status')).toHaveText('')
  await expect(arrived(page)).toHaveCount(0)
  await expect(save(page)).toHaveText('20 şiiri yedekle')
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

test('boştaki yükleme düğmesi etkin görünür, meşgulken belli olur', async ({ page }) => {
  const button = page.locator('.file-button')
  const look = () => button.evaluate((el) => [getComputedStyle(el).color, getComputedStyle(el).opacity])
  const ink = await page.evaluate(() => getComputedStyle(document.body).color)
  expect(await look()).toEqual([ink, '1'])
  await button.evaluate((el) => el.setAttribute('aria-disabled', 'true'))
  expect((await look())[1]).toBe('0.45')
})

test('çok şiirde hatırlatma, yedekleme düğmesi ve sonuç kaydırmadan görünür', async ({ page }) => {
  await seedPoems(page, 20)
  await expect(reminder(page)).toBeInViewport({ ratio: 1 })
  await chooseAll(page)
  await expect(save(page)).toBeInViewport({ ratio: 1 })
  await choices(page).last().scrollIntoViewIfNeeded()
  await expect(choices(page).last()).toBeInViewport({ ratio: 0.99 })
  await expect(save(page)).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Hepsini çıkar' })).toBeInViewport({ ratio: 1 })
  await save(page).click()
  await expect(page.getByRole('status')).toBeInViewport({ ratio: 1 })
  await expect(arrived(page)).toBeInViewport({ ratio: 1 })
})

test('yedek alınamazsa uyarır, yedeklendi sayılmaz', async ({ page }) => {
  await seedPoems(page, 5)
  const downloads: Download[] = []
  page.on('download', (download) => downloads.push(download))
  await chooseAll(page)
  await page.evaluate(() => {
    IDBObjectStore.prototype.getAll = () => {
      throw new DOMException('Broken', 'UnknownError')
    }
  })
  await save(page).click()
  await expect(page.getByRole('alert')).toHaveText('Yedek alınamadı. Yeniden dene.')
  expect(downloads).toHaveLength(0)
  await page.goto('./')
  await page.reload()
  await expect(reminder(page)).toContainText('5 versiyon')
})

test('yedek tarihi yazılamazsa uyarır, sonra yeniden alınabilir', async ({ page }) => {
  await seedPoems(page, 5)
  await backUp(page)
  await failWrites(page, 'meta')
  await pause(page)
  await arrived(page).click()
  await expect(page.getByRole('alert')).toHaveText('Yedek alındığı kaydedilemedi. Yeniden yedek al.')
  await restoreWrites(page)
  await pause(page)
  await dismiss(page).click()
  await pause(page)
  await save(page).click()
  await pause(page)
  await arrived(page).click()
  await expect(page.getByRole('status')).toHaveText(SAVED)
  await openList(page)
  await expect(reminder(page)).toHaveCount(0)
})

test.describe('saat dilimi', () => {
  test.use({ timezoneId: 'Europe/Istanbul' })

  test('dosya adında yerel tarih ve saat vardır', async ({ page }) => {
    await onePoem(page)
    await page.clock.setFixedTime(new Date('2027-03-01T22:30:00Z'))
    expect((await backUp(page)).suggestedFilename()).toBe('poemtrace-1-yedek-2027-03-02-0130.json')
  })
})

for (const gap of [40, 250]) {
  test(`çift dokunuş tek dosya indirir, başka bir şeye basmaz, ${gap} ms`, async ({ page }) => {
    await seedPoems(page, 20)
    const downloads: Download[] = []
    page.on('download', (download) => downloads.push(download))
    await doubleTap(page, reminder(page).getByRole('link', { name: 'Yedek al' }), gap)
    await expect(choices(page)).toHaveCount(20)
    await expect(page.getByRole('button', { name: 'Şiir eklenmedi' })).toBeVisible()
    await pause(page)
    await addAll(page).click()
    await doubleTap(page, save(page), gap)
    await expect.poll(() => downloads.length).toBe(1)
    await expect(arrived(page)).toBeVisible()
    await pause(page)
    await doubleTap(page, arrived(page), gap)
    await expect(page.getByRole('status')).toHaveText(SAVED)
    await pause(page)
    await doubleTap(page, dismiss(page), gap)
    await expect(items(page)).toHaveCount(20)
    expect(downloads).toHaveLength(1)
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

test('yedek ekranları 360 pikselde taşmaz, dokunma hedefleri yeterli', async ({ page }) => {
  await seedPoems(page, 5)
  await choose(page, 'x')
  await expect(page.getByRole('alert')).toBeVisible()
  const size = await page.locator('.poem-list').evaluate((el) => [el.scrollWidth, el.clientWidth, innerWidth])
  expect(size).toEqual([360, 360, 360])
  const enough = async (target: ReturnType<typeof picker>) => {
    const box = (await target.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
  }
  await enough(exportButton(page))
  await enough(picker(page))
  await newPoem(page, 'uzunbirşiiradı'.repeat(8), 'bir')
  await takeVersion(page, 'Ana hal')
  await openList(page)
  await exportButton(page).click()
  await enough(page.getByRole('button', { name: 'Ekle: Şiir 1' }))
  await addAll(page).click()
  for (const part of ['.backup-view', '.backup-view ul']) {
    expect(await page.locator(part).evaluate((el) => [el.scrollWidth, innerWidth])).toEqual([360, 360])
  }
  await save(page).click()
  await expect(arrived(page)).toBeVisible()
  expect(await page.locator('.backup-view').evaluate((el) => el.scrollWidth)).toBe(360)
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

for (const gap of [40, 250]) {
  test(`İptal dosya indirmeden listeye döner, seçim unutulur, ${gap} ms çift dokunuşta da`, async ({ page }) => {
    await seedPoems(page, 20)
    const downloads: Download[] = []
    page.on('download', (download) => downloads.push(download))
    await chooseAll(page)
    const cancel = page.getByRole('button', { name: 'İptal' })
    const box = (await cancel.boundingBox())!
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44)
    await pause(page)
    await doubleTap(page, cancel, gap)
    await expect(items(page)).toHaveCount(20)
    await expect(reminder(page)).toContainText('20 versiyon')
    await exportButton(page).click()
    await expect(page.getByRole('button', { name: 'Şiir eklenmedi' })).toBeVisible()
    expect(downloads).toHaveLength(0)
  })
}

test('yedek düğmeleri ve sonucu listenin üstündedir: altta telefonun çubuğu örtebilir', async ({ page }) => {
  await seedPoems(page, 20)
  await exportButton(page).click()
  const list = async () => (await page.locator('.backup-view ul').boundingBox())!.y
  const foot = async (name: string) => {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!
    return box.y + box.height
  }
  expect(await foot('İptal')).toBeLessThanOrEqual(await list())
  expect(await foot('Şiir eklenmedi')).toBeLessThanOrEqual(await list())
  await addAll(page).click()
  await save(page).click()
  await expect(arrived(page)).toBeVisible()
  expect(await foot('Dosya indi')).toBeLessThanOrEqual(await list())
  expect(await foot('Kapat')).toBeLessThanOrEqual(await list())
})
