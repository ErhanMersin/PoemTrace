import { expect, test } from '@playwright/test'
import { AFTER_CLOSE, doubleTap, failWrites, newPoem, openList, restoreWrites, takeVersion } from './helpers'

test.beforeEach(async ({ page }) => {
  await page.goto('./')
})

test('yaz, versiyon al, yeni versiyonda devam et', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await expect(page.getByTestId('current-version')).toHaveText('Henüz versiyon yok')
  await page.getByRole('button', { name: 'Versiyon al' }).click()
  await expect(page.getByLabel('Versiyon adı')).toHaveValue('Ana hal')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toBeDisabled()

  await page.getByLabel('Şiirin').fill('bir iki')
  await page.getByRole('button', { name: 'Versiyon al' }).click()
  await expect(page.getByLabel('Versiyon adı')).toHaveValue('Versiyon 2')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByTestId('current-version')).toHaveText('Versiyon 2')
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir iki')

  await openList(page)
  await expect(page.getByTestId('poem-item')).toContainText('Yağmur')
  await expect(page.getByTestId('version-count')).toHaveText('2 versiyon')
})

test('önerilen ad seçili gelir, yazınca yerine geçer', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await page.getByRole('button', { name: 'Versiyon al' }).click()
  await expect(page.getByLabel('Versiyon adı')).toBeFocused()
  await page.keyboard.type('İlk ağıt')
  await page.keyboard.press('Enter')
  await expect(page.getByTestId('current-version')).toHaveText('İlk ağıt')
})

test('boş metinden ve boş adla versiyon alınmaz', async ({ page }) => {
  await newPoem(page, 'Yağmur', '')
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toBeDisabled()
  await page.getByLabel('Şiirin').fill('bir')
  await page.getByRole('button', { name: 'Versiyon al' }).click()
  await page.getByLabel('Versiyon adı').fill('   ')
  await expect(page.getByRole('button', { name: 'Kaydet' })).toBeDisabled()
})

test('metin eski haline dönünce versiyon al yeniden pasif olur', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await takeVersion(page, 'Ana hal')
  await page.getByLabel('Şiirin').press('End')
  await page.getByLabel('Şiirin').pressSequentially('x')
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toBeEnabled()
  await page.keyboard.press('Backspace')
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toBeDisabled()
})

test('yazdıktan hemen sonra kapanırsa taslak durur', async ({ page, context }) => {
  await newPoem(page, 'Yağmur', '')
  await page.getByLabel('Şiirin').pressSequentially('son harfe kadar')
  const url = page.url()
  await page.close()
  const again = await context.newPage()
  await again.goto(url)
  await expect(again.getByLabel('Şiirin')).toHaveValue('son harfe kadar', AFTER_CLOSE)
  await expect(again.getByLabel('Başlık')).toHaveValue('Yağmur')
})

test('yazdıktan hemen sonra listeye dönünce başlık ve metin durur', async ({ page }) => {
  await newPoem(page, '', '')
  await page.getByLabel('Şiirin').pressSequentially('ılık bir gün')
  await page.getByLabel('Başlık').pressSequentially('Işığın Şarkısı')
  await page.getByRole('link', { name: 'Şiirler' }).click()
  await expect(page.getByTestId('poem-item')).toContainText('Işığın Şarkısı')
  await expect(page.getByTestId('draft-mark')).toBeVisible()
  await page.getByRole('link', { name: 'Işığın Şarkısı' }).click()
  await expect(page.getByLabel('Şiirin')).toHaveValue('ılık bir gün')
})

test('yazarken imleç yerinde kalır', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir üç')
  const field = page.getByLabel('Şiirin')
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(4, 4))
  await field.pressSequentially('iki ', { delay: 30 })
  await expect(field).toHaveValue('bir iki üç')
})

test('klavye önerisi yazılırken alan bozulmaz, metin saklanır', async ({ page, context }) => {
  await newPoem(page, 'Yağmur', '')
  await page.getByLabel('Şiirin').focus()
  const keyboard = await context.newCDPSession(page)
  for (const text of ['y', 'ya', 'yağ', 'yağm', 'yağmu']) {
    await keyboard.send('Input.imeSetComposition', { text, selectionStart: text.length, selectionEnd: text.length })
    await expect(page.getByLabel('Şiirin')).toHaveValue(text)
  }
  await keyboard.send('Input.insertText', { text: 'yağmur' })
  await expect(page.getByLabel('Şiirin')).toHaveValue('yağmur')
  await page.reload()
  await expect(page.getByLabel('Şiirin')).toHaveValue('yağmur')
})

test('başlıksız şiir listede Adsız şiir görünür', async ({ page }) => {
  await newPoem(page, '  ', 'bir')
  await openList(page)
  await expect(page.getByTestId('poem-item')).toContainText('Adsız şiir')
})

test('Versiyon al dokunuşundan hemen önce yazılan harfler versiyona girer', async ({ page }) => {
  await newPoem(page, 'Yağmur', '')
  // Slow writes: the last letters are still waiting when the version is taken.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put
    IDBObjectStore.prototype.put = function (this: IDBObjectStore, ...args: [unknown, IDBValidKey?]) {
      for (let i = 0; i < 200; i++) this.count()
      return put.apply(this, args)
    }
  })
  await page.getByLabel('Şiirin').pressSequentially('son harfe kadar')
  await takeVersion(page, 'Ana hal')
  await expect(page.getByLabel('Şiirin')).toHaveValue('son harfe kadar')

  await page.reload()
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
  await expect(page.getByLabel('Şiirin')).toHaveValue('son harfe kadar')
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toBeDisabled()
  await openList(page)
  await expect(page.getByTestId('version-count')).toHaveText('1 versiyon')
  await expect(page.getByTestId('draft-mark')).toHaveCount(0)
})

test('Kaydet çift dokunuşta tek versiyon alır', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await page.getByRole('button', { name: 'Versiyon al' }).click()
  await page.getByRole('button', { name: 'Kaydet' }).dblclick()
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
  await page.goto('#/')
  await expect(page.getByTestId('version-count')).toHaveText('1 versiyon')
})

test('ikinci dokunuş kapanan pencerenin altına geçmez', async ({ page }) => {
  await newPoem(page, 'Yağmur', Array.from({ length: 30 }, (_, i) => `dize ${i}`).join('\n'))
  const field = page.getByLabel('Şiirin')
  await field.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(3, 3))
  await page.evaluate(() => {
    const beneath: string[] = []
    Object.assign(window, { beneath })
    addEventListener('click', (e) => (e.target as Element).closest('dialog') ?? beneath.push(String(e.target)))
  })
  await page.getByRole('button', { name: 'Versiyon al' }).tap()
  const box = (await page.getByRole('button', { name: 'Kaydet' }).boundingBox())!
  const [x, y] = [box.x + box.width / 2, box.y + box.height / 2]
  await page.touchscreen.tap(x, y)
  await page.waitForTimeout(200)
  await page.touchscreen.tap(x, y)
  await expect(page.getByRole('dialog')).toHaveCount(0)
  // Only the tap that opened the dialog reached the page.
  expect(await page.evaluate(() => (window as unknown as { beneath: string[] }).beneath)).toHaveLength(1)
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.selectionStart)).toBe(3)
})

test('vazgeçince ya da Escape ile pencere kapanır, odak düğmeye döner', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  const open = page.getByRole('button', { name: 'Versiyon al' })
  await open.click()
  await page.getByRole('button', { name: 'Vazgeç' }).click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(open).toBeFocused()
  await open.click()
  await page.keyboard.press('Escape')
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(open).toBeFocused()
  await expect(page.getByTestId('current-version')).toHaveText('Henüz versiyon yok')
})

test('taslak kaydedilemezse uyarır, metin durur, sonraki kayıtta uyarı kalkar', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await openList(page)
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir')
  await failWrites(page, 'drafts')
  await page.getByLabel('Şiirin').fill('bir iki')
  await expect(page.getByText('Kaydedilemedi')).toBeVisible()
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir iki')

  // Leaving and coming back must not bring the older stored text back.
  await openList(page)
  await expect(page.getByText('Kaydedilemedi')).toBeVisible()
  await page.getByRole('link', { name: 'Yağmur' }).click()
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir iki')

  await restoreWrites(page)
  await page.getByLabel('Şiirin').fill('bir iki üç')
  await expect(page.getByText('Kaydedilemedi')).toHaveCount(0)
  await page.reload()
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir iki üç')
})

test('versiyon kaydedilemezse pencere, ad ve metin durur', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await failWrites(page, 'versions')
  await page.getByRole('button', { name: 'Versiyon al' }).click()
  await page.getByLabel('Versiyon adı').fill('İlk hal')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByRole('dialog').getByText('Kaydedilemedi')).toBeVisible()
  await expect(page.getByLabel('Versiyon adı')).toHaveValue('İlk hal')
  await expect(page.getByLabel('Şiirin')).toHaveValue('bir')

  await restoreWrites(page)
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByTestId('current-version')).toHaveText('İlk hal')
})

test('silme onay ister, vazgeçince şiir durur', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await openList(page)
  await newPoem(page, 'Kar', 'iki')
  await openList(page)
  const rain = page.getByTestId('poem-item').filter({ hasText: 'Yağmur' })
  await rain.getByRole('button', { name: 'Sil' }).click()
  await expect(page.getByRole('dialog')).toContainText('Yağmur')
  const keep = page.getByRole('dialog').getByRole('button', { name: 'Vazgeç' })
  await expect(keep).toBeFocused()
  await keep.click()
  await expect(page.getByRole('dialog')).toHaveCount(0)
  await expect(page.getByTestId('poem-item')).toHaveCount(2)

  await rain.getByRole('button', { name: 'Sil' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sil' }).click()
  await expect(page.getByTestId('poem-item')).toHaveCount(1)
  await expect(page.getByTestId('poem-item')).toContainText('Kar')
  await expect(page.getByRole('button', { name: 'Yeni şiir' })).toBeFocused()
  await page.reload()
  await expect(page.getByTestId('poem-item')).toHaveCount(1)
})

test('silinemezse şiir ve uyarı görünür', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await openList(page)
  await page.evaluate(() => {
    IDBObjectStore.prototype.delete = () => {
      throw new DOMException('Broken', 'UnknownError')
    }
  })
  await page.getByTestId('poem-item').getByRole('button', { name: 'Sil' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Sil' }).click()
  await expect(page.getByRole('dialog').getByText('Silinemedi')).toBeVisible()
  await expect(page.getByTestId('poem-item')).toHaveCount(1)
})

test('şiir açılamazsa uyarı çıkar', async ({ page }) => {
  await failWrites(page, 'poems')
  await page.getByRole('button', { name: 'Yeni şiir' }).click()
  await expect(page.getByText('Kaydedilemedi')).toBeVisible()
  await restoreWrites(page)
  await page.getByRole('button', { name: 'Yeni şiir' }).click()
  await expect(page.getByLabel('Şiirin')).toBeVisible()
})

test('Yeni şiir çift dokunuşta tek şiir açar', async ({ page }) => {
  await page.getByRole('button', { name: 'Yeni şiir' }).dblclick()
  await expect(page.getByLabel('Şiirin')).toBeVisible()
  await openList(page)
  await expect(page.getByTestId('poem-item')).toHaveCount(1)
})

for (const gap of [40, 250]) {
  test(`liste ekranından açılan şiirde ikinci dokunuş bir şeye basmaz, ${gap} ms`, async ({ page }) => {
    const field = page.getByLabel('Şiirin')
    await doubleTap(page, page.getByRole('button', { name: 'Yeni şiir' }), gap)
    await expect(field).toBeVisible()
    await field.fill('bir')
    await takeVersion(page, 'Ana hal')
    await openList(page)
    // The row begins where the editor has its title field.
    await doubleTap(page, page.getByRole('link', { name: 'Adsız şiir' }), gap)
    await expect(field).toHaveValue('bir')
    await expect(page.getByLabel('Başlık')).not.toBeFocused()
    await expect(field).not.toBeFocused()
    await doubleTap(page, page.getByRole('link', { name: 'Şiirler' }), gap)
    await expect(page.getByTestId('poem-item')).toHaveCount(1)
  })
}

test('çift dokunuş yazı alanında sözcük seçer', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'yağmur')
  const field = page.getByLabel('Şiirin')
  await field.dblclick({ position: { x: 40, y: 25 } })
  expect(await field.evaluate((el: HTMLTextAreaElement) => el.value.slice(el.selectionStart, el.selectionEnd))).toBe('yağmur')
})

test('bilinmeyen adres listeyi, henüz olmayan ağaç adresi şiiri açar', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  const poem = new URL(page.url()).hash
  for (const hash of [`${poem}/agac`, `${poem}/agac/yok`]) {
    await page.goto(hash)
    await expect(page.getByLabel('Şiirin')).toHaveValue('bir')
  }
  for (const hash of ['#/boyle/bir/yer/yok', '#/siir/yok']) {
    await page.goto(hash)
    await expect(page.getByTestId('poem-item')).toHaveCount(1)
  }
})

test('veri açılamazsa boş sayfa yerine açıklama çıkar', async ({ page }) => {
  await page.addInitScript(() => {
    IDBFactory.prototype.open = () => {
      throw new DOMException('Denied', 'SecurityError')
    }
  })
  await page.reload()
  await expect(page.getByRole('alert')).toContainText('Şiirler açılamadı')
})

test('ekran klavyesi açıkken Versiyon al ve Kaydet ekranda kalır', async ({ page }) => {
  await newPoem(page, 'Yağmur', Array.from({ length: 80 }, (_, i) => `dize ${i}`).join('\n'))
  await expect(page.locator('meta[name=viewport]')).toHaveAttribute('content', /interactive-widget=resizes-content/)
  await page.setViewportSize({ width: 360, height: 420 })
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toBeInViewport({ ratio: 1 })
  expect((await page.getByLabel('Şiirin').boundingBox())!.height).toBeGreaterThan(200)
  await page.getByRole('button', { name: 'Versiyon al' }).click()
  await expect(page.getByRole('button', { name: 'Kaydet' })).toBeInViewport({ ratio: 1 })
})

test('uzun başlık ve ad 360 pikselde taşmaz, dokunma hedefleri yeterli', async ({ page }) => {
  const long = 'Gecenin en uzun yerinde söylenmemiş sözler '.repeat(4)
  await newPoem(page, long, 'bir')
  await takeVersion(page, long.trim())
  const fits = () => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)
  const smallTargets = () =>
    page.evaluate(
      () =>
        [...document.querySelectorAll('button, a, input')].filter((el) => {
          const box = el.getBoundingClientRect()
          return box.height < 44 || box.width < 44
        }).length,
    )
  expect(await fits()).toBe(true)
  expect(await smallTargets()).toBe(0)
  await openList(page)
  expect(await fits()).toBe(true)
  expect(await smallTargets()).toBe(0)
})
