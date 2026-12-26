import { expect, type Page } from '@playwright/test'

/**
 * For the first look after a window closed: the browser frees its lock only when the old page is
 * really gone, which takes seconds on a busy machine. Until then the new window waits.
 */
export const AFTER_CLOSE = { timeout: 15_000 }

/** From the list: makes a poem and leaves its editor open. */
export async function newPoem(page: Page, title: string, text: string): Promise<void> {
  await page.getByRole('button', { name: 'Yeni şiir' }).click()
  await page.getByLabel('Başlık').fill(title)
  await page.getByLabel('Şiirin').fill(text)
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

/** Makes every write to one IndexedDB store fail, as it does when the phone is full. */
export async function failWrites(page: Page, store: 'drafts' | 'versions' | 'poems'): Promise<void> {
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
