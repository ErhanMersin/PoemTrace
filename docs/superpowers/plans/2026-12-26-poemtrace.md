# PoemTrace Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Şiirlerin versiyonlarını ağaç yapısında tutan, telefona kurulabilen, internetsiz çalışan bir PWA.

**Architecture:** Üç katman var: saf fonksiyonlar (`domain`, `backup`), IndexedDB deposu (`storage`) ve Preact ekranları (`ui`). Ekranlar veriye yalnızca `Repo` arayüzünden erişir. Versiyonlar değişmez kayıtlardır, ağaç `parentId` bağlarından her seferinde hesaplanır.

**Tech Stack:** TypeScript 7, Vite 8, Preact 11, idb 8, diff 10, vite-plugin-pwa 2, Vitest 5 + fake-indexeddb, Playwright (Chromium)

**Spec:** `docs/superpowers/specs/2026-12-26-poemtrace-design.md`

## Global Constraints

- Arayüz Türkçedir. `<html lang="tr">`.
- Şiirler yalnızca cihazda durur: uygulama kendi dosyaları dışında hiçbir ağ isteği yapmaz. Yazı tipleri de projeye dahil edilir.
- Versiyon metni kaydedildikten sonra hiçbir kod yolu onu değiştirmez.
- Öncelikli ekran 360 px genişlik. Dokunma hedefleri en az 44 px, yazı alanı en az 16 px.
- Kimlikler `crypto.randomUUID()`, zamanlar `Date.now()`.
- Kayıt hatası sessiz kalmaz: ekranda "Kaydedilemedi" uyarısı çıkar, yazılan metin alanda durur.
- Uygulama alt klasörde de çalışır: Vite `base: './'`, adresler `#/...` biçiminde.
- Yayınlama ve GitHub'a gönderme kullanıcı onayı olmadan yapılmaz.
- Birbirinden bağımsız kontroller (tip kontrolü, birim testleri, e2e) aynı anda çalıştırılır.

## Review Focus

1. **Yazar yazmaz uygulamanın kapanması:** son harfe kadar taslak yerinde olmalı (Task 4).
2. **Android geri tuşu:** ağaçtan yazmaya, yazmadan listeye dönmeli, uygulamadan çıkmamalı (Task 5).
3. **"Kaydet"e çift dokunma:** tek versiyon oluşmalı (Task 4).
4. **Üst versiyonu eksik ya da döngülü yedek dosyası:** tümüyle reddedilmeli, mevcut veri aynı kalmalı (Task 3).
5. **Uzun isimler ve uzun versiyon zinciri:** 360 px ekranda sayfa yana taşmamalı (Task 5).

## Dosya yapısı

| Dosya | Sorumluluk |
|---|---|
| `src/domain/types.ts` | `Poem`, `Version`, `Draft` |
| `src/domain/tree.ts` | Versiyon listesinden ağaç satırları |
| `src/domain/diff.ts` | Satır farkı |
| `src/storage/repo.ts` | IndexedDB şeması ve `Repo` |
| `src/backup/backup.ts` | Yedek biçimi, doğrulama, birleştirme |
| `src/ui/` | `App`, `router`, `PoemList`, `Editor`, `TreeView`, `VersionPreview`, `NameDialog`, `BackupPanel`, `styles.css` |
| `tests/unit/`, `tests/e2e/` | Vitest ve Playwright testleri |

---

### Task 1: Proje iskeleti, ağaç ve satır farkı

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.config.ts`, `index.html`, `.gitignore`, `src/main.tsx`, `src/domain/types.ts`, `src/domain/tree.ts`, `src/domain/diff.ts`
- Test: `tests/unit/tree.test.ts`, `tests/unit/diff.test.ts`

**Interfaces — Produces:**

```ts
interface Poem { id: string; title: string; titleUpdatedAt: number; createdAt: number }
interface Version { id: string; poemId: string; parentId: string | null; name: string; nameUpdatedAt: number; text: string; createdAt: number }
interface Draft { poemId: string; baseVersionId: string | null; text: string; updatedAt: number }

type RowKind = 'root' | 'branch' | 'continuation'
interface TreeRow { version: Version; depth: number; kind: RowKind }
function buildRows(versions: Version[]): TreeRow[]

interface DiffLine { type: 'same' | 'added' | 'removed'; text: string }
function diffLines(parentText: string | null, text: string): DiffLine[]
```

- [ ] **Step 1:** `git init`, bağımlılıkları kur, npm betiklerini tanımla: `dev`, `build`, `preview`, `typecheck` (`tsc --noEmit`), `test` (`vitest run`), `e2e` (`playwright test`). `.gitignore`: `node_modules`, `dist`, `test-results`, `playwright-report`.

- [ ] **Step 2: Ağaç testlerini yaz.** `v(id, parentId, createdAt)` test yardımcısıdır.

```ts
test('tek devam aynı girintide, kardeşler bir içeride', () => {
  const rows = buildRows([v('ana', null, 1), v('k1', 'ana', 2), v('k23', 'ana', 5), v('k1b', 'k1', 3), v('k1c', 'k1b', 4)])
  expect(rows.map(r => [r.version.id, r.depth, r.kind])).toEqual([
    ['ana', 0, 'root'], ['k1', 1, 'branch'], ['k1b', 1, 'continuation'], ['k1c', 1, 'continuation'], ['k23', 1, 'branch'],
  ])
})
test('kardeşler giriş sırasından bağımsız olarak eskiden yeniye dizilir', () => {
  const rows = buildRows([v('c', 'ana', 3), v('b', 'ana', 2), v('ana', null, 1)])
  expect(rows.map(r => r.version.id)).toEqual(['ana', 'b', 'c'])
})
test('boş liste boş ağaç verir', () => expect(buildRows([])).toEqual([]))
```

- [ ] **Step 3: Fark testlerini yaz.**

```ts
test('değişen satır eski ve yeni olarak görünür', () => {
  expect(diffLines('a\nb\nc', 'a\nx\nc')).toEqual([
    { type: 'same', text: 'a' }, { type: 'removed', text: 'b' }, { type: 'added', text: 'x' }, { type: 'same', text: 'c' },
  ])
})
test('kökte üst yoktur, her satır aynı sayılır', () => {
  expect(diffLines(null, 'a\n\nb')).toEqual([
    { type: 'same', text: 'a' }, { type: 'same', text: '' }, { type: 'same', text: 'b' },
  ])
})
test('sona kıta eklemek eski son satırı değişmiş göstermez', () => {
  expect(diffLines('a', 'a\n\nb').map(l => l.type)).toEqual(['same', 'added', 'added'])
})
```

- [ ] **Step 4:** `npm test` çalıştır. Beklenen: modüller olmadığı için FAIL.
- [ ] **Step 5:** `buildRows` ve `diffLines` yaz. Girinti yalnızca üst versiyonun birden çok çocuğu varsa bir artar, böylece uzun zincirler ekranı yana itmez. Fark için metni `\n` ile bölüp `diff` paketinin `diffArrays` fonksiyonunu kullan.
- [ ] **Step 6:** `npm test` ve `npm run typecheck` aynı anda. Beklenen: PASS.
- [ ] **Step 7:** Commit: `feat: version tree and line diff`

---

### Task 2: Depo

**Files:**
- Create: `src/storage/repo.ts`
- Test: `tests/unit/repo.test.ts` (her test `fake-indexeddb` ile ayrı veritabanı adı kullanır)

**Interfaces**
- Consumes: Task 1 tipleri.
- Produces:

```ts
interface PoemSummary { poem: Poem; versionCount: number; hasDraft: boolean; lastActivityAt: number }
interface PoemState { poem: Poem; versions: Version[]; drafts: Draft[]; currentVersionId: string | null; text: string }

function openRepo(dbName?: string): Promise<Repo>   // varsayılan 'poemtrace'
interface Repo {
  listPoems(): Promise<PoemSummary[]>               // son çalışılan en üstte
  createPoem(title: string): Promise<Poem>
  renamePoem(id: string, title: string): Promise<void>
  deletePoem(id: string): Promise<void>             // versiyon, taslak ve konumla birlikte
  getPoem(id: string): Promise<PoemState | undefined>
  saveDraft(poemId: string, baseVersionId: string | null, text: string): Promise<void>
  takeVersion(input: { poemId: string; parentId: string | null; name: string; text: string }): Promise<Version>
  renameVersion(id: string, name: string): Promise<void>
  setCurrent(poemId: string, versionId: string): Promise<void>
}
```

`PoemState.text`: bulunulan versiyonun taslağı varsa o, yoksa versiyonun metni, versiyon da yoksa `''`.

- [ ] **Step 1: Testleri yaz.** Test adları ve doğrulamaları:

```ts
test('versiyon alınca yeni versiyona geçilir, taslak silinir', async () => {
  const p = await repo.createPoem('Yağmur')
  await repo.saveDraft(p.id, null, 'bir')
  const ana = await repo.takeVersion({ poemId: p.id, parentId: null, name: 'Ana hal', text: 'bir' })
  const s = await repo.getPoem(p.id)
  expect(s).toMatchObject({ currentVersionId: ana.id, text: 'bir', drafts: [] })
})
test('dalın içinden dal açılır, üst metinler değişmez', async () => {
  // ana -> k1 -> k1b, sonra setCurrent(ana) ve ana -> k23
  expect(parents).toEqual({ ana: null, k1: 'ana', k1b: 'k1', k23: 'ana' })
  expect(texts.ana).toBe('bir')
})
test('her versiyonun taslağı ayrıdır', async () => {
  // ana üzerinde 'x', k1 üzerinde 'y' taslağı
  await repo.setCurrent(p.id, ana.id); expect((await repo.getPoem(p.id))!.text).toBe('x')
  await repo.setCurrent(p.id, k1.id); expect((await repo.getPoem(p.id))!.text).toBe('y')
})
test('taslak versiyon metnine geri dönerse silinir', async () => { expect(state.drafts).toEqual([]) })
test('metin aynıysa versiyon alınmaz', async () => { await expect(sameTextTake).rejects.toThrow() })
test('ikinci kök açılamaz', async () => { await expect(secondRootTake).rejects.toThrow() })
test('silinen şiirden geriye kayıt kalmaz, diğer şiir durur', async () => {
  expect(await repo.getPoem(p.id)).toBeUndefined()
  expect((await repo.listPoems()).map(s => s.poem.id)).toEqual([other.id])
})
```

- [ ] **Step 2:** `npm test -- repo`. Beklenen: FAIL.
- [ ] **Step 3:** Depoyu yaz. Tablolar: `poems`, `versions` (`poemId` indeksi), `drafts` (anahtar `[poemId, baseVersionId ?? '']`), `positions` (`poemId` → `currentVersionId`), `meta`. `takeVersion` kontrolü, versiyon kaydını, taslak silmeyi ve konum değişimini **tek işlemde** yapar. İsim ve başlık kırpılır, boş versiyon adı hata verir. Konum kaydı yoksa en yeni versiyon seçilir.
- [ ] **Step 4:** `npm test` ve `npm run typecheck` aynı anda. Beklenen: PASS.
- [ ] **Step 5:** Commit: `feat: poem storage`

---

### Task 3: Yedek biçimi ve birleştirme

**Files:**
- Create: `src/backup/backup.ts`
- Modify: `src/storage/repo.ts`
- Test: `tests/unit/backup.test.ts`

**Interfaces — Produces:**

```ts
interface BackupData { app: 'poemtrace'; schema: 1; exportedAt: number; poems: Poem[]; versions: Version[] }
class BackupError extends Error {}                  // message kullanıcıya gösterilir
function parseBackup(json: string): BackupData      // geçersizse BackupError
function mergeBackup(local: Pick<BackupData, 'poems' | 'versions'>, incoming: BackupData): { poems: Poem[]; versions: Version[]; addedPoems: number; addedVersions: number }

// Repo'ya eklenenler
exportData(): Promise<BackupData>                   // versiyonu olmayan şiirler girmez
importData(data: BackupData): Promise<{ addedPoems: number; addedVersions: number }>
poemsWithDrafts(): Promise<number>
versionsSinceBackup(): Promise<number>              // createdAt > son yedek zamanı
markBackedUp(at: number): Promise<void>
```

Hata metinleri: `Bu dosya bir PoemTrace yedeği değil.` · `Yedek dosyası bozuk, hiçbir şey yüklenmedi.` · `Bu yedek uygulamanın daha yeni bir sürümüyle alınmış.`

- [ ] **Step 1: Testleri yaz.**

```ts
test('yedek boş cihaza yüklenince ağaç aynen kurulur', async () => {
  await b.importData(parseBackup(JSON.stringify(await a.exportData())))
  expect((await b.getPoem(p.id))!.versions).toEqual((await a.getPoem(p.id))!.versions)
})
test('aynı yedek ikinci kez hiçbir şey eklemez', async () => {
  expect(await b.importData(data)).toEqual({ addedPoems: 0, addedVersions: 0 })
})
test('iki cihazda aynı versiyondan devam iki dal olur', async () => {
  expect(childrenOf(ana.id)).toEqual(['telefon', 'bilgisayar'])
})
test('yükleme yerel versiyonu, taslağı ve konumu korur', async () => {
  expect(after).toMatchObject({ text: 'yerel taslak', currentVersionId: before.currentVersionId })
})
test('isimde en son değiştirilen kalır, metin yereldeki kalır', () => {
  expect(merged.versions[0]).toMatchObject({ name: 'yeni ad', text: 'yerel metin' })
})
test.each([
  ['json değil', 'merhaba', 'Bu dosya bir PoemTrace yedeği değil.'],
  ['başka json', '{"a":1}', 'Bu dosya bir PoemTrace yedeği değil.'],
  ['yeni şema', withSchema(2), 'Bu yedek uygulamanın daha yeni bir sürümüyle alınmış.'],
  ['üst versiyon yok', withMissingParent(), 'Yedek dosyası bozuk, hiçbir şey yüklenmedi.'],
  ['döngü', withCycle(), 'Yedek dosyası bozuk, hiçbir şey yüklenmedi.'],
  ['üst başka şiirde', withForeignParent(), 'Yedek dosyası bozuk, hiçbir şey yüklenmedi.'],
  ['yinelenen kimlik', withDuplicateId(), 'Yedek dosyası bozuk, hiçbir şey yüklenmedi.'],
])('%s reddedilir', (_ad, json, mesaj) => expect(() => parseBackup(json)).toThrow(mesaj))
test('yedekten sonra alınan versiyonlar sayılır, yüklenenler sayılmaz', async () => {
  expect(await repo.versionsSinceBackup()).toBe(2)
})
```

- [ ] **Step 2:** `npm test -- backup`. Beklenen: FAIL.
- [ ] **Step 3:** `parseBackup` her alanın tipini, kimliklerin tekilliğini, şiir ve üst versiyon bağlarını ve döngüyü denetler. `importData` okuma, birleştirme ve yazmayı tek işlemde yapar. Hiç yedek alınmamışsa bütün yerel versiyonlar sayılır. Yüklenenlerin sayılmaması için yüklenen kimlikler `meta` içinde tutulur, yeni yedekte temizlenir.
- [ ] **Step 4:** `npm test` ve `npm run typecheck` aynı anda. Beklenen: PASS.
- [ ] **Step 5:** Commit: `feat: backup format and merge`

---

### Task 4: Şiir listesi, yazma ekranı ve "Versiyon al"

**Files:**
- Create: `src/ui/App.tsx`, `src/ui/router.ts`, `src/ui/PoemList.tsx`, `src/ui/Editor.tsx`, `src/ui/NameDialog.tsx`, `src/ui/styles.css`, `playwright.config.ts`
- Modify: `src/main.tsx`
- Test: `tests/e2e/write.spec.ts`

**Interfaces**
- Consumes: `Repo`.
- Produces: adresler `#/`, `#/siir/:id`, `#/siir/:id/agac`, `#/siir/:id/agac/:versionId`. `NameDialog({ title, initialName, onSubmit, onCancel })`, `onSubmit: (name: string) => Promise<void>`.

Ekran metinleri: `Yeni şiir`, `Şiirin`, `Başlık`, `Versiyon al`, `Versiyon adı`, `Kaydet`, `Vazgeç`, `Ağaç`, `Sil`. Başlıksız şiir listede `Adsız şiir` görünür. Yazma ekranının üstünde bulunulan versiyonun adı, ilk versiyondan önce `Henüz versiyon yok` yazar.

- [ ] **Step 1:** Playwright'ı ayarla: yalnızca Chromium, 360×780 dokunmatik ekran, `npm run build && npm run preview` sunucusu, testler paralel. `npx playwright install chromium`.
- [ ] **Step 2: e2e testlerini yaz.** Her test boş tarayıcı verisiyle başlar.

```ts
test('yaz, versiyon al, yeni versiyonda devam et', async ({ page }) => {
  await newPoem(page, 'Yağmur', 'bir')
  await page.getByRole('button', { name: 'Versiyon al' }).click()
  await expect(page.getByLabel('Versiyon adı')).toHaveValue('Ana hal')
  await page.getByRole('button', { name: 'Kaydet' }).click()
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
  await expect(page.getByRole('button', { name: 'Versiyon al' })).toBeDisabled()
})
test('yazdıktan hemen sonra kapanırsa taslak durur', async ({ page, context }) => {
  await page.getByLabel('Şiirin').pressSequentially('son harfe kadar')
  const url = page.url(); await page.close()
  const again = await context.newPage(); await again.goto(url)
  await expect(again.getByLabel('Şiirin')).toHaveValue('son harfe kadar')
})
test('Kaydet çift dokunuşta tek versiyon alır', async ({ page }) => {
  await page.getByRole('button', { name: 'Kaydet' }).dblclick()
  await page.goto('#/'); await expect(page.getByTestId('version-count')).toHaveText('1 versiyon')
})
test('silme onay ister, vazgeçince şiir durur', async ({ page }) => { /* Sil → Vazgeç: 1 şiir; Sil → Sil: 0 şiir */ })
```

- [ ] **Step 3:** `npm run e2e`. Beklenen: FAIL.
- [ ] **Step 4:** Görsel yön için `frontend-design` yeteneğini kullan. Sınır: sakin, metnin öne çıktığı bir yazı ortamı, açık ve koyu tema, Türkçe karakterleri tam bir şiir yazı tipi.
- [ ] **Step 5:** Ekranları yaz. Taslak **her değişiklikte beklemeden** ve sırayla kaydedilir, gecikmeli kayıt kullanılmaz. Önerilen ad ilk versiyonda `Ana hal`, sonrakilerde `Versiyon N` (N = versiyon sayısı + 1) ve metni seçili gelir. Gönderim sürerken `Kaydet` pasiftir.
- [ ] **Step 6:** `npm test`, `npm run typecheck` ve `npm run e2e` aynı anda. Beklenen: PASS.
- [ ] **Step 7:** Commit: `feat: poem list and editor`

---

### Task 5: Ağaç ve önizleme

**Files:**
- Create: `src/ui/TreeView.tsx`, `src/ui/VersionPreview.tsx`
- Modify: `src/ui/App.tsx`, `src/ui/styles.css`
- Test: `tests/e2e/tree.spec.ts`

**Interfaces — Consumes:** `buildRows`, `diffLines`, `Repo.getPoem/setCurrent/renameVersion`, `NameDialog`, Task 4 adresleri.

Ekran metinleri: `Buradan devam et`, `Adını değiştir`, `Buradasın`, `Taslak var`.

- [ ] **Step 1: e2e testlerini yaz.**

```ts
test('spec örneğindeki ağaç kurulur', async ({ page }) => {
  // Ana hal → "1. kıta" → "2. kıta"; 1. kıta'ya dönüp "3. kıta"; Ana hal'e dönüp "2 ve 3. kıta"
  await expect(page.getByTestId('tree-row')).toHaveText([/Ana hal/, /1\. kıta/, /2\. kıta/, /3\. kıta/, /2 ve 3\. kıta/])
  expect(await depths(page)).toEqual([0, 1, 2, 2, 1])
})
test('önizleme değişen satırları gösterir', async ({ page }) => {
  await expect(page.locator('[data-diff=removed]')).toHaveText(['eski satır'])
  await expect(page.locator('[data-diff=added]')).toHaveText(['yeni satır'])
})
test('başka versiyona geçmek taslağı kaybettirmez', async ({ page }) => { /* taslak yaz → Ana hal'den devam et → geri dön: taslak metni alanda, ağaçta "Taslak var" */ })
test('geri tuşu ağaçtan yazmaya, yazmadan listeye döner', async ({ page }) => {
  await page.goBack(); await expect(page).toHaveURL(/#\/siir\/[^/]+$/)
  await page.goBack(); await expect(page).toHaveURL(/#\/$/)
})
test('uzun ad ve 30 versiyonluk zincir ekranı taşırmaz', async ({ page }) => {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})
test('versiyon adı değişir, metni değişmez', async ({ page }) => { /* yeni ad ağaçta, önizleme metni aynı */ })
```

- [ ] **Step 2:** `npm run e2e -- tree`. Beklenen: FAIL.
- [ ] **Step 3:** Ekranları yaz. `continuation` satırı üstündekine düz çizgiyle, `branch` satırı dirsekle bağlanır. Çok derin dallarda yalnızca ağaç alanı yana kayar. Eklenen ve çıkan satırlar renge ek olarak `+` ve `−` ile ayrılır. "Buradan devam et" yazma ekranına döner ve geçmişte ağacı geride bırakmaz, böylece geri tuşu listeye götürür.
- [ ] **Step 4:** `npm test`, `npm run typecheck` ve `npm run e2e` aynı anda. Beklenen: PASS.
- [ ] **Step 5:** Commit: `feat: version tree and preview`

---

### Task 6: Yedek ekranı

**Files:**
- Create: `src/ui/BackupPanel.tsx`
- Modify: `src/ui/PoemList.tsx`
- Test: `tests/e2e/backup.spec.ts`

**Interfaces — Consumes:** Task 3'teki `Repo` eklentileri, `parseBackup`, `BackupError`.

Ekran metinleri: `Yedek al` · `Yedekten yükle` · `{n} şiirde versiyon alınmamış taslak var, yedeğe girmez.` · `{p} şiir, {v} versiyon eklendi.` · `Her şey zaten güncel.` · `Son yedekten beri {n} yeni versiyon var.`

- [ ] **Step 1: e2e testlerini yaz.**

```ts
test('yedek başka cihazda ağacı kurar', async ({ page, browser }) => {
  // page: 3 versiyonlu şiir, Yedek al → indirilen dosya; yeni context: Yedekten yükle
  expect(download.suggestedFilename()).toMatch(/^poemtrace-yedek-\d{4}-\d{2}-\d{2}\.json$/)
  await expect(other.getByText('1 şiir, 3 versiyon eklendi.')).toBeVisible()
})
test('bozuk dosya hata verir, şiirler durur', async ({ page }) => {
  await expect(page.getByText('Bu dosya bir PoemTrace yedeği değil.')).toBeVisible()
  await expect(page.getByTestId('poem-item')).toHaveCount(1)
})
test('taslak varsa yedek alırken söylenir', async ({ page }) => { /* "1 şiirde versiyon alınmamış taslak var, yedeğe girmez." */ })
test('hatırlatma 5. versiyonda çıkar, yedekten sonra kaybolur', async ({ page }) => { /* 4: yok, 5: var, Yedek al: yok */ })
```

- [ ] **Step 2:** `npm run e2e -- backup`. Beklenen: FAIL.
- [ ] **Step 3:** Paneli yaz. Dosya seçicide `accept` kullanma, bazı Android dosya seçicileri `.json` dosyalarını soluk gösterir. Aynı dosya art arda seçilebilsin diye seçimden sonra alanı sıfırla.
- [ ] **Step 4:** `npm test`, `npm run typecheck` ve `npm run e2e` aynı anda. Beklenen: PASS.
- [ ] **Step 5:** Commit: `feat: backup and restore`

---

### Task 7: Kurulabilir ve internetsiz uygulama

**Files:**
- Create: `public/icon.svg`, üretilen simgeler, `src/ui/UpdateBar.tsx`, `README.md`
- Modify: `vite.config.ts`, `index.html`, `src/main.tsx`, `src/ui/App.tsx`
- Test: `tests/e2e/offline.spec.ts`

- [ ] **Step 1: e2e testini yaz.**

```ts
test('internetsiz açılır ve versiyon alır', async ({ page, context }) => {
  await page.goto('/'); await page.evaluate(() => navigator.serviceWorker.ready)
  await context.setOffline(true); await page.reload()
  await newPoem(page, 'Çevrimdışı', 'bir'); await takeVersion(page, 'Ana hal')
  await expect(page.getByTestId('current-version')).toHaveText('Ana hal')
})
test('kendi adresi dışına istek yapmaz', async ({ page }) => { expect(foreignRequests).toEqual([]) })
```

- [ ] **Step 2:** `npm run e2e -- offline`. Beklenen: FAIL.
- [ ] **Step 3:** `vite-plugin-pwa` ayarı: `registerType: 'prompt'`, ad `PoemTrace`, `lang: 'tr'`, `display: 'standalone'`, `start_url` ve `scope` `'./'`, 192 ve 512 px simgeler ile bir `maskable` simge. Yeni sürüm gelince sayfa kendiliğinden yenilenmez, `Yeni sürüm hazır` çubuğundaki `Yenile` ile geçilir. Açılışta `navigator.storage.persist()` istenir.
- [ ] **Step 4:** README: çalıştırma, test, yedek biçimi, telefona kurulum adımları (Türkçe).
- [ ] **Step 5:** `npm test`, `npm run typecheck` ve `npm run e2e` aynı anda. Beklenen: PASS.
- [ ] **Step 6:** Commit: `feat: installable offline app`

---

### Task 8: Yayın ve telefona kurulum (kullanıcıyla birlikte)

- [ ] **Step 1:** Kullanıcıya nerede yayınlanacağını sor. Öneri GitHub Pages: ücretsiz hesapta kod herkese açık olur, şiirler koda ve siteye girmez. Onay gelmeden devam etme.
- [ ] **Step 2:** Onaylanan yere `dist` klasörünü yayınla, adresi 360 px genişlikte aç ve internetsiz testini orada elle tekrarla.
- [ ] **Step 3:** Kullanıcı telefonda Chrome ile adresi açar, menüden ana ekrana ekler. Birlikte denenecekler: uçak modunda açma, versiyon alma, geri tuşu, yedek alma, yedeği bilgisayarda yükleme.
