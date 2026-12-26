import 'fake-indexeddb/auto'
import { openDB } from 'idb'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BackupError, copiesOf, parseBackup, type BackupData } from '../../src/backup/backup'
import { openRepo, type Repo } from '../../src/storage/repo'
import type { Poem, Version } from '../../src/domain/types'

const NOT_OURS = 'Bu dosya bir PoemTrace yedeği değil.'
const BROKEN = 'Yedek dosyası bozuk, hiçbir şey yüklenmedi.'
const TOO_NEW = 'Bu yedek uygulamanın daha yeni bir sürümüyle alınmış. Önce uygulamayı yenile.'
const UNREADABLE = 'Bu dosya okunamadı: PoemTrace yedeği değil ya da eksik inmiş. Hiçbir şey değişmedi.'

const poem = (id: string, extra: Partial<Poem> = {}): Poem => ({
  id,
  title: `şiir ${id}`,
  titleUpdatedAt: 10,
  createdAt: 10,
  ...extra,
})

const version = (id: string, poemId: string, parentId: string | null, extra: Partial<Version> = {}): Version => ({
  id,
  poemId,
  parentId,
  name: `ad ${id}`,
  nameUpdatedAt: 20,
  text: `metin ${id}`,
  createdAt: 20,
  ...extra,
})

const backup = (poems: Poem[], versions: Version[]): BackupData => ({
  app: 'poemtrace',
  schema: 1,
  exportedAt: 100,
  poems,
  versions,
})

/** A valid file: poem p with root v1 and its child v2. */
const valid = () => backup([poem('p')], [version('v1', 'p', null), version('v2', 'p', 'v1')])

/** The valid file as JSON, after `change` has damaged it. */
function damaged(change: (file: any) => void): string {
  const file: any = valid()
  change(file)
  return JSON.stringify(file)
}

describe('yedek dosyasını okuma', () => {
  test('geçerli dosya aynen okunur', () => {
    expect(parseBackup(JSON.stringify(valid()))).toEqual(valid())
  })

  test('baştaki BOM hoş görülür', () => {
    expect(parseBackup('\uFEFF' + JSON.stringify(valid()))).toEqual(valid())
  })

  test('bilinmeyen alanlar atılır', () => {
    const json = damaged((f) => {
      f.extra = 1
      f.poems[0].extra = 1
      f.versions[0].extra = 1
    })
    expect(parseBackup(json)).toStrictEqual(valid())
  })

  test('boş başlık, boş metin ve boş yedek geçerlidir', () => {
    const data = backup([poem('p', { title: '' })], [version('v1', 'p', null, { text: '' })])
    expect(parseBackup(JSON.stringify(data))).toEqual(data)
    expect(parseBackup(JSON.stringify(backup([], [])))).toEqual(backup([], []))
  })

  test('çok uzun versiyon zinciri okunur', () => {
    const chain = Array.from({ length: 20000 }, (_, i) => version(`v${i}`, 'p', i ? `v${i - 1}` : null))
    expect(parseBackup(JSON.stringify(backup([poem('p')], chain))).versions).toHaveLength(20000)
  })

  test.each([
    ['başka json', '{"a":1}'],
    ['null', 'null'],
    ['dizi', '[]'],
    ['başka uygulama', damaged((f) => (f.app = 'başka'))],
  ])('%s reddedilir: bizim yedeğimiz değil', (_ad, json) => {
    expect(() => parseBackup(json)).toThrow(BackupError)
    expect(() => parseBackup(json)).toThrow(NOT_OURS)
  })

  test.each([
    ['json değil', 'merhaba'],
    ['boş dosya', ''],
    ['yarım inmiş yedek', JSON.stringify(valid()).slice(0, -10)],
  ])('%s: okunamadığı söylenir', (_ad, json) => {
    expect(() => parseBackup(json)).toThrow(BackupError)
    expect(() => parseBackup(json)).toThrow(UNREADABLE)
  })

  test('yeni şema reddedilir, içeriği tanınmasa da', () => {
    const json = '{"app":"poemtrace","schema":2,"baskaBirSey":[]}'
    expect(() => parseBackup(json)).toThrow(BackupError)
    expect(() => parseBackup(json)).toThrow(TOO_NEW)
  })

  test.each<[string, (file: any) => void]>([
    ['şema yok', (f) => delete f.schema],
    ['şema metin', (f) => (f.schema = '2')],
    ['eski şema', (f) => (f.schema = 0)],
    ['yedek zamanı yok', (f) => delete f.exportedAt],
    ['şiirler dizi değil', (f) => (f.poems = {})],
    ['versiyonlar yok', (f) => delete f.versions],
    ['şiir nesne değil', (f) => f.poems.push(null)],
    ['versiyon nesne değil', (f) => f.versions.push('v')],
    ['şiir kimliği sayı', (f) => (f.poems[0].id = 1)],
    ['şiir kimliği boş', (f) => (f.poems[0].id = f.versions[0].poemId = f.versions[1].poemId = '')],
    ['başlık yok', (f) => delete f.poems[0].title],
    ['başlık zamanı metin', (f) => (f.poems[0].titleUpdatedAt = '10')],
    ['şiir zamanı yok', (f) => delete f.poems[0].createdAt],
    ['versiyon kimliği boş', (f) => (f.versions[1].id = '')],
    ['versiyonun şiiri metin değil', (f) => (f.versions[1].poemId = null)],
    ['üst kimliği yok', (f) => delete f.versions[0].parentId],
    ['üst kimliği sayı', (f) => (f.versions[1].parentId = 1)],
    ['ad metin değil', (f) => (f.versions[0].name = 5)],
    ['ad boş', (f) => (f.versions[0].name = '  \n ')],
    ['ad zamanı null', (f) => (f.versions[0].nameUpdatedAt = null)],
    ['metin yok', (f) => delete f.versions[0].text],
    ['versiyon zamanı metin', (f) => (f.versions[0].createdAt = '20')],
    ['üst versiyon yok', (f) => (f.versions[1].parentId = 'yok')],
    ['kendine bağlı versiyon', (f) => (f.versions[1].parentId = 'v2')],
    ['köklü şiirde döngü', (f) => f.versions.push(version('a', 'p', 'b'), version('b', 'p', 'a'))],
    ['köksüz döngü', (f) => (f.versions[0].parentId = 'v2')],
    [
      'üst başka şiirde',
      (f) => {
        f.poems.push(poem('q'))
        f.versions.push(version('w', 'q', null), version('w2', 'q', 'v1'))
      },
    ],
    ['iki kök', (f) => (f.versions[1].parentId = null)],
    ['olmayan şiirin versiyonu', (f) => f.versions.push(version('w', 'yok', null))],
    ['versiyonsuz şiir', (f) => f.poems.push(poem('q'))],
    ['yinelenen şiir kimliği', (f) => f.poems.push(poem('p'))],
    ['yinelenen versiyon kimliği', (f) => f.versions.push(version('v2', 'p', 'v1'))],
  ])('%s: bozuk sayılır', (_ad, change) => {
    const json = damaged(change)
    expect(() => parseBackup(json)).toThrow(BackupError)
    expect(() => parseBackup(json)).toThrow(BROKEN)
  })

  test('sonsuz zaman damgası bozuk sayılır', () => {
    const json = JSON.stringify(valid()).replace('"createdAt":20', '"createdAt":1e999')
    expect(() => parseBackup(json)).toThrow(BROKEN)
  })
})

describe('dal sırası', () => {
  const rank = (position: number, updatedAt: number) => ({ rank: { position, updatedAt } })

  test('yedekte durur, bozuksa dosya reddedilir', () => {
    const file = backup([poem('p')], [version('v1', 'p', null), version('v2', 'p', 'v1', rank(0, 5))])
    expect(parseBackup(JSON.stringify(file))).toEqual(file)
    for (const bad of [null, 1, {}, { position: 'x', updatedAt: 1 }, { position: 1 }]) {
      expect(() => parseBackup(damaged((f) => (f.versions[1].rank = bad)))).toThrow(BROKEN)
    }
  })

})

describe('yeni şiir olarak yükleme', () => {
  const titles = (incoming: string[], taken: string[]) => {
    const file = backup(incoming.map((title, i) => poem(`p${i}`, { title })), incoming.map((_, i) => version(`v${i}`, `p${i}`, null)))
    const { poems, renamed } = copiesOf(file, taken)
    return [poems.map(({ title }) => title), renamed]
  }

  test('kimlikler yenidir, ağaç ve gerisi aynı kalır, girdi değişmez', () => {
    // A poem and a version may have the same id.
    const file = backup(
      [poem('p'), poem('v1')],
      [version('v1', 'p', null), version('v2', 'p', 'v1', { rank: { position: 1, updatedAt: 5 } }), version('v3', 'v1', null)],
    )
    const before = structuredClone(file)
    const { poems, versions, renamed } = copiesOf(file, [])
    expect(file).toEqual(before)
    expect(renamed).toBe(0)
    const old = ['p', 'v1', 'v2', 'v3']
    const fresh = [...poems, ...versions].map(({ id }) => id)
    expect(new Set(fresh).size).toBe(5)
    expect(fresh.some((id) => old.includes(id))).toBe(false)
    expect(poems).toEqual([{ ...file.poems[0], id: poems[0]!.id }, { ...file.poems[1], id: poems[1]!.id }])
    const [v1, v2, v3] = versions
    expect(v1).toEqual({ ...file.versions[0], id: v1!.id, poemId: poems[0]!.id })
    expect(v2).toEqual({ ...file.versions[1], id: v2!.id, poemId: poems[0]!.id, parentId: v1!.id })
    expect(v3).toEqual({ ...file.versions[2], id: v3!.id, poemId: poems[1]!.id })
  })

  test('aynı isme sayı eklenir', () => {
    expect(titles(['Yağmur', 'Kar'], ['Yağmur'])).toEqual([['Yağmur (1)', 'Kar'], 1])
    expect(titles(['Yağmur'], ['Yağmur', 'Yağmur (1)'])).toEqual([['Yağmur (2)'], 1])
    expect(titles(['Yağmur '], ['Yağmur'])).toEqual([['Yağmur (1)'], 1])
    expect(titles(['Kar'], [])).toEqual([['Kar'], 0])
  })

  test('dosyanın içindeki aynı isimler ve adsızlar da ayrılır', () => {
    expect(titles(['Kar', 'Kar', 'Kar'], [])).toEqual([['Kar', 'Kar (1)', 'Kar (2)'], 2])
    expect(titles(['', ''], [])).toEqual([['', 'Adsız şiir (1)'], 1])
    expect(titles([''], [''])).toEqual([['Adsız şiir (1)'], 1])
  })
})

describe('depo', () => {
  let a: Repo
  let b: Repo
  let now: number

  const open = () => openRepo(`test-${crypto.randomUUID()}`)

  beforeEach(async () => {
    now = 1000
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    a = await open()
    b = await open()
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const take = (repo: Repo, poemId: string, parent: Version | null, name: string, text: string) => {
    now++
    return repo.takeVersion({ poemId, parentId: parent?.id ?? null, name, text })
  }

  /** A poem on `repo` with a root "ana" (text "bir") and a child "k1" (text "iki"). */
  async function seed(repo: Repo) {
    const p = await repo.createPoem('Yağmur')
    const ana = await take(repo, p.id, null, 'ana', 'bir')
    const k1 = await take(repo, p.id, ana, 'k1', 'iki')
    return { p, ana, k1 }
  }

  /** Moves everything on `from` to `to` the way the user does: through the file. */
  async function send(from: Repo, to: Repo) {
    now++
    return to.importData(parseBackup(JSON.stringify(await everything(from))))
  }

  const state = async (repo: Repo, poemId: string) => (await repo.getPoem(poemId))!

  const everything = async (repo: Repo) => repo.exportData((await repo.listPoems()).map(({ poem }) => poem.id))
  const since = async (repo: Repo) => [...(await repo.versionsNotBackedUp()).values()].reduce((a, b) => a + b, 0)
  const byTitle = async (repo: Repo, title: string) =>
    state(repo, (await repo.listPoems()).find(({ poem }) => poem.title === title)!.poem.id)
  /** Name, parent's name and text of every version. */
  const shape = ({ versions }: { versions: Version[] }) =>
    versions
      .map((v) => [v.name, versions.find(({ id }) => id === v.parentId)?.name ?? null, v.text])
      .sort((x, y) => (x[0]! < y[0]! ? -1 : 1))

  const snapshot = async (repo: Repo) => ({
    list: await repo.listPoems(),
    data: await everything(repo),
    since: await since(repo),
  })

  test('dışa aktarmaya versiyonu olmayan şiirler girmez', async () => {
    const { p, ana, k1 } = await seed(a)
    const empty = await a.createPoem('Boş')
    await a.saveDraft(empty.id, null, 'yarım')
    now++
    const data = await a.exportData([p.id, empty.id, 'yok'])
    expect(data).toMatchObject({ app: 'poemtrace', schema: 1, exportedAt: now })
    expect(data.poems).toEqual([p])
    expect(data.versions).toHaveLength(2)
    expect(data.versions).toEqual(expect.arrayContaining([ana, k1]))
    expect(Object.keys(data).sort()).toEqual(['app', 'exportedAt', 'poems', 'schema', 'versions'])
  })

  test('dosyaya yalnızca seçilen şiirler girer', async () => {
    const { p } = await seed(a)
    const kar = await a.createPoem('Kar')
    const k = await take(a, kar.id, null, 'ilk', 'kar')
    expect(await a.exportData([kar.id])).toMatchObject({ poems: [kar], versions: [k] })
    expect((await a.exportData([p.id])).versions).toHaveLength(2)
    expect(await a.exportData([])).toMatchObject({ poems: [], versions: [] })
  })

  test('yedek boş cihaza yüklenince ağaç aynen kurulur', async () => {
    const { p, ana, k1 } = await seed(a)
    const side = await take(a, p.id, ana, 'yan dal', 'üç')
    await a.orderBranches([[side.id, k1.id]])
    await a.setCurrent(p.id, k1.id)

    expect(await send(a, b)).toEqual({ poems: 1, versions: 3, renamed: 0 })

    const target = await byTitle(b, 'Yağmur')
    expect(shape(target)).toEqual(shape(await state(a, p.id)))
    expect(target.versions.find((v) => v.name === 'yan dal')!.rank!.position).toBe(0)
    // No position travels in the file: the newest version is shown.
    expect(target).toMatchObject({ drafts: [], text: 'üç' })
  })

  test('aynı isimli şiir ayrı bir şiir olarak gelir, eldekine dokunulmaz', async () => {
    const { p, k1 } = await seed(a)
    now++
    const data = await everything(a)
    await take(a, p.id, k1, 'sonradan', 'dört')
    await a.saveDraft(p.id, k1.id, 'yarım')
    await a.setCurrent(p.id, k1.id)
    const before = await state(a, p.id)

    expect(await a.importData(data)).toEqual({ poems: 1, versions: 2, renamed: 1 })
    expect(await a.importData(data)).toEqual({ poems: 1, versions: 2, renamed: 1 })

    expect(await state(a, p.id)).toEqual(before)
    expect((await a.listPoems()).map(({ poem }) => poem.title).sort()).toEqual(['Yağmur', 'Yağmur (1)', 'Yağmur (2)'])
    expect(shape(await byTitle(a, 'Yağmur (2)'))).toEqual([['ana', null, 'bir'], ['k1', 'ana', 'iki']])
  })

  test('silinen şiir yedekten kendi adıyla geri gelir', async () => {
    const { p } = await seed(a)
    now++
    const data = await everything(a)
    await a.deletePoem(p.id)
    expect(await a.importData(data)).toEqual({ poems: 1, versions: 2, renamed: 0 })
    expect((await byTitle(a, 'Yağmur')).versions).toHaveLength(2)
  })

  test('yazma yarıda kalırsa hiçbir şey yüklenmez', async () => {
    await seed(a)
    await seed(b)
    now++
    const data = await everything(b)
    const before = await snapshot(a)
    const put = IDBObjectStore.prototype.put
    // The list of imported ids is written last, after every poem and version.
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === 'meta') throw new DOMException('disk dolu', 'QuotaExceededError')
      return put.call(this, value, key)
    })

    await expect(a.importData(data)).rejects.toThrow('disk dolu')
    expect(await snapshot(a)).toEqual(before)
  })

  test('taslağı olan şiirler bir kez sayılır', async () => {
    const withDrafts = async () => (await a.listPoems()).filter((summary) => summary.hasDraft).length
    expect(await withDrafts()).toBe(0)
    const { p, ana, k1 } = await seed(a)
    await seed(a)
    await a.saveDraft(p.id, ana.id, 'x')
    await a.saveDraft(p.id, k1.id, 'y')
    const fresh = await a.createPoem('Yeni')
    await a.saveDraft(fresh.id, null, 'z')
    expect(await withDrafts()).toBe(2)
  })

  test('yedeği olmayan versiyonlar şiir şiir sayılır, yüklenenler sayılmaz', async () => {
    expect(await a.versionsNotBackedUp()).toEqual(new Map())
    const { p, k1 } = await seed(a)
    const kar = await a.createPoem('Kar')
    await take(a, kar.id, null, 'ilk', 'kar')
    expect(await a.versionsNotBackedUp()).toEqual(new Map([[p.id, 2], [kar.id, 1]]))

    now++
    await a.markBackedUp((await a.exportData([p.id])).exportedAt, [p.id])
    expect(await a.versionsNotBackedUp()).toEqual(new Map([[kar.id, 1]]))
    await take(a, p.id, k1, 'yeni', 'üç')
    now++
    await a.markBackedUp((await a.exportData([kar.id])).exportedAt, [kar.id])
    expect(await a.versionsNotBackedUp()).toEqual(new Map([[p.id, 1]]))

    await seed(b)
    await send(b, a)
    await send(b, a)
    expect(await a.versionsNotBackedUp()).toEqual(new Map([[p.id, 1]]))
    const copy = await byTitle(a, 'Yağmur (1)')
    await take(a, copy.poem.id, copy.versions[0]!, 'kopyada', 'beş')
    expect(await a.versionsNotBackedUp()).toEqual(new Map([[p.id, 1], [copy.poem.id, 1]]))
  })

  test('önceki sürümde alınan yedek bütün şiirler için sayılır', async () => {
    const name = `test-${crypto.randomUUID()}`
    const repo = await openRepo(name)
    const { p, k1 } = await seed(repo)
    now++
    const db = await openDB(name)
    await db.put('meta', now, 'lastBackupAt')
    db.close()
    expect(await since(repo)).toBe(0)
    await take(repo, p.id, k1, 'yeni', 'üç')
    expect(await since(repo)).toBe(1)
  })

  test('yedekle aynı milisaniyede alınan versiyon yedeklenmiş sayılmaz', async () => {
    const { p, k1 } = await seed(a)
    now++
    const data = await everything(a)
    await a.takeVersion({ poemId: p.id, parentId: k1.id, name: 'aynı an', text: 'üç' })
    await a.markBackedUp(data.exportedAt, [p.id])
    expect(await since(a)).toBe(1)
  })

  test('yedek alınırken alınan versiyon dosyada yoksa yedeklenmiş sayılmaz', async () => {
    const { p, k1 } = await seed(a)
    now++
    const exporting = a.exportData([p.id])
    const taking = a.takeVersion({ poemId: p.id, parentId: k1.id, name: 'arada', text: 'üç' })
    const data = await exporting
    now++
    await taking
    expect(data.versions).toHaveLength(2)
    await a.markBackedUp(data.exportedAt, [p.id])
    expect(await since(a)).toBe(1)
  })
})
