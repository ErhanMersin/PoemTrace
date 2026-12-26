import 'fake-indexeddb/auto'
import { expect, test, vi } from 'vitest'
import { openRepo, type Repo } from '../../src/storage/repo'
import { createAutosave, type Autosave } from '../../src/ui/autosave'
import { guardWrites } from '../../src/ui/singleWindow'
import { upgrade } from './upgrade'

const JOURNAL = 'poemtrace-unsaved'

function memoryStorage() {
  const items = new Map<string, string>()
  return {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  }
}

/** Like the window's lock: `stolen` is what the browser knows, `held` what this window has heard. */
function windowHold() {
  return {
    held: true,
    stolen: false,
    async confirm() {
      return this.held && !this.stolen
    },
  }
}

async function setup() {
  const repo = await openRepo(crypto.randomUUID())
  const poem = await repo.createPoem('')
  const onFailing = vi.fn<(failing: boolean) => void>()
  const journal = memoryStorage()
  const hold = windowHold()
  // Looked up at each call, so that a test can still replace a method of `repo`.
  const live = new Proxy(repo, {
    get: (target, key: keyof Repo) => (...args: unknown[]) => (target[key] as (...a: unknown[]) => unknown)(...args),
  })
  const reopen = () => createAutosave(repo, onFailing, windowHold(), journal)
  const autosave = createAutosave(guardWrites(live, hold), onFailing, hold, journal)
  return { repo, poemId: poem.id, onFailing, journal, hold, autosave, reopen }
}

const failOnce = (repo: Repo, method: 'saveDraft' | 'renamePoem' | 'takeVersion' | 'setCurrent') =>
  vi.spyOn(repo, method).mockRejectedValueOnce(new Error('disk dolu'))

test('arka arkaya yazılanlardan en yenisi kalır, aradakiler atlanır', async () => {
  const { repo, poemId, autosave } = await setup()
  const saveDraft = vi.spyOn(repo, 'saveDraft')
  for (const text of ['a', 'ab', 'abc', 'abcd']) autosave.saveText(poemId, null, text)
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('abcd')
  expect(saveDraft).toHaveBeenCalledTimes(1)
})

test('kayıt sürerken yazılan metin de kaydedilir', async () => {
  const { repo, poemId, autosave } = await setup()
  const saveDraft = repo.saveDraft
  vi.spyOn(repo, 'saveDraft').mockImplementationOnce(async (...args) => {
    autosave.saveText(poemId, null, 'ab')
    await saveDraft(...args)
  })
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('ab')
})

test('versiyon, bekleyen kayıtlardan sonra alınır ve ardında taslak kalmaz', async () => {
  const { repo, poemId, autosave } = await setup()
  autosave.saveText(poemId, null, 'a')
  autosave.saveText(poemId, null, 'ab')
  await autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'ab' })
  await autosave.settled()
  expect(await repo.getPoem(poemId)).toMatchObject({ text: 'ab', drafts: [], versions: [{ text: 'ab' }] })
})

test('kaydedilemeyen metin unutulmaz: bildirilir, okunabilir, sonraki kayıtta yeniden denenir', async () => {
  const { repo, poemId, onFailing, autosave } = await setup()
  failOnce(repo, 'saveDraft')
  autosave.saveText(poemId, null, 'a')
  await vi.waitFor(() => expect(onFailing).toHaveBeenLastCalledWith(true))
  expect(autosave.unsavedText(poemId, null)).toBe('a')

  autosave.saveTitle(poemId, 'Yağmur')
  await autosave.settled()
  expect(onFailing).toHaveBeenLastCalledWith(false)
  expect(autosave.unsavedText(poemId, null)).toBeUndefined()
  expect(await repo.getPoem(poemId)).toMatchObject({ text: 'a', poem: { title: 'Yağmur' } })
})

test('taslağı kaydedilemeyen metnin versiyonu alınınca eski taslak sonradan yazılmaz', async () => {
  const { repo, poemId, onFailing, autosave } = await setup()
  const saveDraft = vi.spyOn(repo, 'saveDraft').mockRejectedValue(new Error('disk dolu'))
  autosave.saveText(poemId, null, 'a')
  const version = await autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'a' })
  saveDraft.mockRestore()
  autosave.saveText(poemId, version.id, 'ab')
  await autosave.settled()
  expect(onFailing).toHaveBeenLastCalledWith(false)
  expect((await repo.getPoem(poemId))?.drafts).toMatchObject([{ baseVersionId: version.id, text: 'ab' }])
})

test('versiyon alınamazsa hata iletilir, sonraki kayıtlar sürer', async () => {
  const { repo, poemId, autosave } = await setup()
  failOnce(repo, 'takeVersion')
  autosave.saveText(poemId, null, 'a')
  await expect(autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'a' })).rejects.toThrow('disk dolu')
  autosave.saveText(poemId, null, 'ab')
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('ab')
})

/** A poem on its second version, "Uzun"; `first` is the other one. */
async function twoVersions() {
  const context = await setup()
  const { poemId, autosave } = context
  const first = await autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'a' })
  const second = await autosave.takeVersion({ poemId, parentId: first.id, name: 'Uzun', readText: () => 'ab' })
  return { ...context, first, second }
}

test('birkaç versiyon birden, bekleyen kayıtlardan sonra alınır ve taslağa dokunmaz', async () => {
  const { repo, poemId, autosave, first, second } = await twoVersions()
  autosave.saveText(poemId, second.id, 'abc')
  await autosave.takeVersions(poemId, [
    { parentId: first.id, name: 'x', text: 'A' },
    { parentId: second.id, name: 'y', text: 'Ab' },
  ])
  expect(await repo.getPoem(poemId)).toMatchObject({
    currentVersionId: second.id,
    text: 'abc',
    drafts: [{ baseVersionId: second.id, text: 'abc' }],
    versions: expect.objectContaining({ length: 4 }),
  })
})

test('versiyona geçiş önceki kayıtları bekler, sonraki ekran da geçişi', async () => {
  const { repo, poemId, autosave, first, second } = await twoVersions()
  const setCurrent = repo.setCurrent
  vi.spyOn(repo, 'setCurrent').mockImplementationOnce(async (...args) => {
    expect((await repo.getPoem(poemId))?.drafts).toMatchObject([{ baseVersionId: second.id, text: 'abc' }])
    await new Promise((resolve) => setTimeout(resolve, 20))
    await setCurrent(...args)
  })
  autosave.saveText(poemId, second.id, 'abc')
  const switched = autosave.switchTo(poemId, first.id, () => true)
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.currentVersionId).toBe(first.id)
  expect(await switched).toBe(true)
})

test('sırası gelmeden vazgeçilen geçiş yapılmaz', async () => {
  const { repo, poemId, autosave, first, second } = await twoVersions()
  let wanted = true
  const switched = autosave.switchTo(poemId, first.id, () => wanted)
  wanted = false
  expect(await switched).toBe(false)
  expect((await repo.getPoem(poemId))?.currentVersionId).toBe(second.id)
})

test('geçiş yapılamazsa hata iletilir, sonraki kayıtlar sürer', async () => {
  const { repo, poemId, autosave, first, second } = await twoVersions()
  failOnce(repo, 'setCurrent')
  await expect(autosave.switchTo(poemId, first.id, () => true)).rejects.toThrow('disk dolu')
  autosave.saveText(poemId, second.id, 'abc')
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('abc')
})

test('silinen şiirin kaydedilemeyen metni uyarıyı açık tutmaz', async () => {
  const { repo, poemId, onFailing, autosave } = await setup()
  const saveDraft = vi.spyOn(repo, 'saveDraft').mockRejectedValue(new Error('disk dolu'))
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  expect(onFailing).toHaveBeenLastCalledWith(true)
  saveDraft.mockRestore()
  await autosave.deletePoem(poemId)
  await autosave.settled()
  expect(onFailing).toHaveBeenLastCalledWith(false)
  expect(await repo.listPoems()).toEqual([])
})

test('kayıt bitmeden kapanan uygulama açılınca son yazılanı kaydeder', async () => {
  const { repo, poemId, autosave, reopen } = await setup()
  await autosave.settled()
  const saveDraft = vi.spyOn(repo, 'saveDraft').mockReturnValueOnce(new Promise(() => {})) // Closed before it ends.
  autosave.saveText(poemId, null, 'son harfe kadar')
  autosave.saveTitle(poemId, 'Yağmur')
  await vi.waitFor(() => expect(saveDraft).toHaveBeenCalled())

  const again = reopen()
  await again.settled()
  expect(await repo.getPoem(poemId)).toMatchObject({ text: 'son harfe kadar', poem: { title: 'Yağmur' } })
})

test('kaydedilen metin yeniden açılınca bir daha yazılmaz', async () => {
  const { repo, poemId, autosave, reopen } = await setup()
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  await autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'a' })
  const saveDraft = vi.spyOn(repo, 'saveDraft')
  await reopen().settled()
  expect(saveDraft).not.toHaveBeenCalled()
})

test('açılışta yeri kalmamış metin uyarıyı açık tutmaz, disk hatası tutar', async () => {
  const { repo, poemId, onFailing, autosave, reopen } = await setup()
  const saveDraft = vi.spyOn(repo, 'saveDraft').mockRejectedValue(new DOMException('dolu', 'QuotaExceededError'))
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  await reopen().settled()
  expect(onFailing).toHaveBeenLastCalledWith(true)

  saveDraft.mockRestore()
  await repo.deletePoem(poemId)
  await reopen().settled()
  expect(onFailing).toHaveBeenLastCalledWith(false)
})

test('günlük yazılamasa da metin kaydedilir', async () => {
  const { repo, poemId, onFailing } = await setup()
  const broken = {
    ...memoryStorage(),
    setItem: () => {
      throw new DOMException('dolu', 'QuotaExceededError')
    },
  }
  const autosave = createAutosave(repo, onFailing, windowHold(), broken)
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('a')
})

test('kaydedemeyen pencerenin metnini yerine geçen pencere saklar', async () => {
  const { repo, poemId, hold, autosave, reopen } = await setup()
  await autosave.settled()
  vi.spyOn(repo, 'saveDraft').mockRejectedValueOnce(new DOMException('dolu', 'QuotaExceededError'))
  autosave.saveText(poemId, null, 'kıta')
  await autosave.settled()

  hold.held = false
  await reopen().settled()
  expect((await repo.getPoem(poemId))?.text).toBe('kıta')
})

test.each(['haberi olan', 'uykudan yeni uyanan'])('yerini kaptıran, %s pencere artık hiçbir yere yazmaz', async (kind) => {
  const { repo, poemId, journal, hold, autosave } = await setup()
  await autosave.settled()
  if (kind === 'haberi olan') hold.held = false
  hold.stolen = true
  await repo.saveDraft(poemId, null, 'yeni pencerenin metni')
  journal.setItem(JOURNAL, 'yeni pencerenin günlüğü')

  await autosave.settled()
  if (kind === 'haberi olan') autosave.saveText(poemId, null, 'eski')
  await autosave.settled()
  await expect(autosave.takeVersion({ poemId, parentId: null, name: 'x', readText: () => 'eski' })).rejects.toThrow()
  await expect(autosave.deletePoem(poemId)).rejects.toThrow()
  expect(await repo.getPoem(poemId)).toMatchObject({ text: 'yeni pencerenin metni', versions: [] })
  expect(journal.getItem(JOURNAL)).toBe('yeni pencerenin günlüğü')
})

test('kayıt sürerken yerini kaptıran pencere yeni pencerenin günlüğünü silmez', async () => {
  const { repo, poemId, journal, hold, autosave } = await setup()
  await autosave.settled()
  const saveDraft = repo.saveDraft
  vi.spyOn(repo, 'saveDraft').mockImplementationOnce(async (...args) => {
    await saveDraft(...args)
    hold.stolen = true
    journal.setItem(JOURNAL, 'yeni pencerenin günlüğü')
  })
  autosave.saveText(poemId, null, 'a')
  await autosave.settled()
  expect(journal.getItem(JOURNAL)).toBe('yeni pencerenin günlüğü')
})

test.each(['[{}]', '[null, 3]', '{}', 'bozuk', '[{"poemId":"x","field":"text","baseVersionId":null}]'])(
  'bozuk günlük %s atılır, uyarı kalmaz',
  async (content) => {
    const { onFailing, journal, reopen } = await setup()
    journal.setItem(JOURNAL, content)
    const autosave = reopen()
    await autosave.settled()
    expect(onFailing).toHaveBeenLastCalledWith(false)
    expect(onFailing).not.toHaveBeenCalledWith(true)
    expect(journal.getItem(JOURNAL)).toBeNull()
  },
)

test('ilk versiyon alındığı için reddedilen metin, o versiyonun taslağı olur', async () => {
  const { repo, poemId, onFailing, journal, reopen } = await setup()
  const version = await repo.takeVersion({ poemId, parentId: null, name: 'Ana hal', text: 'bir' })
  journal.setItem(JOURNAL, JSON.stringify([{ poemId, field: 'text', baseVersionId: null, value: 'bir kıta' }]))
  await reopen().settled()
  expect((await repo.getPoem(poemId))?.drafts).toMatchObject([{ baseVersionId: version.id, text: 'bir kıta' }])
  expect(journal.getItem(JOURNAL)).toBeNull()
  expect(onFailing).toHaveBeenLastCalledWith(false)
})

test('reddedilen metin zaten bir versiyonsa atılır', async () => {
  const { repo, poemId, journal, reopen } = await setup()
  await repo.takeVersion({ poemId, parentId: null, name: 'Ana hal', text: 'bir' })
  journal.setItem(JOURNAL, JSON.stringify([{ poemId, field: 'text', baseVersionId: null, value: 'bir' }]))
  await reopen().settled()
  expect((await repo.getPoem(poemId))?.drafts).toEqual([])
  expect(journal.getItem(JOURNAL)).toBeNull()
})

test('reddedilen metnin yeri doluysa günlükte bekler, yer açılınca taslak olur', async () => {
  const { repo, poemId, onFailing, journal, reopen } = await setup()
  const first = await repo.takeVersion({ poemId, parentId: null, name: 'Ana hal', text: 'bir' })
  await repo.saveDraft(poemId, first.id, 'başka taslak')
  journal.setItem(JOURNAL, JSON.stringify([{ poemId, field: 'text', baseVersionId: null, value: 'bir kıta' }]))
  const autosave = reopen()
  autosave.saveTitle(poemId, 'Yağmur')
  await autosave.settled()
  expect((await repo.getPoem(poemId))?.text).toBe('başka taslak')
  expect(journal.getItem(JOURNAL)).toContain('bir kıta')
  expect(onFailing).toHaveBeenLastCalledWith(false)

  await autosave.takeVersion({ poemId, parentId: first.id, name: 'Versiyon 2', readText: () => 'başka taslak' })
  await reopen().settled()
  expect((await repo.getPoem(poemId))?.text).toBe('bir kıta')
  expect(journal.getItem(JOURNAL)).toBeNull()
})

test('reddedilen metin zaten o anki versiyonun taslağıysa atılır, sonradan geri gelmez', async () => {
  const { repo, poemId, journal, reopen } = await setup()
  const first = await repo.takeVersion({ poemId, parentId: null, name: 'Ana hal', text: 'bir' })
  await repo.saveDraft(poemId, first.id, 'bir kıta')
  journal.setItem(JOURNAL, JSON.stringify([{ poemId, field: 'text', baseVersionId: null, value: 'bir kıta' }]))
  await reopen().settled()
  expect(journal.getItem(JOURNAL)).toBeNull()

  await repo.saveDraft(poemId, first.id, 'bir')
  await reopen().settled()
  expect((await repo.getPoem(poemId))?.text).toBe('bir')
})

/** An import of an empty backup whose file is read only when `finish` or `fail` is called. */
function slowImport(autosave: Autosave) {
  let finish = () => {}
  let fail = () => {}
  const imported = autosave.importBackup(
    () =>
      new Promise((resolve, reject) => {
        finish = () => resolve({ app: 'poemtrace', schema: 1, exportedAt: 1, poems: [], versions: [] })
        fail = () => reject(new Error('okunamadı'))
      }),
  )
  return { imported, finish: () => finish(), fail: () => fail() }
}

const pause = () => new Promise((resolve) => setTimeout(resolve, 20))

test('yedek yüklemesi sırasında gelen Yenile beklemesi, yükleme bitmeden dönmez', async () => {
  const { autosave } = await setup()
  expect(autosave.runningImport()).toBeUndefined()
  const { imported, finish } = slowImport(autosave)
  let ended: boolean | undefined
  const waited = autosave.runningImport()!.then((ok) => (ended = ok))
  await pause()
  expect(ended).toBeUndefined()
  finish()
  await expect(imported).resolves.toEqual({ poems: 0, versions: 0, renamed: 0 })
  await waited
  expect(ended).toBe(true)
  expect(autosave.runningImport()).toBeUndefined()
})

test('biri okunamayan iki yükleme ikisi de bitince başarısız sayılır', async () => {
  const { autosave } = await setup()
  const first = slowImport(autosave)
  const second = slowImport(autosave)
  let ended: boolean | undefined
  const waited = autosave.runningImport()!.then((ok) => (ended = ok))
  first.fail()
  await expect(first.imported).rejects.toThrow('okunamadı')
  await pause()
  expect(ended).toBeUndefined()
  second.finish()
  await waited
  expect(ended).toBe(false)
})

test('dosya okunurken yazılan saklanır, ekranlar beklemez', async () => {
  const { repo, poemId, autosave } = await setup()
  const { imported, finish } = slowImport(autosave)
  autosave.saveText(poemId, null, 'a')
  expect(await autosave.settled()).toBe(true)
  expect((await repo.getPoem(poemId))?.text).toBe('a')
  await autosave.takeVersion({ poemId, parentId: null, name: 'Ana hal', readText: () => 'a' })
  finish()
  await imported
})

test('sonraki sürüm depoyu yükseltince eski penceredeki kayıt görünür biçimde başarısız olur', async () => {
  const name = crypto.randomUUID()
  const repo = await openRepo(name)
  const poem = await repo.createPoem('')
  const onFailing = vi.fn<(failing: boolean) => void>()
  const journal = memoryStorage()
  const autosave = createAutosave(repo, onFailing, windowHold(), journal)
  await autosave.settled()

  ;(await upgrade(name)).close()
  autosave.saveText(poem.id, null, 'kaybolmasın')
  expect(await autosave.settled()).toBe(false)
  expect(onFailing).toHaveBeenLastCalledWith(true)
  expect(journal.getItem(JOURNAL)).toContain('kaybolmasın')
})
