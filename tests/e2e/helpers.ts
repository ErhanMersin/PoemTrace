import { expect, type Locator, type Page } from '@playwright/test'

/**
 * For the first look after a window closed: the browser frees its lock only when the old page is
 * really gone, which takes seconds on a busy machine. Until then the new window waits.
 */
export const AFTER_CLOSE = { timeout: 15_000 }

/**
 * Before a second tap on the same spot of a new screen: as quick as a script, it would count as the
 * second half of a double tap.
 */
export const pause = (page: Page) => page.waitForTimeout(450)

/** Two real taps on one spot, `x` pixels from the left edge of the screen or else mid-target. */
export async function doubleTap(page: Page, target: Locator, gap: number, x?: number): Promise<void> {
  const box = (await target.boundingBox())!
  const spot = [x ?? box.x + box.width / 2, box.y + box.height / 2] as const
  await page.touchscreen.tap(...spot)
  await page.waitForTimeout(gap)
  await page.touchscreen.tap(...spot)
  // Whatever the second tap did gets time to show, too.
  await pause(page)
}

/** From the list: makes a poem and leaves its editor open. */
export async function newPoem(page: Page, title: string, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Yeni şiir' }).click()
  await page.getByLabel('Başlık').fill(title)
  await page.getByLabel('Şiirin').fill(text)
  await pause(page)
}

/** From the editor: names the text on screen and waits until it is the current version. */
export async function takeVersion(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: 'Versiyon al' }).click()
  await page.getByLabel('Versiyon adı').fill(name)
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByTestId('current-version')).toHaveText(name)
}

export async function openList(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Şiirler' }).click()
  await expect(page.getByRole('heading', { name: 'Şiirler' })).toBeVisible()
}

/** From the editor. */
export async function openTree(page: Page): Promise<void> {
  await page.getByRole('link', { name: 'Ağaç' }).click()
  await expect(page.getByTestId('tree-row').first()).toBeVisible()
}

export const treeRow = (page: Page, name: string) =>
  page.getByTestId('tree-row').filter({ has: page.getByText(name, { exact: true }) })

/** From the editor: goes through the tree to another version, back to the editor. */
export async function continueFrom(page: Page, name: string): Promise<void> {
  await openTree(page)
  await treeRow(page, name).click()
  await page.getByRole('button', { name: 'Buradan devam et' }).click()
  await expect(page.getByTestId('current-version')).toHaveText(name)
  await pause(page)
}

interface SeededVersion {
  id: string
  parentId: string | null
  name: string
  text: string
}

/** From the editor of a poem without versions: stores a long history at once and shows it. */
export async function seedVersions(page: Page, versions: SeededVersion[], currentId: string): Promise<void> {
  await page.evaluate(
    async ({ versions, currentId }) => {
      const poemId = location.hash.split('/')[2]!
      const db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open('poemtrace')
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const tx = db.transaction(['versions', 'positions'], 'readwrite')
      versions.forEach((version, i) =>
        tx.objectStore('versions').add({ ...version, poemId, nameUpdatedAt: i + 1, createdAt: i + 1 }),
      )
      tx.objectStore('positions').put({ poemId, currentVersionId: currentId })
      await new Promise((resolve, reject) => {
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error)
      })
      db.close()
    },
    { versions, currentId },
  )
  await page.reload()
  await expect(page.getByTestId('current-version')).toHaveText(versions.find((v) => v.id === currentId)!.name)
}

/** Makes every write to one IndexedDB store fail, as it does when the phone is full. */
export async function failWrites(page: Page, store: 'drafts' | 'versions' | 'poems' | 'positions' | 'meta'): Promise<void> {
  await page.evaluate((failing) => {
    const proto = IDBObjectStore.prototype
    const original = { put: proto.put, add: proto.add }
    for (const method of ['put', 'add'] as const) {
      proto[method] = function (this: IDBObjectStore, ...args: [unknown, IDBValidKey?]) {
        if (this.name === failing) throw new DOMException('Full', 'QuotaExceededError')
        return original[method].apply(this, args)
      }
    }
    Object.assign(window, { restoreWrites: () => Object.assign(proto, original) })
  }, store)
}

export async function restoreWrites(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { restoreWrites(): void }).restoreWrites())
}

/** How many steps each name is indented on screen. */
export const depths = (page: Page) =>
  page.getByTestId('tree-row').evaluateAll((rows) => {
    const lefts = rows.map((row) => row.querySelector('.tree-name')!.getBoundingClientRect().left)
    const steps = [...new Set(lefts.map(Math.round))].sort((a, b) => a - b)
    return lefts.map((left) => steps.indexOf(Math.round(left)))
  })

/** The version's own text on the preview, without the lines that are gone. */
export const previewText = async (page: Page) => {
  await expect(page.locator('[data-diff]').first()).toBeAttached()
  const lines = await page.locator('[data-diff=same], [data-diff=added]').allTextContents()
  return lines.join('\n')
}

/** A backup file with one poem, "Kar", of one version. */
export const SNOW_BACKUP = JSON.stringify({
  app: 'poemtrace',
  schema: 1,
  exportedAt: 1,
  poems: [{ id: 'p', title: 'Kar', titleUpdatedAt: 1, createdAt: 1 }],
  versions: [{ id: 'v', poemId: 'p', parentId: null, name: 'Ana hal', nameUpdatedAt: 1, text: 'kar', createdAt: 1 }],
})

/** A file whose reading ends only at finishReading(), as one still on its way from a cloud drive. */
export async function slowReading(page: Page): Promise<void> {
  await page.evaluate(() => {
    const { text } = Blob.prototype
    Blob.prototype.text = function () {
      return new Promise((resolve) => Object.assign(window, { finishReading: () => resolve(text.call(this)) }))
    }
  })
}

export async function finishReading(page: Page): Promise<void> {
  await page.evaluate(() => (window as unknown as { finishReading(): void }).finishReading())
}
