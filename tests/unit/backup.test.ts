import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { BackupError, mergeBackup, parseBackup, type BackupData } from '../../src/backup/backup'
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

  test('en son düzenlenen kalır, ad ayrı değerlendirilir', () => {
    const merge = (mine: Partial<Version>, theirs: Partial<Version>) =>
      mergeBackup(
        backup([poem('p')], [version('v1', 'p', null, mine)]),
        backup([poem('p')], [version('v1', 'p', null, theirs)]),
      ).versions[0]
    expect(merge({}, rank(3, 5))).toMatchObject(rank(3, 5))
    expect(merge(rank(1, 5), {})).toMatchObject(rank(1, 5))
    expect(merge(rank(1, 5), rank(3, 6))).toMatchObject(rank(3, 6))
    expect(merge(rank(1, 7), rank(3, 6))).toMatchObject(rank(1, 7))
    expect(merge({ ...rank(1, 5), name: 'yeni', nameUpdatedAt: 30 }, rank(3, 6))).toMatchObject({ ...rank(3, 6), name: 'yeni' })
    expect(merge(rank(1, 7), { ...rank(3, 6), name: 'yeni', nameUpdatedAt: 30 })).toMatchObject({ ...rank(1, 7), name: 'yeni' })
  })

  test('sırası da adı da değişmeyen kayıt aynı nesnedir', () => {
    const mine = version('v1', 'p', null, rank(1, 5))
    const merged = mergeBackup(backup([poem('p')], [mine]), backup([poem('p')], [version('v1', 'p', null, rank(1, 5))]))
    expect(merged.versions[0]).toBe(mine)
  })
})

describe('birleştirme', () => {
  test('tek tarafta olan satırlar kalır ve eklenenler sayılır', () => {
    const local = backup([poem('p'), poem('boş')], [version('v1', 'p', null), version('yerel', 'p', 'v1')])
    const incoming = backup(
      [poem('p'), poem('q')],
      [version('v1', 'p', null), version('gelen', 'p', 'v1'), version('w', 'q', null)],
    )
    const merged = mergeBackup(local, incoming)
    expect(merged.poems.map((p) => p.id)).toEqual(['p', 'boş', 'q'])
    expect(merged.versions.map((v) => v.id)).toEqual(['v1', 'yerel', 'gelen', 'w'])
    expect(merged).toMatchObject({ addedPoems: 1, addedVersions: 2 })
  })

  test.each([
    ['gelen daha yeni', 30, 'gelen'],
    ['yerel daha yeni', 5, 'yerel'],
    ['eşitse yerel', 20, 'yerel'],
  ])('ad ve başlık, %s: en son değiştirilen kalır, gerisi yereldeki kalır', (_ad, at, winner) => {
    const local = backup(
      [poem('p', { title: 'yerel', titleUpdatedAt: 20 })],
      [version('v1', 'p', null), version('v2', 'p', 'v1', { name: 'yerel', text: 'yerel metin' })],
    )
    // Same ids, but everything about v2 differs: it even sits under another poem.
    const incoming = backup(
      [poem('p', { title: 'gelen', titleUpdatedAt: at, createdAt: 99 }), poem('q')],
      [
        version('v1', 'p', null),
        version('q1', 'q', null),
        version('v2', 'q', 'q1', { name: 'gelen', nameUpdatedAt: at, text: 'gelen metin', createdAt: 99 }),
      ],
    )

    const merged = mergeBackup(local, incoming)

    expect(merged.poems[0]).toEqual({ ...local.poems[0], title: winner, titleUpdatedAt: Math.max(20, at) })
    expect(merged.versions[1]).toEqual({ ...local.versions[1], name: winner, nameUpdatedAt: Math.max(20, at) })
  })

  test('girdiler değişmez', () => {
    const local = backup([poem('p')], [version('v1', 'p', null)])
    const incoming = backup(
      [poem('p', { title: 'yeni', titleUpdatedAt: 30 })],
      [version('v1', 'p', null, { name: 'yeni', nameUpdatedAt: 30 })],
    )
    const copies = structuredClone([local, incoming])
    mergeBackup(local, incoming)
    expect([local, incoming]).toEqual(copies)
  })

  const local = () => backup([poem('p')], [version('v1', 'p', null), version('v2', 'p', 'v1')])

  test.each([
    [
      'gelen versiyonun üstü yerelde başka şiirde',
      backup([poem('q')], [version('q1', 'q', null), version('v2', 'q', 'q1'), version('q3', 'q', 'v2')]),
    ],
    ['aynı şiirde ikinci kök', backup([poem('p')], [version('başka', 'p', null)])],
    ['gelen şiire versiyon kalmıyor', backup([poem('q')], [version('v2', 'q', null)])],
  ])('yerel veriyle çelişen yedek reddedilir: %s', (_ad, incoming) => {
    // The file is fine by itself; only the local rows contradict it.
    expect(parseBackup(JSON.stringify(incoming))).toEqual(incoming)
    expect(() => mergeBackup(local(), incoming)).toThrow(BackupError)
    expect(() => mergeBackup(local(), incoming)).toThrow(BROKEN)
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
    return to.importData(parseBackup(JSON.stringify(await from.exportData())))
  }

  const state = async (repo: Repo, poemId: string) => (await repo.getPoem(poemId))!

  const snapshot = async (repo: Repo) => ({
    list: await repo.listPoems(),
    data: await repo.exportData(),
    since: await repo.versionsSinceBackup(),
  })

  test('dışa aktarmaya versiyonu olmayan şiirler girmez', async () => {
    const { p, ana, k1 } = await seed(a)
    const empty = await a.createPoem('Boş')
    await a.saveDraft(empty.id, null, 'yarım')
    now++
    const data = await a.exportData()
    expect(data).toMatchObject({ app: 'poemtrace', schema: 1, exportedAt: now })
    expect(data.poems).toEqual([p])
    expect(data.versions).toHaveLength(2)
    expect(data.versions).toEqual(expect.arrayContaining([ana, k1]))
    expect(Object.keys(data).sort()).toEqual(['app', 'exportedAt', 'poems', 'schema', 'versions'])
  })

  test('yedek boş cihaza yüklenince ağaç aynen kurulur', async () => {
    const { p, ana, k1 } = await seed(a)
    await take(a, p.id, ana, 'yan dal', 'üç')
    await a.setCurrent(p.id, k1.id)

    expect(await send(a, b)).toEqual({ addedPoems: 1, addedVersions: 3 })

    const source = await state(a, p.id)
    const target = await state(b, p.id)
    expect(target.poem).toEqual(source.poem)
    expect(target.versions).toEqual(source.versions)
    // No position travels in the file: the newest version is shown.
    expect(target).toMatchObject({ drafts: [], text: 'üç' })
  })

  test('aynı yedek ikinci kez hiçbir şey eklemez', async () => {
    await seed(a)
    now++
    const data = await a.exportData()
    await b.importData(data)
    const before = await snapshot(b)
    expect(await b.importData(data)).toEqual({ addedPoems: 0, addedVersions: 0 })
    expect(await snapshot(b)).toEqual(before)
  })

  test('iki cihazda aynı versiyondan devam iki dal olur', async () => {
    const { p, k1 } = await seed(a)
    await send(a, b)
    await take(a, p.id, k1, 'telefon', 'telefonda')
    await take(b, p.id, k1, 'bilgisayar', 'bilgisayarda')

    expect(await send(b, a)).toEqual({ addedPoems: 0, addedVersions: 1 })

    const children = (await state(a, p.id)).versions.filter((v) => v.parentId === k1.id)
    expect(children.sort((x, y) => x.createdAt - y.createdAt).map((v) => v.name)).toEqual(['telefon', 'bilgisayar'])
  })

  test('yükleme yerel versiyonu, taslağı ve konumu korur', async () => {
    const { p, ana, k1 } = await seed(a)
    await send(a, b)
    await take(b, p.id, k1, 'gelen', 'başka yerden')
    const mine = await take(a, p.id, ana, 'yerel', 'yerel metin')
    await a.setCurrent(p.id, ana.id)
    await a.saveDraft(p.id, ana.id, 'yerel taslak')
    const draftOnly = await a.createPoem('Yalnız taslak')
    await a.saveDraft(draftOnly.id, null, 'daha ilk hali')
    const before = await state(a, p.id)
    const draftBefore = await state(a, draftOnly.id)

    await send(b, a)

    const after = await state(a, p.id)
    expect(after).toMatchObject({ text: 'yerel taslak', currentVersionId: ana.id, drafts: before.drafts })
    expect(after.versions).toHaveLength(4)
    expect(after.versions).toEqual(expect.arrayContaining([...before.versions, mine]))
    expect(await state(a, draftOnly.id)).toEqual(draftBefore)
  })

  test('konum kaydı olmayan yerel şiirde yükleme görünen versiyonu ve taslağı değiştirmez', async () => {
    const { p, k1 } = await seed(a)
    await send(a, b)
    await b.saveDraft(p.id, k1.id, 'bilgisayarda yarım')
    await take(a, p.id, k1, 'daha yeni', 'üç')

    await send(a, b)

    expect(await state(b, p.id)).toMatchObject({ currentVersionId: k1.id, text: 'bilgisayarda yarım' })
  })

  test('yüklemede daha yeni adlar alınır, daha eskiler alınmaz', async () => {
    const { p, ana, k1 } = await seed(a)
    await send(a, b)
    now++
    await a.renameVersion(ana.id, 'eski ad')
    now++
    await b.renameVersion(ana.id, 'yeni ad')
    await b.renamePoem(p.id, 'yeni başlık')
    now++
    await a.renameVersion(k1.id, 'burada kalacak')

    await send(b, a)

    const s = await state(a, p.id)
    expect(s.poem.title).toBe('yeni başlık')
    expect(s.versions.find((v) => v.id === ana.id)!.name).toBe('yeni ad')
    expect(s.versions.find((v) => v.id === k1.id)!.name).toBe('burada kalacak')
  })

  test('silinen ama yedekte duran şiir yüklemeyle geri gelir', async () => {
    const { p } = await seed(a)
    now++
    const data = await a.exportData()
    await a.deletePoem(p.id)
    expect(await a.importData(data)).toEqual({ addedPoems: 1, addedVersions: 2 })
    expect((await state(a, p.id)).versions).toHaveLength(2)
  })

  test('çelişen yedek hiçbir şeyi değiştirmez', async () => {
    const { p, ana } = await seed(a)
    const before = await snapshot(a)
    // Alone this is a fine file, but it gives an existing poem a second root, besides a new poem.
    const data = backup(
      [poem(p.id, { title: 'gelen', titleUpdatedAt: 9999 }), poem('q')],
      [version('başka', p.id, null), version('w', 'q', null), version(ana.id, p.id, 'başka')],
    )
    await expect(a.importData(data)).rejects.toThrow(BROKEN)
    expect(await snapshot(a)).toEqual(before)
  })

  test('yazma yarıda kalırsa hiçbir şey yüklenmez', async () => {
    const { p, ana, k1 } = await seed(a)
    await send(a, b)
    now++
    await b.renamePoem(p.id, 'gelen başlık')
    await take(b, p.id, k1, 'gelen', 'üç')
    await seed(b)
    now++
    const data = await b.exportData()
    await take(a, p.id, ana, 'yerel', 'dört')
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

  test('yedekten sonra alınan versiyonlar sayılır, yüklenenler sayılmaz', async () => {
    expect(await a.versionsSinceBackup()).toBe(0)
    const { p, k1 } = await seed(a)
    expect(await a.versionsSinceBackup()).toBe(2)

    now++
    await a.markBackedUp((await a.exportData()).exportedAt)
    expect(await a.versionsSinceBackup()).toBe(0)

    await send(a, b)
    await take(b, p.id, k1, 'gelen 1', 'g1')
    await seed(b)
    const k2 = await take(a, p.id, k1, 'yerel 1', 'y1')
    await take(a, p.id, k2, 'yerel 2', 'y2')
    await send(b, a)
    expect(await a.versionsSinceBackup()).toBe(2)

    // A second load must not forget what the first one brought.
    await take(b, p.id, k1, 'gelen 2', 'g2')
    await send(b, a)
    expect(await a.versionsSinceBackup()).toBe(2)

    now++
    await a.markBackedUp((await a.exportData()).exportedAt)
    expect(await a.versionsSinceBackup()).toBe(0)
  })

  test('yeni yedek, yüklenen kimlikleri temizler', async () => {
    await seed(a)
    await send(a, b)
    expect(await b.versionsSinceBackup()).toBe(0)
    // A backup time older than the imported versions shows whether they are still left out.
    await b.markBackedUp(0)
    expect(await b.versionsSinceBackup()).toBe(2)
  })

  test('yedekle aynı milisaniyede alınan versiyon yedeklenmiş sayılmaz', async () => {
    const { p, k1 } = await seed(a)
    now++
    const data = await a.exportData()
    await a.takeVersion({ poemId: p.id, parentId: k1.id, name: 'aynı an', text: 'üç' })
    await a.markBackedUp(data.exportedAt)
    expect(await a.versionsSinceBackup()).toBe(1)
  })

  test('yedek alınırken alınan versiyon dosyada yoksa yedeklenmiş sayılmaz', async () => {
    const { p, k1 } = await seed(a)
    now++
    const exporting = a.exportData()
    const taking = a.takeVersion({ poemId: p.id, parentId: k1.id, name: 'arada', text: 'üç' })
    const data = await exporting
    now++
    await taking
    expect(data.versions).toHaveLength(2)
    await a.markBackedUp(data.exportedAt)
    expect(await a.versionsSinceBackup()).toBe(1)
  })
})
