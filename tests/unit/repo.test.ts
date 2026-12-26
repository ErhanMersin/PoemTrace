import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'
import { openRepo, type Repo } from '../../src/storage/repo'
import { buildRows } from '../../src/domain/tree'
import type { Version } from '../../src/domain/types'
import { upgrade } from './upgrade'

let dbName: string
let repo: Repo
let now: number

beforeEach(async () => {
  now = 1000
  vi.spyOn(Date, 'now').mockImplementation(() => now)
  dbName = `test-${crypto.randomUUID()}`
  repo = await openRepo(dbName)
})

afterEach(() => {
  vi.restoreAllMocks()
})

/** Moves the clock, so records written before and after get distinct, known times. */
const tick = () => ++now

const state = async (poemId: string) => (await repo.getPoem(poemId))!

const take = (poemId: string, parent: Version | null, name: string, text: string) => {
  tick()
  return repo.takeVersion({ poemId, parentId: parent?.id ?? null, name, text })
}

/** A poem with a root version "ana" (text "bir") and a child "k1" (text "iki"). */
async function seed() {
  const p = await repo.createPoem('Yağmur')
  const ana = await take(p.id, null, 'Ana hal', 'bir')
  const k1 = await take(p.id, ana, '1. kıta', 'iki')
  return { p, ana, k1 }
}

describe('şiirler', () => {
  test('yeni şiirin versiyonu, taslağı ve metni yoktur', async () => {
    const p = await repo.createPoem('  Yağmur  ')
    expect(p.title).toBe('Yağmur')
    expect(await repo.getPoem(p.id)).toEqual({
      poem: p,
      versions: [],
      drafts: [],
      currentVersionId: null,
      text: '',
    })
  })

  test('boş başlık kabul edilir', async () => {
    const p = await repo.createPoem('   ')
    expect((await state(p.id)).poem.title).toBe('')
  })

  test('olmayan şiir undefined döner', async () => {
    expect(await repo.getPoem('yok')).toBeUndefined()
  })

  test('yeniden adlandırma başlığı kırpar ve zamanını yeniler', async () => {
    const p = await repo.createPoem('Yağmur')
    tick()
    await repo.renamePoem(p.id, '  Kar ')
    const { poem } = await state(p.id)
    expect(poem).toEqual({ ...p, title: 'Kar', titleUpdatedAt: now })
    expect(poem.titleUpdatedAt).toBeGreaterThan(p.titleUpdatedAt)
  })

  test('olmayan şiir yeniden adlandırılamaz', async () => {
    await expect(repo.renamePoem('yok', 'Kar')).rejects.toThrow('Şiir bulunamadı')
    expect(await repo.listPoems()).toEqual([])
  })

  test('sonraki sürümün yükseltmesini açık bağlantı engellemez', async () => {
    await seed()
    const later = await upgrade(dbName)
    expect(later.version).toBe(2)
    later.close()
  })

  test('veriler depo yeniden açılınca yerindedir', async () => {
    const { p, k1 } = await seed()
    await repo.saveDraft(p.id, k1.id, 'yarım')
    const before = await state(p.id)
    const reopened = await openRepo(dbName)
    expect(await reopened.getPoem(p.id)).toEqual(before)
  })

  test('varsayılan veritabanı adı poemtrace', async () => {
    const p = await (await openRepo()).createPoem('Yağmur')
    expect((await (await openRepo('poemtrace')).getPoem(p.id))?.poem).toEqual(p)
  })
})

describe('liste', () => {
  test('versiyon sayısını ve taslak durumunu verir', async () => {
    const { p, k1 } = await seed()
    const empty = await repo.createPoem('Boş')
    tick()
    await repo.saveDraft(p.id, k1.id, 'yarım')
    expect((await repo.listPoems()).map((s) => [s.poem.id, s.versionCount, s.hasDraft])).toEqual([
      [p.id, 2, true],
      [empty.id, 0, false],
    ])
  })

  test('son çalışılan en üstte: oluşturma, başlık, versiyon ve taslak sayılır', async () => {
    const a = await repo.createPoem('a')
    tick()
    const b = await repo.createPoem('b')
    const order = async () => (await repo.listPoems()).map((s) => s.poem.title)
    const activity = async (id: string) =>
      (await repo.listPoems()).find((s) => s.poem.id === id)!.lastActivityAt

    expect(await order()).toEqual(['b', 'a'])
    expect(await activity(a.id)).toBe(a.createdAt)

    tick()
    await repo.renamePoem(a.id, 'a2')
    expect(await order()).toEqual(['a2', 'b'])
    expect(await activity(a.id)).toBe(now)

    const root = await take(b.id, null, 'Ana hal', 'bir')
    expect(await order()).toEqual(['b', 'a2'])
    expect(await activity(b.id)).toBe(root.createdAt)

    tick()
    await repo.saveDraft(a.id, null, 'x')
    expect(await order()).toEqual(['a2', 'b'])
    expect(await activity(a.id)).toBe(now)
  })
})

describe('versiyon alma', () => {
  test('versiyon alınca yeni versiyona geçilir, taslak silinir', async () => {
    const p = await repo.createPoem('Yağmur')
    await repo.saveDraft(p.id, null, 'bir')
    const ana = await take(p.id, null, 'Ana hal', 'bir')
    const s = await state(p.id)
    expect(s).toMatchObject({ currentVersionId: ana.id, text: 'bir', drafts: [] })
    expect(s.versions).toEqual([ana])
  })

  test('isim kırpılır, metin aynen saklanır', async () => {
    const p = await repo.createPoem('Yağmur')
    const ana = await take(p.id, null, '  Ana hal ', '  bir\n\niki \n')
    expect(ana).toMatchObject({ name: 'Ana hal', text: '  bir\n\niki \n', parentId: null })
    expect((await state(p.id)).versions).toEqual([ana])
  })

  test('dalın içinden dal açılır, üst metinler değişmez', async () => {
    const { p, ana, k1 } = await seed()
    await take(p.id, k1, '1. kıta, kısa', 'üç')
    await repo.setCurrent(p.id, ana.id)
    await take(p.id, ana, '2 ve 3. kıta', 'dört')

    const { versions } = await state(p.id)
    const byId = new Map(versions.map((v) => [v.id, v.name]))
    const parents = Object.fromEntries(versions.map((v) => [v.name, v.parentId && byId.get(v.parentId)]))
    const texts = Object.fromEntries(versions.map((v) => [v.name, v.text]))
    expect(parents).toEqual({
      'Ana hal': null,
      '1. kıta': 'Ana hal',
      '1. kıta, kısa': '1. kıta',
      '2 ve 3. kıta': 'Ana hal',
    })
    expect(texts).toEqual({
      'Ana hal': 'bir',
      '1. kıta': 'iki',
      '1. kıta, kısa': 'üç',
      '2 ve 3. kıta': 'dört',
    })
  })

  test('yalnızca üst versiyonun taslağı silinir', async () => {
    const { p, ana, k1 } = await seed()
    await repo.saveDraft(p.id, ana.id, 'x')
    await repo.saveDraft(p.id, k1.id, 'y')
    await take(p.id, k1, 'yeni', 'y')
    expect((await state(p.id)).drafts.map((d) => [d.baseVersionId, d.text])).toEqual([[ana.id, 'x']])
  })

  /** A rejected call must leave versions, drafts and position as they were. */
  async function expectRejected(poemId: string, call: () => Promise<unknown>, message: string) {
    const before = await repo.getPoem(poemId)
    const list = await repo.listPoems()
    await expect(call()).rejects.toThrow(message)
    expect(await repo.getPoem(poemId)).toEqual(before)
    expect(await repo.listPoems()).toEqual(list)
  }

  test('son yazma başarısız olursa versiyon kalmaz, taslak durur', async () => {
    const { p, k1 } = await seed()
    await repo.saveDraft(p.id, k1.id, 'yarım')
    const put = IDBObjectStore.prototype.put
    vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (this: IDBObjectStore, value, key) {
      if (this.name === 'positions') throw new DOMException('disk dolu', 'QuotaExceededError')
      return put.call(this, value, key)
    })
    await expectRejected(p.id, () => take(p.id, k1, 'yeni', 'yarım'), 'disk dolu')
  })

  test('metin aynıysa versiyon alınmaz', async () => {
    const { p, ana } = await seed()
    await repo.saveDraft(p.id, ana.id, 'taslak')
    await repo.setCurrent(p.id, ana.id)
    await expectRejected(p.id, () => take(p.id, ana, 'aynı', 'bir'), 'Metin değişmedi')
  })

  test('ilk versiyon boş metinle alınmaz', async () => {
    const p = await repo.createPoem('Yağmur')
    await expectRejected(p.id, () => take(p.id, null, 'Ana hal', ''), 'Metin değişmedi')
  })

  test('ikinci kök açılamaz', async () => {
    const { p } = await seed()
    await expectRejected(p.id, () => take(p.id, null, 'kök', 'başka'), 'zaten bir ilk versiyonu')
  })

  test('boş isimle versiyon alınmaz', async () => {
    const { p, k1 } = await seed()
    await repo.saveDraft(p.id, k1.id, 'yarım')
    await expectRejected(p.id, () => take(p.id, k1, '  \n ', 'yarım'), 'Versiyon adı boş olamaz')
  })

  test('olmayan ya da başka şiire ait üst versiyon reddedilir', async () => {
    const { p, k1 } = await seed()
    const other = await repo.createPoem('Diğer')
    await repo.saveDraft(other.id, null, 'z')
    await expectRejected(
      other.id,
      () => repo.takeVersion({ poemId: other.id, parentId: 'yok', name: 'n', text: 'z' }),
      'Versiyon bulunamadı',
    )
    await expectRejected(other.id, () => take(other.id, k1, 'n', 'z'), 'Versiyon bulunamadı')
    expect((await state(p.id)).versions).toHaveLength(2)
  })

  test('olmayan şiirde versiyon alınmaz', async () => {
    await expect(take('yok', null, 'Ana hal', 'bir')).rejects.toThrow('Şiir bulunamadı')
    const reopened = await openRepo(dbName)
    expect(await reopened.listPoems()).toEqual([])
    expect(await reopened.getPoem('yok')).toBeUndefined()
  })
})

describe('dal sırası', () => {
  const names = async (poemId: string) => buildRows((await state(poemId)).versions).map((row) => row.version.name)

  async function branches() {
    const p = await repo.createPoem('Yağmur')
    const ana = await take(p.id, null, 'ana', 'x')
    const a = await take(p.id, ana, 'a', 'a')
    const b = await take(p.id, ana, 'b', 'b')
    const c = await take(p.id, ana, 'c', 'c')
    const a1 = await take(p.id, a, 'a1', 'a1')
    return { p, ana, a, b, c, a1 }
  }

  test('dal kardeşleri arasında, altındakilerle birlikte yer değiştirir', async () => {
    const { p, a, b, c } = await branches()
    const before = await state(p.id)
    expect(await names(p.id)).toEqual(['ana', 'a', 'a1', 'b', 'c'])
    await repo.orderBranches([[b.id, a.id, c.id]])
    expect(await names(p.id)).toEqual(['ana', 'b', 'a', 'a1', 'c'])
    await repo.orderBranches([[c.id, b.id, a.id]])
    expect(await names(p.id)).toEqual(['ana', 'c', 'b', 'a', 'a1'])

    const plain = (versions: Version[]) => versions.map(({ rank, ...rest }) => rest)
    const after = await state(p.id)
    expect(plain(after.versions)).toEqual(plain(before.versions))
    expect({ ...after, versions: [] }).toEqual({ ...before, versions: [] })
  })

  test('birkaç yerin sırası birlikte değişir, biri olmazsa hiçbiri', async () => {
    const { p, a, b, c, a1 } = await branches()
    const a2 = await take(p.id, a, 'a2', 'a2')
    const before = await state(p.id)
    await expect(repo.orderBranches([[b.id, a.id, c.id], [a2.id, 'yok']])).rejects.toThrow('Versiyon bulunamadı')
    await expect(repo.orderBranches([[b.id, a.id, c.id], ['yok']])).rejects.toThrow('Versiyon bulunamadı')
    await expect(repo.orderBranches([[b.id, a1.id]])).rejects.toThrow('Versiyon bulunamadı')
    expect(await state(p.id)).toEqual(before)
    await repo.orderBranches([[b.id, a.id, c.id], [a2.id, a1.id]])
    expect(await names(p.id)).toEqual(['ana', 'b', 'a', 'a2', 'a1', 'c'])
  })

  test('aynı sıra bir şey yazmaz', async () => {
    const { p, a, b, c } = await branches()
    const before = await state(p.id)
    await repo.orderBranches([[a.id, b.id, c.id]])
    await repo.orderBranches([])
    expect(await state(p.id)).toEqual(before)
  })

  test('sıralamadan sonra alınan versiyon sona gelir, adı değişen yerinde kalır', async () => {
    const { p, ana, a, b, c } = await branches()
    await repo.orderBranches([[a.id, c.id, b.id]])
    await take(p.id, ana, 'yeni', 'yeni')
    tick()
    await repo.renameVersion(c.id, 'C')
    expect(await names(p.id)).toEqual(['ana', 'a', 'a1', 'C', 'b', 'yeni'])
  })
})

describe('birkaç versiyon birden', () => {
  test('her biri kendi üstünün altına girer; konum ve taslaklar değişmez', async () => {
    const { p, ana, k1 } = await seed()
    await repo.saveDraft(p.id, ana.id, 'x')
    await repo.saveDraft(p.id, k1.id, 'y')
    const before = await state(p.id)
    tick()
    const made = await repo.takeVersions(p.id, [
      { parentId: ana.id, name: ' Ana hal · c ', text: 'bir c' },
      { parentId: k1.id, name: '1. kıta · c', text: 'iki c' },
    ])
    expect(made).toMatchObject([
      { poemId: p.id, parentId: ana.id, name: 'Ana hal · c', text: 'bir c', createdAt: now, nameUpdatedAt: now },
      { poemId: p.id, parentId: k1.id, name: '1. kıta · c', text: 'iki c', createdAt: now, nameUpdatedAt: now },
    ])
    const after = await state(p.id)
    expect(after.versions).toHaveLength(4)
    expect(after.versions).toEqual(expect.arrayContaining([...before.versions, ...made]))
    expect({ ...after, versions: [] }).toEqual({ ...before, versions: [] })
  })

  test('biri alınamazsa hiçbiri alınmaz', async () => {
    const { p, ana, k1 } = await seed()
    const other = await seed()
    const before = await state(p.id)
    const good = { parentId: ana.id, name: 'iyi', text: 'yeni' }
    for (const [bad, message] of [
      [{ parentId: k1.id, name: 'n', text: 'iki' }, 'Metin değişmedi'],
      [{ parentId: k1.id, name: '  ', text: 'z' }, 'Versiyon adı boş olamaz'],
      [{ parentId: other.k1.id, name: 'n', text: 'z' }, 'Versiyon bulunamadı'],
    ] as const) {
      await expect(repo.takeVersions(p.id, [good, bad])).rejects.toThrow(message)
      expect(await state(p.id)).toEqual(before)
    }
    await expect(repo.takeVersions('yok', [good])).rejects.toThrow('Şiir bulunamadı')
  })

  test('konumu kayıtlı olmayan şiirde görünen versiyon değişmez', async () => {
    const { p } = await seed()
    const data = await repo.exportData([p.id])
    const other = await openRepo(`test-${crypto.randomUUID()}`)
    await other.importData(data)
    const copy = (await other.listPoems())[0]!.poem.id
    const newest = (await other.getPoem(copy))!.currentVersionId!
    tick()
    await other.takeVersions(copy, [{ parentId: newest, name: 'n', text: 'z' }])
    expect((await other.getPoem(copy))!.currentVersionId).toBe(newest)
  })
})

describe('taslak ve konum', () => {
  test('her versiyonun taslağı ayrıdır', async () => {
    const { p, ana, k1 } = await seed()
    await repo.saveDraft(p.id, ana.id, 'x')
    await repo.saveDraft(p.id, k1.id, 'y')
    await repo.setCurrent(p.id, ana.id)
    expect((await state(p.id)).text).toBe('x')
    await repo.setCurrent(p.id, k1.id)
    expect((await state(p.id)).text).toBe('y')
  })

  test('taslak yeniden kaydedilince yerine yazılır ve versiyon metni değişmez', async () => {
    const { p, k1 } = await seed()
    await repo.saveDraft(p.id, k1.id, 'y')
    tick()
    await repo.saveDraft(p.id, k1.id, 'yz')
    const s = await state(p.id)
    expect(s.drafts).toEqual([{ poemId: p.id, baseVersionId: k1.id, text: 'yz', updatedAt: now }])
    expect(s.versions.find((v) => v.id === k1.id)).toEqual(k1)
  })

  test('boşaltılan metin taslak olarak saklanır', async () => {
    const { p, k1 } = await seed()
    await repo.saveDraft(p.id, k1.id, '')
    expect(await state(p.id)).toMatchObject({ text: '', drafts: [{ text: '' }] })
  })

  test('taslak versiyon metnine geri dönerse silinir', async () => {
    const { p, k1 } = await seed()
    await repo.saveDraft(p.id, k1.id, 'ik')
    await repo.saveDraft(p.id, k1.id, 'iki')
    expect(await state(p.id)).toMatchObject({ drafts: [], text: 'iki' })
  })

  test('versiyonsuz şiirde taslak boşalınca silinir', async () => {
    const p = await repo.createPoem('Yağmur')
    await repo.saveDraft(p.id, null, 'b')
    expect((await state(p.id)).text).toBe('b')
    await repo.saveDraft(p.id, null, '')
    expect((await state(p.id)).drafts).toEqual([])
  })

  test('ilk versiyondan sonra üst versiyonsuz taslak reddedilir', async () => {
    const p = await repo.createPoem('Yağmur')
    await repo.saveDraft(p.id, null, 'bir')
    await take(p.id, null, 'Ana hal', 'bir')
    const before = await state(p.id)
    await expect(repo.saveDraft(p.id, null, 'geç kalan')).rejects.toThrow('zaten bir ilk versiyonu')
    expect(await state(p.id)).toEqual(before)
    expect(before.drafts).toEqual([])
    expect((await repo.listPoems())[0]!.hasDraft).toBe(false)
  })

  test('olmayan şiire ya da başka şiirin versiyonuna taslak yazılamaz', async () => {
    const { p, k1 } = await seed()
    const other = await repo.createPoem('Diğer')
    await expect(repo.saveDraft('yok', null, 'x')).rejects.toThrow('Şiir bulunamadı')
    await expect(repo.saveDraft(other.id, k1.id, 'x')).rejects.toThrow('Versiyon bulunamadı')
    await expect(repo.saveDraft(p.id, 'yok', 'x')).rejects.toThrow('Versiyon bulunamadı')
    expect((await repo.listPoems()).map((s) => s.hasDraft)).toEqual([false, false])
  })

  test('konum kaydı yoksa en yeni versiyon seçilir', async () => {
    const { p, k1 } = await seed()
    await new Promise<void>((resolve, reject) => {
      const open = indexedDB.open(dbName)
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const tx = open.result.transaction('positions', 'readwrite')
        tx.objectStore('positions').delete(p.id)
        tx.oncomplete = () => {
          open.result.close()
          resolve()
        }
        tx.onerror = () => reject(tx.error)
      }
    })
    expect(await state(p.id)).toMatchObject({ currentVersionId: k1.id, text: 'iki' })
  })

  test('olmayan şiirde ya da yabancı versiyonda konum değişmez', async () => {
    const { p, ana, k1 } = await seed()
    const other = await repo.createPoem('Diğer')
    await expect(repo.setCurrent('yok', ana.id)).rejects.toThrow('Şiir bulunamadı')
    await expect(repo.setCurrent(other.id, ana.id)).rejects.toThrow('Versiyon bulunamadı')
    await expect(repo.setCurrent(p.id, 'yok')).rejects.toThrow('Versiyon bulunamadı')
    expect((await state(p.id)).currentVersionId).toBe(k1.id)
    expect((await state(other.id)).currentVersionId).toBeNull()
  })
})

describe('versiyon adı', () => {
  test('yalnızca ad ve ad zamanı değişir', async () => {
    const { p, k1 } = await seed()
    tick()
    await repo.renameVersion(k1.id, '  yeni ad ')
    expect((await state(p.id)).versions.find((v) => v.id === k1.id)).toEqual({
      ...k1,
      name: 'yeni ad',
      nameUpdatedAt: now,
    })
    expect(now).toBeGreaterThan(k1.nameUpdatedAt)
  })

  test('boş ad reddedilir', async () => {
    const { p } = await seed()
    const before = await state(p.id)
    await expect(repo.renameVersion(before.versions[0]!.id, '   ')).rejects.toThrow('Versiyon adı boş olamaz')
    expect(await state(p.id)).toEqual(before)
  })

  test('olmayan versiyon yeniden adlandırılamaz', async () => {
    await expect(repo.renameVersion('yok', 'ad')).rejects.toThrow('Versiyon bulunamadı')
  })
})

describe('silme', () => {
  const countRecords = (poemId: string) =>
    new Promise<Record<string, number>>((resolve, reject) => {
      const open = indexedDB.open(dbName)
      open.onerror = () => reject(open.error)
      open.onsuccess = () => {
        const db = open.result
        const counts: Record<string, number> = {}
        const tx = db.transaction(['poems', 'versions', 'drafts', 'positions'])
        for (const name of ['poems', 'versions', 'drafts', 'positions']) {
          const all = tx.objectStore(name).getAll()
          all.onsuccess = () => {
            counts[name] = (all.result as { id?: string; poemId?: string }[]).filter(
              (row) => (row.poemId ?? row.id) === poemId,
            ).length
          }
        }
        tx.oncomplete = () => {
          db.close()
          resolve(counts)
        }
        tx.onerror = () => reject(tx.error)
      }
    })

  test('silinen şiirden geriye kayıt kalmaz, diğer şiir durur', async () => {
    const { p, ana, k1 } = await seed()
    await repo.saveDraft(p.id, ana.id, 'x')
    await repo.saveDraft(p.id, k1.id, 'y')
    const other = await repo.createPoem('Diğer')
    const root = await take(other.id, null, 'Ana hal', 'bir')
    await repo.saveDraft(other.id, root.id, 'z')
    const otherBefore = await state(other.id)

    await repo.deletePoem(p.id)

    expect(await repo.getPoem(p.id)).toBeUndefined()
    expect((await repo.listPoems()).map((s) => s.poem.id)).toEqual([other.id])
    expect(await countRecords(p.id)).toEqual({ poems: 0, versions: 0, drafts: 0, positions: 0 })
    expect(await state(other.id)).toEqual(otherBefore)
  })

  test('silinen şiire geç kalan kayıt satır oluşturmaz', async () => {
    const { p, k1 } = await seed()
    await repo.deletePoem(p.id)
    await expect(repo.saveDraft(p.id, k1.id, 'geç')).rejects.toThrow('Şiir bulunamadı')
    await expect(repo.setCurrent(p.id, k1.id)).rejects.toThrow('Şiir bulunamadı')
    expect(await countRecords(p.id)).toEqual({ poems: 0, versions: 0, drafts: 0, positions: 0 })
  })
})
