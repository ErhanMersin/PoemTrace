import { expect, test, type Page } from '@playwright/test'
import {
  continueFrom,
  doubleTap,
  failWrites,
  newPoem,
  openList,
  openTree,
  pause,
  restoreWrites,
  seedVersions,
  takeVersion,
  treeRow,
} from './helpers'

const POEM = /#\/siir\/[^/]+$/
const TREE = /#\/siir\/[^/]+\/agac$/
const PREVIEW = /#\/siir\/[^/]+\/agac\/[^/]+$/
/** The app starts without a hash. */
const LIST = /\/(#\/)?$/

const field = (page: Page) => page.getByLabel('Şiirin')
const upTo = (page: Page, name: 'Şiirler' | 'Şiir' | 'Ağaç') => page.getByRole('link', { name, exact: true })
const historyLength = (page: Page) => page.evaluate(() => navigation.entries().length)

/** How many steps each name is indented on screen. */
const depths = (page: Page) =>
  page.getByTestId('tree-row').evaluateAll((rows) => {
    const lefts = rows.map((row) => row.querySelector('.tree-name')!.getBoundingClientRect().left)
    const steps = [...new Set(lefts.map(Math.round))].sort((a, b) => a - b)
    return lefts.map((left) => steps.indexOf(Math.round(left)))
  })

const pageFits = (page: Page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)

/** The version's own text on the preview, without the lines that are gone. */
const previewText = async (page: Page) => {
  await expect(page.locator('[data-diff]').first()).toBeAttached()
  const lines = await page.locator('[data-diff=same], [data-diff=added]').allTextContents()
  return lines.join('\n')
}

/** From the editor: writes a text over the current version and names it. */
async function write(page: Page, text: string, name: string): Promise<void> {
  await field(page).fill(text)
  await takeVersion(page, name)
}

async function specTree(page: Page): Promise<void> {
  await newPoem(page, 'Yağmur', 'a\nb\nc')
  await takeVersion(page, 'Ana hal')
  await write(page, 'A\nb\nc', '1. kıta')
  await write(page, 'A\nB\nc', '2. kıta')
  await continueFrom(page, '1. kıta')
  await write(page, 'A\nb\nC', '3. kıta')
  await continueFrom(page, 'Ana hal')
  await write(page, 'a\nB2\nC2', '2 ve 3. kıta')
}

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('spec örneğindeki ağaç kurulur', async ({ page }) => {
  await specTree(page)
  await openTree(page)
  await expect(page.getByTestId('tree-row')).toHaveText([/Ana hal/, /1\. kıta/, /2\. kıta/, /3\. kıta/, /2 ve 3\. kıta/])
  expect(await depths(page)).toEqual([0, 1, 2, 2, 1])
  await expect(page.getByText('Buradasın')).toHaveCount(1)
  await expect(treeRow(page, '2 ve 3. kıta')).toContainText('Buradasın')
  await expect(page.locator('[data-testid=tree-row][aria-current=true]')).toHaveText(/2 ve 3\. kıta/)
  await expect(page.getByText('Taslak var')).toHaveCount(0)
})

test('Ağaç düğmesi ilk versiyonla gelir, üst çubuk 360 piksele sığar', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await expect(upTo(page, 'Ağaç')).toHaveCount(0)
  await takeVersion(page, 'Ana hal')
  await expect(upTo(page, 'Ağaç')).toBeInViewport({ ratio: 1 })
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toBeInViewport({ ratio: 1 })
  const tops = await page
    .locator('.top-bar a, .top-bar button')
    .evaluateAll((all) => all.map((el) => el.getBoundingClientRect().top))
  expect(new Set(tops).size).toBe(1)
  expect(await pageFits(page)).toBe(true)
})

test('önizleme değişen satırları gösterir', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'aynı satır\neski satır')
  await takeVersion(page, 'Ana hal')
  await write(page, 'aynı satır\nyeni satır', '2. satır')
  await openTree(page)
  await treeRow(page, '2. satır').click()
  await expect(page.getByRole('heading', { name: '2. satır' })).toBeVisible()
  await expect(page.locator('[data-diff=same]')).toHaveText(['aynı satır'])
  await expect(page.locator('[data-diff=removed]')).toHaveText(['eski satır'])
  await expect(page.locator('[data-diff=added]')).toHaveText(['yeni satır'])

  const line = (text: string) => page.getByTestId('text-line').filter({ hasText: text })
  await expect(line('eski satır')).toHaveText('−Çıkan satır: eski satır')
  await expect(line('yeni satır')).toHaveText('+Eklenen satır: yeni satır')
  const color = (kind: string) => page.locator(`[data-diff=${kind}]`).evaluate((el) => getComputedStyle(el).color)
  expect(new Set([await color('same'), await color('removed'), await color('added')]).size).toBe(3)

  await upTo(page, 'Ağaç').click()
  await treeRow(page, 'Ana hal').click()
  await expect(page.locator('[data-diff=same]')).toHaveText(['aynı satır', 'eski satır'])
  await expect(page.locator('[data-diff=added], [data-diff=removed]')).toHaveCount(0)
})

test('başka versiyona geçmek taslağı kaybettirmez', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await write(page, 'bir iki', 'Uzun')
  await field(page).fill('bir iki, yarım kalan')

  await openTree(page)
  await expect(treeRow(page, 'Uzun')).toContainText('Taslak var')
  await expect(treeRow(page, 'Ana hal')).not.toContainText('Taslak var')
  await treeRow(page, 'Ana hal').click()
  await expect(page.getByText('Taslak var')).toHaveCount(0)
  await page.getByRole('button', { name: 'Buradan devam et' }).click()
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
  await expect(field(page)).toHaveValue('bir')

  await openTree(page)
  await expect(treeRow(page, 'Ana hal')).toContainText('Buradasın')
  await expect(treeRow(page, 'Uzun')).toContainText('Taslak var')
  await treeRow(page, 'Uzun').click()
  await expect(page.getByText('Taslak var')).toBeVisible()
  expect(await previewText(page)).toBe('bir iki')
  await page.getByRole('button', { name: 'Buradan devam et' }).click()
  await expect(page.getByTestId('current-version')).toHaveText('Uzun')
  await expect(field(page)).toHaveValue('bir iki, yarım kalan')
})

test('kaydedilemeyen metin de taslak sayılır ve geri dönünce durur', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await write(page, 'bir iki', 'Uzun')
  await failWrites(page, 'drafts')
  await field(page).fill('bir iki üç')
  await expect(page.getByText('Kaydedilemedi')).toBeVisible()

  await openTree(page)
  await expect(treeRow(page, 'Uzun')).toContainText('Taslak var')
  await treeRow(page, 'Uzun').click()
  await expect(page.getByText('Taslak var')).toBeVisible()
  await upTo(page, 'Ağaç').click()
  await treeRow(page, 'Ana hal').click()
  await page.getByRole('button', { name: 'Buradan devam et' }).click()
  await expect(field(page)).toHaveValue('bir')
  await continueFrom(page, 'Uzun')
  await expect(field(page)).toHaveValue('bir iki üç')

  // Typed back to the version's own text: no draft, whatever the older stored one says.
  await restoreWrites(page)
  await field(page).fill('bir iki dört')
  await expect(page.getByText('Kaydedilemedi')).toHaveCount(0)
  await page.evaluate(() => {
    IDBObjectStore.prototype.delete = () => {
      throw new DOMException('Broken', 'UnknownError')
    }
  })
  await field(page).fill('bir iki')
  await expect(page.getByText('Kaydedilemedi')).toBeVisible()
  await openTree(page)
  await expect(page.getByText('Taslak var')).toHaveCount(0)
})

test('dalın içinde gidip gelerek açılan dallar önceki metinleri değiştirmez', async ({ page }) => {
  await specTree(page)
  await continueFrom(page, '3. kıta')
  await continueFrom(page, '2. kıta')
  await write(page, 'A\nB\nc\nson', '2. kıta, uzun')
  await continueFrom(page, '1. kıta')
  await write(page, 'A\nb', '1. kıta, kısa')
  await continueFrom(page, '2. kıta')
  await write(page, 'B', '2. kıta, tek')

  await openTree(page)
  await expect(page.getByTestId('tree-row')).toHaveText([
    /Ana hal/,
    /1\. kıta/,
    /2\. kıta/,
    /2\. kıta, uzun/,
    /2\. kıta, tek/,
    /3\. kıta/,
    /1\. kıta, kısa/,
    /2 ve 3\. kıta/,
  ])
  expect(await depths(page)).toEqual([0, 1, 2, 3, 3, 2, 2, 1])

  for (const [name, text] of [
    ['Ana hal', 'a\nb\nc'],
    ['1. kıta', 'A\nb\nc'],
    ['2. kıta', 'A\nB\nc'],
    ['3. kıta', 'A\nb\nC'],
    ['2 ve 3. kıta', 'a\nB2\nC2'],
    ['2. kıta, uzun', 'A\nB\nc\nson'],
    ['1. kıta, kısa', 'A\nb'],
    ['2. kıta, tek', 'B'],
  ] as const) {
    await treeRow(page, name).click()
    await expect(page.getByRole('heading', { name, exact: true })).toBeVisible()
    expect(await previewText(page)).toBe(text)
    await upTo(page, 'Ağaç').click()
  }
})

test('geri tuşu bir basamak çıkar, ileri tuşu bozmaz', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await openTree(page)
  await treeRow(page, 'Ana hal').click()
  await expect(page).toHaveURL(PREVIEW)
  await page.goBack()
  await expect(page).toHaveURL(TREE)
  await expect(treeRow(page, 'Ana hal')).toBeVisible()
  await page.goBack()
  await expect(page).toHaveURL(POEM)
  await expect(field(page)).toHaveValue('bir')
  await page.goBack()
  await expect(page).toHaveURL(LIST)
  await expect(page.getByTestId('poem-item')).toHaveCount(1)

  await page.goForward()
  await expect(field(page)).toHaveValue('bir')
  await page.goForward()
  await expect(treeRow(page, 'Ana hal')).toContainText('Buradasın')
  await page.goForward()
  await expect(page.locator('[data-diff=same]')).toHaveText(['bir'])
})

test('yukarı bağlantıları geçmişe kayıt eklemez', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  const list = (await historyLength(page)) - 1
  for (let round = 0; round < 2; round++) {
    await openTree(page)
    await treeRow(page, 'Ana hal').click()
    await upTo(page, 'Ağaç').click()
    await expect(page).toHaveURL(TREE)
    await pause(page)
    await upTo(page, 'Şiir').click()
    await expect(page).toHaveURL(POEM)
    await pause(page)
    await upTo(page, 'Şiirler').click()
    await expect(page).toHaveURL(LIST)
    expect(await page.evaluate(() => navigation.currentEntry!.index)).toBe(list - 1)
    await page.getByRole('link', { name: 'Yağmur' }).click()
    await expect(field(page)).toHaveValue('bir')
    expect(await historyLength(page)).toBe(list + 1)
  }
})

test('Buradan devam et ağacı geride bırakmaz: geri tuşu listeye götürür', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await write(page, 'bir iki', 'Uzun')
  await continueFrom(page, 'Ana hal')
  await continueFrom(page, 'Uzun')
  await page.goBack()
  await expect(page).toHaveURL(LIST)
  await expect(page.getByTestId('version-count')).toHaveText('2 versiyon')

  await page.goForward()
  await expect(page.getByTestId('current-version')).toHaveText('Uzun')
  await page.goForward()
  await expect(treeRow(page, 'Uzun')).toContainText('Buradasın')
  await page.goBack()
  await pause(page)
  await upTo(page, 'Şiirler').click()
  await expect(page).toHaveURL(LIST)
})

test('silinmiş şiire ileri tuşuyla gidilince listeye dönülür', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await openList(page)
  await page.getByRole('button', { name: 'Sil: Yağmur' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sil' }).click()
  await expect(page.getByTestId('poem-item')).toHaveCount(0)
  await page.goForward()
  await expect(page).toHaveURL(LIST)
  await expect(page.getByRole('button', { name: 'Yeni şiir' })).toBeVisible()
})

test.describe('doğrudan açılan derin adres', () => {
  /** A window that has nothing but this address behind it. */
  async function openFresh(page: Page, from: 'tree' | 'preview'): Promise<void> {
    await newPoem(page, 'Yağmur', 'bir')
    await takeVersion(page, 'Ana hal')
    await openTree(page)
    if (from === 'preview') {
      await treeRow(page, 'Ana hal').click()
      await expect(page).toHaveURL(PREVIEW)
    }
    const address = page.url()
    // Another site in between: the app sees only the entries after it.
    await page.goto('about:blank')
    await page.goto(address)
    expect(await historyLength(page)).toBe(1)
  }

  test('yukarı bağlantıları listeye kadar çıkar, uygulamadan çıkmaz', async ({ page }) => {
    await openFresh(page, 'preview')
    await expect(page.locator('[data-diff=same]')).toHaveText(['bir'])
    await upTo(page, 'Ağaç').click()
    await expect(treeRow(page, 'Ana hal')).toBeVisible()
    await pause(page)
    await upTo(page, 'Şiir').click()
    await expect(field(page)).toHaveValue('bir')
    await pause(page)
    await upTo(page, 'Şiirler').click()
    await expect(page.getByTestId('poem-item')).toHaveCount(1)
    expect(await historyLength(page)).toBe(1)
  })

  test('ağaçtan önizlemeye geçip devam edince geride ağaç kalmaz', async ({ page }) => {
    await openFresh(page, 'tree')
    await treeRow(page, 'Ana hal').click()
    await page.getByRole('button', { name: 'Buradan devam et' }).click()
    await expect(field(page)).toHaveValue('bir')
    await expect(page).toHaveURL(POEM)
    expect(await page.evaluate(() => navigation.currentEntry!.index)).toBe(0)
    await pause(page)
    await upTo(page, 'Şiirler').click()
    await expect(page.getByTestId('poem-item')).toHaveCount(1)
  })

  test('yenilenen önizlemede yukarı bağlantıları ve geri tuşu sürer', async ({ page }) => {
    await newPoem(page, 'Yağmur', 'bir')
    await takeVersion(page, 'Ana hal')
    await openTree(page)
    await treeRow(page, 'Ana hal').click()
    const before = await historyLength(page)
    await page.reload()
    await upTo(page, 'Ağaç').click()
    await expect(treeRow(page, 'Ana hal')).toBeVisible()
    expect(await historyLength(page)).toBe(before)
    await page.goBack()
    await expect(field(page)).toHaveValue('bir')
    await page.goBack()
    await expect(page).toHaveURL(LIST)
  })

  test('geçmişi göstermeyen tarayıcıda da yukarı bağlantıları ve devam etmek çalışır', async ({ page }) => {
    await page.addInitScript(() => Object.defineProperty(window, 'navigation', { value: undefined }))
    await page.reload()
    await newPoem(page, 'Yağmur', 'bir')
    await takeVersion(page, 'Ana hal')
    await write(page, 'bir iki', 'Uzun')
    await continueFrom(page, 'Ana hal')
    await expect(field(page)).toHaveValue('bir')
    await openTree(page)
    await pause(page)
    await upTo(page, 'Şiir').click()
    await expect(field(page)).toHaveValue('bir')
    await pause(page)
    await openList(page)
    await expect(page.getByTestId('version-count')).toHaveText('2 versiyon')
  })

  test('olmayan versiyon ağaca, olmayan şiir listeye götürür', async ({ page }) => {
    await newPoem(page, 'Yağmur', 'bir')
    await takeVersion(page, 'Ana hal')
    const poem = new URL(page.url()).hash
    await page.goto(`${poem}/agac/yok`)
    await expect(page).toHaveURL(TREE)
    await expect(treeRow(page, 'Ana hal')).toBeVisible()
    for (const hash of ['#/siir/yok/agac', '#/siir/yok/agac/yok']) {
      await page.goto(hash)
      await expect(page).toHaveURL(LIST)
      await expect(page.getByTestId('poem-item')).toHaveCount(1)
    }
  })
})

test('versiyona geçilemezse önizlemede kalır ve söyler', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await write(page, 'bir iki', 'Uzun')
  await openTree(page)
  await treeRow(page, 'Ana hal').click()
  await failWrites(page, 'positions')
  const go = page.getByRole('button', { name: 'Buradan devam et' })
  await go.click()
  await expect(page.getByRole('alert')).toHaveText('Bu versiyona geçilemedi. Yeniden dene.')
  await expect(page).toHaveURL(PREVIEW)
  await restoreWrites(page)
  await go.click()
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
  await expect(field(page)).toHaveValue('bir')
})

/**
 * The switch asks the browser twice whether this window still holds the poems: after storing what
 * was typed, and right before it writes. Leaves the preview during one of them.
 */
for (const [moment, call, stays] of [
  ['başlamadan', 1, 'Uzun'],
  ['sürerken', 2, 'Ana hal'],
] as const) {
  test(`versiyona geçiş ${moment} çıkılınca ağaç da yazma ekranı da aynı versiyonu gösterir`, async ({ page }) => {
    await newPoem(page, 'Yağmur', 'bir')
    await takeVersion(page, 'Ana hal')
    await write(page, 'bir iki', 'Uzun')
    await openTree(page)
    await treeRow(page, 'Ana hal').click()
    await expect(page.locator('[data-diff=same]')).toHaveText(['bir'])
    await page.evaluate((call) => {
      const query = navigator.locks.query.bind(navigator.locks)
      let calls = 0
      navigator.locks.query = async () => {
        if (++calls === call) {
          history.back()
          await new Promise((resolve) => setTimeout(resolve, 500))
        }
        return query()
      }
    }, call)
    await page.getByRole('button', { name: 'Buradan devam et' }).click()
    await expect(page).toHaveURL(TREE)
    await expect(page.locator('[data-testid=tree-row][aria-current=true]')).toContainText(stays)
    await page.waitForTimeout(700)
    await expect(page).toHaveURL(TREE)
    await upTo(page, 'Şiir').click()
    await expect(page.getByTestId('current-version')).toHaveText(stays)
  })
}

test.describe('çift dokunuş yeni ekranda bir şeye basmaz', () => {
  for (const gap of [0, 40, 250]) {
    for (const x of [200, 300]) {
      for (const draft of [false, true]) {
        test(`Buradan devam et, ${gap} ms, x=${x}, ${draft ? 'taslaklı' : 'taslaksız'}`, async ({ page }) => {
          await newPoem(page, 'Yağmur', 'bir')
          await takeVersion(page, 'Ana hal')
          if (draft) await field(page).fill('bir, yarım')
          await openTree(page)
          await treeRow(page, 'Ana hal').click()
          await doubleTap(page, page.getByRole('button', { name: 'Buradan devam et' }), gap, x)
          await expect(page).toHaveURL(POEM)
          await expect(field(page)).toHaveValue(draft ? 'bir, yarım' : 'bir')
          await expect(page.getByRole('dialog')).toHaveCount(0)
        })
      }
    }

    test(`ağaca giden, ağaçtaki ve yukarı dönen dokunuşlar, ${gap} ms`, async ({ page }) => {
      await newPoem(page, 'Yağmur', 'bir')
      await takeVersion(page, 'Ana hal')
      await doubleTap(page, upTo(page, 'Ağaç'), gap)
      await expect(page).toHaveURL(TREE)
      // Where the preview has "Adını değiştir".
      await doubleTap(page, treeRow(page, 'Ana hal'), gap, 80)
      await expect(page).toHaveURL(PREVIEW)
      await expect(page.locator('[data-diff=same]')).toHaveText(['bir'])
      await expect(page.getByRole('dialog')).toHaveCount(0)
      await doubleTap(page, upTo(page, 'Ağaç'), gap)
      await expect(page).toHaveURL(TREE)
      await expect(treeRow(page, 'Ana hal')).toBeVisible()
      await doubleTap(page, upTo(page, 'Şiir'), gap)
      await expect(page).toHaveURL(POEM)
      await expect(field(page)).toHaveValue('bir')
    })
  }

  test('ekran değişince başka yere dokunmak ve klavye hemen çalışır', async ({ page }) => {
    await newPoem(page, 'Yağmur', 'bir')
    await takeVersion(page, 'Ana hal')
    await upTo(page, 'Ağaç').tap()
    await treeRow(page, 'Ana hal').tap()
    await page.getByRole('button', { name: 'Buradan devam et' }).tap()
    await upTo(page, 'Şiirler').tap()
    await page.getByRole('link', { name: 'Yağmur' }).tap()
    await upTo(page, 'Ağaç').tap()
    await treeRow(page, 'Ana hal').tap()
    await upTo(page, 'Ağaç').tap()
    // The same spot, but not a tap.
    await upTo(page, 'Şiir').press('Enter')
    await expect(field(page)).toHaveValue('bir')
  })
})

test('versiyon adı her yerde değişir, metni ve taslağı değişmez', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await write(page, 'bir iki', 'Uzun')
  await field(page).fill('bir iki, yarım')
  await openTree(page)
  await treeRow(page, 'Uzun').click()
  await page.getByRole('button', { name: 'Adını değiştir' }).click()
  await expect(page.getByLabel('Versiyon adı')).toHaveValue('Uzun')
  await page.getByLabel('Versiyon adı').fill('Işıklı son')
  await page.getByRole('button', { name: 'Kaydet' }).click()

  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByRole('heading', { name: 'Işıklı son' })).toBeVisible()
  expect(await previewText(page)).toBe('bir iki')
  await upTo(page, 'Ağaç').click()
  await expect(page.getByTestId('tree-row')).toHaveText([/Ana hal/, /Işıklı son/])
  await pause(page)
  await upTo(page, 'Şiir').click()
  await expect(page.getByTestId('current-version')).toHaveText('Işıklı son')
  await expect(field(page)).toHaveValue('bir iki, yarım')
})

test.describe('360 piksele sığar', () => {
  const smallTargets = (page: Page) =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('button, a')].filter((el) => {
          const box = el.getBoundingClientRect()
          return box.height < 44 || box.width < 44
        }).length,
    )

  test('uzun ad ve 30 versiyonluk zincir ekranı taşırmaz', async ({ page }) => {
    const long = 'Gecenin en uzun yerinde söylenmemiş sözler '.repeat(4) + 'boşluksuz'.repeat(12)
    await newPoem(page, long, '')
    const chain = Array.from({ length: 30 }, (_, i) => ({
      id: `v${i}`,
      parentId: i ? `v${i - 1}` : null,
      name: i % 7 === 3 ? `${long} ${i}` : `Versiyon ${i}`,
      text: `${long}\n${i}`,
    }))
    await seedVersions(page, chain, 'v28')
    await openTree(page)
    await expect(page.getByTestId('tree-row')).toHaveCount(30)
    expect(new Set(await depths(page))).toEqual(new Set([0]))
    expect(await pageFits(page)).toBe(true)
    expect(await page.locator('.tree').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
    expect(await smallTargets(page)).toBe(0)
    await expect(page.getByText('Buradasın')).toBeInViewport({ ratio: 1 })

    await treeRow(page, `${long} 24`).click()
    await expect(page.locator('[data-diff=added]')).toHaveText(['24'])
    expect(await pageFits(page)).toBe(true)
    expect(await smallTargets(page)).toBe(0)
    await expect(page.getByRole('button', { name: 'Buradan devam et' })).toBeInViewport({ ratio: 1 })
  })

  test('iç içe 12 çatalda yalnızca ağaç alanı yana kayar', async ({ page }) => {
    await newPoem(page, 'Yağmur', '')
    const versions = [{ id: 'd0', parentId: null as string | null, name: 'Ana hal', text: '0' }]
    for (let i = 1; i <= 12; i++) {
      const parentId = `d${i - 1}`
      versions.push(
        { id: `d${i}`, parentId, name: `${i}. çatal, yağmurlu`, text: `${i}` },
        { id: `s${i}`, parentId, name: `${i}. çatal, kısa`, text: `${i} kısa` },
      )
    }
    await seedVersions(page, versions, 'd12')
    await openTree(page)
    expect(await depths(page)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])

    // The current version is the deepest one, and it is in view at once.
    await expect(treeRow(page, '12. çatal, yağmurlu').locator('.tree-name')).toBeInViewport({ ratio: 1 })
    await expect(page.getByText('Buradasın')).toBeInViewport({ ratio: 1 })

    const tree = page.locator('.tree')
    expect(await tree.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
    expect(await pageFits(page)).toBe(true)
    await tree.evaluate((el) => el.scrollTo(9999, 0))
    expect(await tree.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0)
    expect(await page.evaluate(() => [scrollX, document.querySelector('.screen')!.scrollLeft])).toEqual([0, 0])
    await expect(upTo(page, 'Şiir')).toBeInViewport({ ratio: 1 })

    const widths = await page
      .locator('.tree-name')
      .evaluateAll((names) => names.map((name) => name.parentElement!.getBoundingClientRect().width))
    expect(Math.min(...widths)).toBeGreaterThanOrEqual(160)
  })
})
